// expr/: the part-input expression language (docs/KERNEL.md §10, ADR-0006, ADR-0011).
export {
  EXPR_CONSTANTS,
  EXPR_DIAGNOSTIC_CODES,
  EXPR_FUNCTIONS,
  EXPR_MAX_DEPTH,
  EXPR_RESERVED_NAMES,
  REL_OPS,
  isReservedExprName,
  type ExprCond,
  type ExprConstant,
  type ExprDiagnostic,
  type ExprDiagnosticCode,
  type ExprFunction,
  type ExprNode,
  type ExprScope,
  type Expression,
  type RelOp,
} from './ast';
export { tokenize, type Token, type TokenizeResult } from './tokenize';
export { parseExpression, type ParseOptions, type ParseResult } from './parse';
export { EXPR_COMPARE_TOLERANCE, evaluateExpression, type EvaluateResult } from './evaluate';
export {
  FORMULA_FUNCTIONS,
  expressionToFormula,
  formulaToExpression,
  type FormulaName,
  type FormulaResult,
} from './formula';
export { formatExprNumber, printBasis, printExpression, type PrintOptions } from './print';
