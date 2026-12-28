// Printer: canonical text, substituted text and basis lines (docs/KERNEL.md §10, §11).
import type { ExprCond, ExprNode, ExprScope, Expression } from './ast';
import { evaluateExpression } from './evaluate';

export interface PrintOptions {
  /** Replace input names that have a value here by that value (negatives in parentheses). */
  values?: ExprScope;
  /** Print these names in place of the identifiers, e.g. `Shell_ID` as `Shell ID` (a value wins). */
  labels?: Readonly<Record<string, string>>;
}

/**
 * Format a computed number for basis strings: 10 significant figures, trailing zeros and float noise
 * dropped (`0.1 + 0.2` → `0.3`), `-0` → `0`, no locale grouping. The output parses back as a literal.
 * Unitless: the caller's unit is kept. Implements docs/KERNEL.md §10 (printer).
 */
export function formatExprNumber(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (!Number.isFinite(n)) return n > 0 ? 'Infinity' : '-Infinity';
  const s = String(Number(n.toPrecision(10)));
  return s === '-0' ? '0' : s;
}

function printCond(cond: ExprCond, o: PrintOptions): string {
  return 'of' in cond
    ? `${cond.op}(${cond.of.map((c) => printCond(c, o)).join(', ')})`
    : `${printNode(cond.left, o)} ${cond.op} ${printNode(cond.right, o)}`;
}

function printNode(node: ExprNode, o: PrintOptions): string {
  const { values, labels } = o;
  switch (node.kind) {
    case 'num':
      // Literals print exactly (shortest round-trip form) so the canonical text reparses to the same tree.
      return String(node.value);
    case 'const':
      return node.name;
    case 'ident': {
      if (values && Object.hasOwn(values, node.name)) {
        const v = values[node.name]!;
        const s = formatExprNumber(v);
        return v < 0 ? `(${s})` : s;
      }
      return labels && Object.hasOwn(labels, node.name) ? labels[node.name]! : node.name;
    }
    case 'neg':
      return `-${printNode(node.operand, o)}`;
    case 'group':
      return `(${printNode(node.inner, o)})`;
    case 'sum':
      return node.rest.reduce(
        (acc, r) => `${acc} ${r.op} ${printNode(r.operand, o)}`,
        printNode(node.first, o),
      );
    case 'product':
      return node.rest.reduce(
        (acc, r) => `${acc}${r.op}${printNode(r.operand, o)}`,
        printNode(node.first, o),
      );
    case 'pow':
      return `${printNode(node.base, o)}^${printNode(node.exponent, o)}`;
    case 'call':
      return `${node.fn}(${node.args.map((a) => printNode(a, o)).join(', ')})`;
    case 'if': {
      return `if(${printCond(node.cond, o)}, ${printNode(node.then, o)}, ${printNode(node.else, o)})`;
    }
  }
}

/**
 * Print an expression (or subtree) in canonical ASCII: `+ -` and comparisons spaced, `* / ^` tight,
 * `, ` between arguments, the user's parentheses kept. With `values`, input names are replaced by their
 * values so a checker can recompute with a calculator. Implements docs/KERNEL.md §10 (printer).
 */
export function printExpression(expr: Expression | ExprNode, options?: PrintOptions): string {
  return printNode('ast' in expr ? expr.ast : expr, options ?? {});
}

/**
 * One-line basis for an evaluated expression: `name = expression = substituted = value`, e.g.
 * `w = D_shell/2 + 50 = 3000/2 + 50 = 1550`. A step equal to the one before it is left out
 * (`t = 12`, `d = D = 3000`). A failed evaluation prints `NaN` as the value. Implements docs/KERNEL.md
 * §10–§11. Unitless: the caller appends units.
 */
export function printBasis(name: string, expr: Expression, scope: ExprScope): string {
  const steps = [
    printExpression(expr),
    printExpression(expr, { values: scope }),
    formatExprNumber(evaluateExpression(expr, scope).value),
  ];
  const kept = steps.filter((s, i) => i === 0 || s !== steps[i - 1]);
  return `${name} = ${kept.join(' = ')}`;
}
