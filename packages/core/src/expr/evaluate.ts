// Evaluator (docs/KERNEL.md §10, ADR-0011).
import {
  EXPR_CONSTANTS,
  type ExprCond,
  type ExprDiagnostic,
  type ExprNode,
  type ExprScope,
  type Expression,
  type RelOp,
} from './ast';
import { parseExpression } from './parse';
import { printExpression } from './print';

export interface EvaluateResult {
  /** The value, or `NaN` when any diagnostic was raised. Never ±Infinity, never -0. */
  value: number;
  diagnostics: ExprDiagnostic[];
}

/** Relative tolerance of `==`, `!=`, `<=`, `>=`, `<`, `>` (absolute 1e-9 near zero). ADR-0011. */
export const EXPR_COMPARE_TOLERANCE = 1e-9;

function nearlyEqual(a: number, b: number): boolean {
  return a === b || Math.abs(a - b) <= EXPR_COMPARE_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
}

function compare(op: RelOp, a: number, b: number): boolean {
  const eq = nearlyEqual(a, b);
  switch (op) {
    case '==':
      return eq;
    case '!=':
      return !eq;
    case '<':
      return !eq && a < b;
    case '>':
      return !eq && a > b;
    case '<=':
      return eq || a < b;
    case '>=':
      return eq || a > b;
  }
}

/** Half away from zero: round(2.5) = 3, round(−2.5) = −3 (spreadsheet ROUND, not JS Math.round). */
function roundHalfAway(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

/**
 * `up(|x|·10ⁿ)/10ⁿ` with the sign of x. A product a hair off a whole number counts as that number, so
 * roundup(2.1·10, 0) is 21, not 22 (2.1·10 is 21.000000000000004 in floating point).
 */
function toDigits(x: number, digits: number, pick: (n: number) => number): number {
  const f = 10 ** Math.trunc(digits);
  const n = Math.abs(x) * f;
  const whole = Math.round(n);
  return (Math.sign(x) * (nearlyEqual(n, whole) ? whole : pick(n))) / f;
}

class Evaluator {
  readonly diagnostics: ExprDiagnostic[] = [];
  private readonly seen = new Set<string>();

  constructor(private readonly scope: ExprScope) {}

  private report(code: ExprDiagnostic['code'], message: string): number {
    const key = `${code}|${message}`;
    if (!this.seen.has(key)) {
      this.seen.add(key);
      this.diagnostics.push({ severity: 'error', code, message });
    }
    return Number.NaN;
  }

  /** A result from finite operands that is not finite: report it once, return NaN. */
  private checked(result: number, node: ExprNode): number {
    if (Number.isFinite(result)) return result;
    const text = printExpression(node);
    return Number.isNaN(result)
      ? this.report('expr.domain', `${text} has no real value`)
      : this.report('expr.overflow', `${text} is too large`);
  }

  private call(node: ExprNode & { kind: 'call' }, args: number[]): number {
    const x = args[0]!;
    switch (node.fn) {
      case 'sqrt':
        return x < 0
          ? this.report('expr.domain', `square root of a negative number in ${printExpression(node)}`)
          : Math.sqrt(x);
      case 'abs':
        return Math.abs(x);
      case 'floor':
        return args.length > 1 ? this.toStep(node, x, args[1]!, Math.floor) : Math.floor(x);
      case 'ceil':
        return Math.ceil(x);
      case 'ceiling':
        return this.toStep(node, x, args[1] ?? 1, Math.ceil);
      case 'round':
        return args.length > 1 ? this.checked(toDigits(x, args[1]!, Math.round), node) : roundHalfAway(x);
      case 'roundup':
        return this.checked(toDigits(x, args[1] ?? 0, Math.ceil), node);
      case 'rounddown':
        return this.checked(toDigits(x, args[1] ?? 0, Math.floor), node);
      case 'int':
        return Math.floor(x);
      case 'mod': {
        const y = args[1]!;
        if (y === 0)
          return this.report('expr.division-by-zero', `division by zero in ${printExpression(node)}`);
        return this.checked(x - y * Math.floor(x / y), node);
      }
      case 'power':
        return x === 0 && args[1]! < 0
          ? this.report('expr.division-by-zero', `division by zero in ${printExpression(node)}`)
          : this.checked(Math.pow(x, args[1]!), node);
      case 'sum':
        return this.checked(
          args.reduce((a, b) => a + b, 0),
          node,
        );
      case 'average':
        return this.checked(args.reduce((a, b) => a + b, 0) / args.length, node);
      case 'sin':
        return Math.sin(x);
      case 'cos':
        return Math.cos(x);
      case 'tan':
        return this.checked(Math.tan(x), node);
      case 'asin':
        return this.checked(Math.asin(x), node);
      case 'acos':
        return this.checked(Math.acos(x), node);
      case 'atan':
        return Math.atan(x);
      case 'radians':
        return (x * Math.PI) / 180;
      case 'degrees':
        return (x * 180) / Math.PI;
      case 'min':
        return Math.min(...args);
      case 'max':
        return Math.max(...args);
    }
  }

  /** x to a multiple of `step`, up or down (spreadsheet CEILING and FLOOR). */
  private toStep(node: ExprNode, x: number, step: number, pick: (n: number) => number): number {
    if (step === 0)
      return this.report('expr.division-by-zero', `a step of 0 has no multiples in ${printExpression(node)}`);
    const n = x / step;
    const whole = Math.round(n);
    return this.checked((nearlyEqual(n, whole) ? whole : pick(n)) * step, node);
  }

  /** Whether the condition holds; `undefined` when a value in it has a problem. */
  private test(cond: ExprCond): boolean | undefined {
    if ('of' in cond) {
      const all = cond.of.map((c) => this.test(c));
      if (all.includes(undefined)) return undefined;
      return cond.op === 'and' ? !all.includes(false) : cond.op === 'or' ? all.includes(true) : !all[0];
    }
    const a = this.eval(cond.left);
    const b = this.eval(cond.right);
    return Number.isNaN(a) || Number.isNaN(b) ? undefined : compare(cond.op, a, b);
  }

  eval(node: ExprNode): number {
    switch (node.kind) {
      case 'num':
        return node.value;
      case 'const':
        return EXPR_CONSTANTS[node.name];
      case 'ident': {
        const v = this.scope[node.name]!; // presence checked before evaluation
        return Number.isFinite(v)
          ? v
          : this.report('expr.non-finite-input', `input '${node.name}' has no valid value (${String(v)})`);
      }
      case 'neg':
        return -this.eval(node.operand);
      case 'group':
        return this.eval(node.inner);
      case 'sum': {
        let acc = this.eval(node.first);
        for (const { op, operand } of node.rest) {
          const v = this.eval(operand);
          if (Number.isNaN(acc) || Number.isNaN(v)) acc = Number.NaN;
          else acc = this.checked(op === '+' ? acc + v : acc - v, node);
        }
        return acc;
      }
      case 'product': {
        let acc = this.eval(node.first);
        for (const { op, operand } of node.rest) {
          const v = this.eval(operand);
          if (op === '/' && v === 0) {
            acc = this.report('expr.division-by-zero', `division by zero in ${printExpression(node)}`);
          } else if (Number.isNaN(acc) || Number.isNaN(v)) {
            acc = Number.NaN;
          } else {
            acc = this.checked(op === '*' ? acc * v : acc / v, node);
          }
        }
        return acc;
      }
      case 'pow': {
        const b = this.eval(node.base);
        const e = this.eval(node.exponent);
        if (Number.isNaN(b) || Number.isNaN(e)) return Number.NaN; // Math.pow(NaN, 0) would be 1
        if (b === 0 && e < 0) {
          return this.report('expr.division-by-zero', `division by zero in ${printExpression(node)}`);
        }
        return this.checked(Math.pow(b, e), node);
      }
      case 'call': {
        const args = node.args.map((a) => this.eval(a));
        return args.some(Number.isNaN) ? Number.NaN : this.call(node, args);
      }
      case 'if': {
        const holds = this.test(node.cond);
        if (holds === undefined) return Number.NaN;
        return holds ? this.eval(node.then) : this.eval(node.else);
      }
    }
  }
}

/**
 * Evaluate an expression (parsed, or source text) with the given input values. Pure: no side effects,
 * the scope is only read (own properties only). Unknown names are reported up front, even in an untaken
 * `if()` branch; division by zero, square roots of negatives, non-real powers and overflow each give one
 * `ExprDiagnostic` and `NaN`, and NaN then propagates without further reports. Never throws.
 * Implements docs/KERNEL.md §10. Unitless: the result carries the unit the expression's inputs imply.
 */
export function evaluateExpression(input: string | Expression, scope: ExprScope): EvaluateResult {
  let expr: Expression;
  if (typeof input === 'string') {
    const parsed = parseExpression(input);
    if (!parsed.ok) return { value: Number.NaN, diagnostics: parsed.diagnostics };
    expr = parsed.expr;
  } else {
    expr = input;
  }
  const missing = expr.identifiers.filter((n) => !Object.hasOwn(scope, n) || typeof scope[n] !== 'number');
  if (missing.length) {
    return {
      value: Number.NaN,
      diagnostics: missing.map((n) => ({
        severity: 'error',
        code: 'expr.unknown-identifier',
        message: `unknown input '${n}'`,
      })),
    };
  }
  const ev = new Evaluator(scope);
  const raw = ev.eval(expr.ast);
  const value = ev.diagnostics.length ? Number.NaN : raw === 0 ? 0 : raw;
  return { value, diagnostics: ev.diagnostics };
}
