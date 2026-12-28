// Shapes and fixed vocabulary of the expression language (docs/KERNEL.md §10, ADR-0006, ADR-0011).
import type { Diagnostic } from '../model/lines';

/** Maximum nesting of parentheses, function calls and unary minus (KERNEL §10: "max depth 32"). */
export const EXPR_MAX_DEPTH = 32;

/** Built-in functions and their argument counts: `[min, max]`, `max = Infinity` for variadic. */
export const EXPR_FUNCTIONS = {
  sqrt: [1, 1],
  abs: [1, 1],
  floor: [1, 2],
  ceil: [1, 1],
  round: [1, 2],
  min: [2, Infinity],
  max: [2, Infinity],
  // As in a spreadsheet (ADR-0129).
  ceiling: [1, 2],
  roundup: [1, 2],
  rounddown: [1, 2],
  int: [1, 1],
  mod: [2, 2],
  power: [2, 2],
  sum: [1, Infinity],
  average: [1, Infinity],
  sin: [1, 1],
  cos: [1, 1],
  tan: [1, 1],
  asin: [1, 1],
  acos: [1, 1],
  atan: [1, 1],
  radians: [1, 1],
  degrees: [1, 1],
} as const satisfies Record<string, readonly [number, number]>;
export type ExprFunction = keyof typeof EXPR_FUNCTIONS;

/** Named constants. */
export const EXPR_CONSTANTS = { PI: Math.PI } as const;
export type ExprConstant = keyof typeof EXPR_CONSTANTS;

/**
 * Names that cannot be part inputs: the first functions, `if` and the constants. Input names are case-sensitive
 * expression identifiers (`[A-Za-z_][A-Za-z0-9_]*`, DATA-MODEL §6); `parts/` rejects these. Functions added later
 * (ADR-0129) are not in the list, so a stored part with an input called `sum` keeps working: such a name is the
 * function only when `(` follows it.
 */
export const EXPR_RESERVED_NAMES: readonly string[] = [
  'sqrt',
  'abs',
  'floor',
  'ceil',
  'round',
  'min',
  'max',
  'if',
  ...Object.keys(EXPR_CONSTANTS),
];

/** True when `name` cannot name a part input (`EXPR_RESERVED_NAMES`). */
export function isReservedExprName(name: string): boolean {
  return EXPR_RESERVED_NAMES.includes(name);
}

export type RelOp = '>' | '>=' | '<' | '<=' | '==' | '!=';
export const REL_OPS: readonly RelOp[] = ['>', '>=', '<', '<=', '==', '!='];

/**
 * Syntax tree. `+ -` and `* /` chains are flat (`first` then `rest` left to right) so a long sum never
 * nests; explicit parentheses are kept as `group` so printing reproduces what the user wrote.
 */
export type ExprNode =
  | { kind: 'num'; value: number }
  | { kind: 'const'; name: ExprConstant }
  | { kind: 'ident'; name: string }
  | { kind: 'neg'; operand: ExprNode }
  | { kind: 'group'; inner: ExprNode }
  | { kind: 'sum'; first: ExprNode; rest: { op: '+' | '-'; operand: ExprNode }[] }
  | { kind: 'product'; first: ExprNode; rest: { op: '*' | '/'; operand: ExprNode }[] }
  | { kind: 'pow'; base: ExprNode; exponent: ExprNode }
  | { kind: 'call'; fn: ExprFunction; args: ExprNode[] }
  | { kind: 'if'; cond: ExprCond; then: ExprNode; else: ExprNode };

/** What `if()` tests: one comparison, or comparisons joined by `and(…)`, `or(…)`, `not(…)` (ADR-0129). */
export type ExprCond =
  { op: RelOp; left: ExprNode; right: ExprNode } | { op: 'and' | 'or' | 'not'; of: ExprCond[] };

/** A parsed expression, ready to evaluate any number of times. */
export interface Expression {
  /** The text as entered. */
  source: string;
  /** Canonical ASCII form (Unicode aliases replaced, spacing normalised); parses to the same tree. */
  normalized: string;
  ast: ExprNode;
  /** Free input names in first-use order (constants excluded). */
  identifiers: string[];
}

export const EXPR_DIAGNOSTIC_CODES = [
  'expr.empty',
  'expr.syntax',
  'expr.depth',
  'expr.unknown-function',
  'expr.arity',
  'expr.comparison-outside-if',
  'expr.if-needs-comparison',
  'expr.unknown-identifier',
  'expr.non-finite-input',
  'expr.division-by-zero',
  'expr.domain',
  'expr.overflow',
] as const;
export type ExprDiagnosticCode = (typeof EXPR_DIAGNOSTIC_CODES)[number];

/** A `Diagnostic` from the expression language; parse errors carry the 0-based source span. */
export interface ExprDiagnostic extends Diagnostic {
  code: ExprDiagnosticCode;
  start?: number;
  end?: number;
}

/** Input values by name. Only own properties are read. */
export type ExprScope = Readonly<Record<string, number>>;
