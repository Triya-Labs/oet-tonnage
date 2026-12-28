// Recursive-descent parser for the fixed grammar of docs/KERNEL.md §10 (ADR-0006, ADR-0011).
import {
  EXPR_CONSTANTS,
  EXPR_FUNCTIONS,
  EXPR_MAX_DEPTH,
  REL_OPS,
  isReservedExprName,
  type ExprCond,
  type ExprConstant,
  type ExprDiagnostic,
  type ExprFunction,
  type ExprNode,
  type Expression,
  type RelOp,
} from './ast';
import { printExpression } from './print';
import { column, tokenize, type Token } from './tokenize';

export type ParseResult =
  { ok: true; expr: Expression; diagnostics: [] } | { ok: false; diagnostics: ExprDiagnostic[] };

export interface ParseOptions {
  /** Declared input names. When given, any other identifier is an `expr.unknown-identifier` error. */
  names?: readonly string[];
}

/** Internal control flow only: caught in `parseExpression`, never escapes the module. */
class ParseFailure {
  constructor(readonly diagnostic: ExprDiagnostic) {}
}

const isRel = (t: Token): t is Token & { type: RelOp } => (REL_OPS as readonly string[]).includes(t.type);
const isFunction = (name: string): name is ExprFunction => Object.hasOwn(EXPR_FUNCTIONS, name);
const isJoin = (name: string): name is 'and' | 'or' | 'not' =>
  name === 'and' || name === 'or' || name === 'not';
const isConstant = (name: string): name is ExprConstant => Object.hasOwn(EXPR_CONSTANTS, name);

function describe(t: Token): string {
  if (t.type === 'eof') return 'the end';
  if (t.type === 'num') return `'${t.value}'`;
  if (t.type === 'ident') return `'${t.name}'`;
  return `'${t.type}'`;
}

class Parser {
  private pos = 0;
  private depth = 0;
  readonly identifiers: string[] = [];
  private readonly identStarts = new Map<string, number>();

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos]!;
  }

  private next(): Token {
    const t = this.tokens[this.pos]!;
    if (t.type !== 'eof') this.pos++;
    return t;
  }

  private error(code: ExprDiagnostic['code'], message: string, t: Token): never {
    throw new ParseFailure({ severity: 'error', code, message, start: t.start, end: t.end });
  }

  /** A token that cannot continue the expression here; comparisons get their own explanation. */
  private unexpected(t: Token, expected: string): never {
    if (isRel(t)) {
      this.error(
        'expr.comparison-outside-if',
        `comparison '${t.type}' at column ${column(t.start)}: comparisons are only allowed as the first argument of if(…)`,
        t,
      );
    }
    this.error('expr.syntax', `expected ${expected} at column ${column(t.start)}, found ${describe(t)}`, t);
  }

  private enter(t: Token): void {
    if (++this.depth > EXPR_MAX_DEPTH) {
      this.error(
        'expr.depth',
        `expression nests deeper than ${EXPR_MAX_DEPTH} levels at column ${column(t.start)}`,
        t,
      );
    }
  }

  private leave(): void {
    this.depth--;
  }

  parseTop(): ExprNode {
    const node = this.parseSum();
    const t = this.peek();
    if (t.type === 'eof') return node;
    if (t.type === ')') this.error('expr.syntax', `unexpected ')' at column ${column(t.start)}`, t);
    this.unexpected(t, 'an operator');
  }

  private parseSum(): ExprNode {
    const first = this.parseProduct();
    const rest: { op: '+' | '-'; operand: ExprNode }[] = [];
    for (let t = this.peek(); t.type === '+' || t.type === '-'; t = this.peek()) {
      this.next();
      rest.push({ op: t.type, operand: this.parseProduct() });
    }
    return rest.length ? { kind: 'sum', first, rest } : first;
  }

  private parseProduct(): ExprNode {
    const first = this.parseFactor();
    const rest: { op: '*' | '/'; operand: ExprNode }[] = [];
    for (let t = this.peek(); t.type === '*' || t.type === '/'; t = this.peek()) {
      this.next();
      const operandStart = this.peek();
      if (t.type === '*' && operandStart.type === '*' && operandStart.start === t.end) {
        this.error('expr.syntax', `'**' at column ${column(t.start)}: use ^ for powers`, operandStart);
      }
      rest.push({ op: t.type, operand: this.parseFactor() });
    }
    return rest.length ? { kind: 'product', first, rest } : first;
  }

  private parseFactor(): ExprNode {
    const base = this.parseUnary();
    if (this.peek().type !== '^') return base;
    this.next();
    const exponent = this.parseUnary();
    const t = this.peek();
    if (t.type === '^') {
      this.error(
        'expr.syntax',
        `second '^' at column ${column(t.start)}: add parentheses, a^(b^c) or (a^b)^c`,
        t,
      );
    }
    return { kind: 'pow', base, exponent };
  }

  private parseUnary(): ExprNode {
    const t = this.peek();
    if (t.type !== '-') return this.parsePrimary();
    this.next();
    this.enter(t);
    const operand = this.parseUnary();
    this.leave();
    return { kind: 'neg', operand };
  }

  private parsePrimary(): ExprNode {
    const t = this.next();
    switch (t.type) {
      case 'num':
        return { kind: 'num', value: t.value };
      case '(': {
        this.enter(t);
        const inner = this.parseSum();
        const close = this.peek();
        if (close.type !== ')') {
          if (close.type === 'eof')
            this.error('expr.syntax', `missing ')' at column ${column(close.start)}`, close);
          this.unexpected(close, "an operator or ')'");
        }
        this.next();
        this.leave();
        return { kind: 'group', inner };
      }
      case 'ident':
        return this.parseName(t);
      default:
        this.unexpected(t, 'a number, a name or (');
    }
  }

  private parseName(t: Token & { type: 'ident' }): ExprNode {
    const name = t.name;
    if (this.peek().type === '(') {
      if (name === 'if') return this.parseIf(t);
      if (isJoin(name))
        this.error('expr.syntax', `${name}() at column ${column(t.start)}: use it inside if(…)`, t);
      if (!isFunction(name)) {
        const lower = name.toLowerCase();
        const hint = isConstant(name)
          ? `${name} is a constant, not a function`
          : isFunction(lower) || lower === 'if'
            ? `unknown function '${name}' (did you mean ${lower}?)`
            : `unknown function '${name}'; available: ${Object.keys(EXPR_FUNCTIONS).join(', ')}, if`;
        this.error('expr.unknown-function', `${hint} at column ${column(t.start)}`, t);
      }
      const args = this.parseArgs(t);
      const [lo, hi] = EXPR_FUNCTIONS[name];
      if (args.length < lo || args.length > hi) {
        const want =
          hi === Infinity
            ? `at least ${lo} argument${lo === 1 ? '' : 's'}`
            : hi > lo
              ? `${lo} or ${hi} arguments`
              : `${lo} argument${lo === 1 ? '' : 's'}`;
        this.error('expr.arity', `${name}() takes ${want}, got ${args.length}`, t);
      }
      return { kind: 'call', fn: name, args };
    }
    if (isReservedExprName(name) && !isConstant(name)) {
      this.error('expr.syntax', `'${name}' is a function; call it as ${name}(…)`, t);
    }
    if (isConstant(name)) return { kind: 'const', name };
    if (!this.identStarts.has(name)) {
      this.identStarts.set(name, t.start);
      this.identifiers.push(name);
    }
    return { kind: 'ident', name };
  }

  /** `(` expr (`,` expr)* `)` — the opening parenthesis is the next token. */
  private parseArgs(fnToken: Token): ExprNode[] {
    this.next();
    this.enter(fnToken);
    const args = [this.parseSum()];
    for (;;) {
      const t = this.peek();
      if (t.type === ')') break;
      if (t.type !== ',') {
        if (t.type === 'eof') this.error('expr.syntax', `missing ')' at column ${column(t.start)}`, t);
        this.unexpected(t, "',' or ')'");
      }
      this.next();
      args.push(this.parseSum());
    }
    this.next();
    this.leave();
    return args;
  }

  /** expr relop expr, or `and(…)`, `or(…)`, `not(…)` of such conditions. */
  private parseCond(): ExprCond {
    const t = this.peek();
    const after = this.tokens[this.pos + 1];
    if (t.type === 'ident' && isJoin(t.name) && after?.type === '(') {
      this.next();
      this.next();
      this.enter(t);
      const of = [this.parseCond()];
      while (this.peek().type === ',') {
        this.next();
        of.push(this.parseCond());
      }
      const close = this.peek();
      if (close.type === 'eof')
        this.error('expr.syntax', `missing ')' at column ${column(close.start)}`, close);
      if (close.type !== ')') this.unexpected(close, "',' or ')'");
      this.next();
      this.leave();
      if (t.name === 'not' && of.length !== 1)
        this.error('expr.arity', `not() takes 1 argument, got ${of.length}`, t);
      return { op: t.name, of };
    }
    const left = this.parseSum();
    const op = this.peek();
    if (!isRel(op)) {
      this.error(
        'expr.if-needs-comparison',
        `if() needs a comparison as its first argument at column ${column(op.start)}, e.g. if(D > 1000, 8, 4)`,
        op,
      );
    }
    this.next();
    return { op: op.type, left, right: this.parseSum() };
  }

  /** `if(` condition `,` expr `,` expr `)`. */
  private parseIf(ifToken: Token): ExprNode {
    this.next();
    this.enter(ifToken);
    const cond = this.parseCond();
    const branches: ExprNode[] = [];
    for (;;) {
      const t = this.peek();
      if (t.type === ')') break;
      if (t.type !== ',') {
        if (isRel(t) && branches.length === 0) {
          this.error(
            'expr.syntax',
            `expected ',' at column ${column(t.start)}: chained comparisons are not allowed, nest if() instead`,
            t,
          );
        }
        if (t.type === 'eof') this.error('expr.syntax', `missing ')' at column ${column(t.start)}`, t);
        this.unexpected(t, "',' or ')'");
      }
      this.next();
      branches.push(this.parseSum());
    }
    this.next();
    this.leave();
    if (branches.length !== 2) {
      this.error(
        'expr.arity',
        `if() takes 3 arguments (comparison, then, else), got ${branches.length + 1}`,
        ifToken,
      );
    }
    return { kind: 'if', cond, then: branches[0]!, else: branches[1]! };
  }

  identStart(name: string): number {
    return this.identStarts.get(name) ?? 0;
  }
}

/**
 * Parse an expression of the KERNEL §10 grammar into an `Expression` (tree, canonical text, free input
 * names). Function names and argument counts are checked here; with `options.names`, so are identifiers.
 * Never throws: problems come back as one `ExprDiagnostic` with the source span. Implements docs/KERNEL.md §10.
 * Unitless: the tree keeps numbers as written.
 */
export function parseExpression(source: string, options?: ParseOptions): ParseResult {
  if (source.trim() === '') {
    return {
      ok: false,
      diagnostics: [
        { severity: 'error', code: 'expr.empty', message: 'expression is empty', start: 0, end: 0 },
      ],
    };
  }
  const lexed = tokenize(source);
  if (!lexed.ok) return lexed;
  const parser = new Parser(lexed.tokens);
  let ast: ExprNode;
  try {
    ast = parser.parseTop();
  } catch (e) {
    if (e instanceof ParseFailure) return { ok: false, diagnostics: [e.diagnostic] };
    throw e;
  }
  if (options?.names) {
    const known = new Set(options.names);
    const unknown = parser.identifiers.find((n) => !known.has(n));
    if (unknown !== undefined) {
      const start = parser.identStart(unknown);
      return {
        ok: false,
        diagnostics: [
          {
            severity: 'error',
            code: 'expr.unknown-identifier',
            message: `unknown input '${unknown}' at column ${column(start)}`,
            start,
            end: start + unknown.length,
          },
        ],
      };
    }
  }
  return {
    ok: true,
    expr: { source, ast, identifiers: parser.identifiers, normalized: printExpression(ast) },
    diagnostics: [],
  };
}
