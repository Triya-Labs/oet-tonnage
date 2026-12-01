// Evaluator (docs/KERNEL.md §10, ADR-0011).
import {
  EXPR_CONSTANTS,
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
        return Math.floor(x);
      case 'ceil':
        return Math.ceil(x);
      case 'round':
        return roundHalfAway(x);
      case 'min':
        return Math.min(...args);
      case 'max':
        return Math.max(...args);
    }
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
        const a = this.eval(node.cond.left);
        const b = this.eval(node.cond.right);
        if (Number.isNaN(a) || Number.isNaN(b)) return Number.NaN;
        return compare(node.cond.op, a, b) ? this.eval(node.then) : this.eval(node.else);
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
