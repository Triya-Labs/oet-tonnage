// Spreadsheet-style formulas over the expression language (docs/KERNEL.md §10.1, ADR-0129). An engineer types
// `=Shell ID - 60` or `=IF(Width>300, 4, 2)`; the part stores the plain expression `Shell_ID - 60`. The two forms
// convert both ways, so a stored formula reads the same after a size is renamed. Pure; never throws.
import { EXPR_CONSTANTS, EXPR_FUNCTIONS, type ExprDiagnosticCode } from './ast';
import { parseExpression } from './parse';
import { printExpression } from './print';

/** A size a formula can use: the identifier stored in the expression and the name the engineer sees. */
export interface FormulaName {
  name: string;
  label: string;
}

/** Function names a formula may use, as typed in a spreadsheet. */
export const FORMULA_FUNCTIONS: readonly string[] = [
  'IF',
  'AND',
  'OR',
  'NOT',
  'PI',
  // `ceil` is this language's own spelling of CEILING; it is read, but not offered.
  ...Object.keys(EXPR_FUNCTIONS)
    .filter((f) => f !== 'ceil')
    .map((f) => f.toUpperCase()),
];

export type FormulaResult =
  | { ok: true; expression: string; /** Identifiers used, in first-use order. */ names: string[] }
  | {
      ok: false;
      code: ExprDiagnosticCode;
      message: string;
      /** Set with `expr.unknown-identifier`: the words that name no size. */
      unknown?: string;
    };

const KNOWN = new Set<string>([...Object.keys(EXPR_FUNCTIONS), 'if', 'and', 'or', 'not']);
const isWord = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}_.]/u.test(ch);
/** The label's words: runs of white space count as one, and case does not matter. */
const words = (label: string): string[] => label.trim().toLowerCase().split(/\s+/);

/** Length of `label` at `at` in `lower` (already lower case), or 0. A match ends at the end of a word. */
function matchAt(lower: string, at: number, label: readonly string[]): number {
  let i = at;
  for (let w = 0; w < label.length; w++) {
    if (w > 0) {
      const from = i;
      while (/\s/.test(lower[i] ?? '')) i++;
      if (i === from) return 0;
    }
    if (!lower.startsWith(label[w]!, i)) return 0;
    i += label[w]!.length;
  }
  return isWord(lower[i]) && isWord(lower[i - 1]) ? 0 : i - at;
}

/**
 * Read a formula typed as in a spreadsheet into an expression (KERNEL §10.1): the leading `=` is optional; size
 * names match whatever their case, the longest first (`Shell ID` before `Shell`); function names in any case;
 * `PI()`, `<>`, `=` as a comparison, `;` between arguments and `10%` are understood. The expression is parsed, so
 * `ok` means it can be evaluated over `names`.
 */
export function formulaToExpression(text: string, names: readonly FormulaName[]): FormulaResult {
  const src = text.trim().replace(/^=/, '');
  const lower = src.toLowerCase();
  const sorted = names
    .map((n) => ({ name: n.name, words: words(n.label) }))
    .filter((n) => n.words[0] !== '')
    .sort((a, b) => b.words.join(' ').length - a.words.join(' ').length);
  let out = '';
  let unknown: string | undefined;
  let i = 0;
  // Lower-casing keeps the length for every letter a label may have; if it ever does not, match nothing by label.
  const labels = lower.length === src.length ? sorted : [];
  while (i < src.length) {
    const ch = src[i]!;
    const starts = !isWord(src[i - 1]);
    const hit = starts && labels.find((n) => matchAt(lower, i, n.words) > 0);
    const length = hit ? matchAt(lower, i, hit.words) : 0;
    // A size called like a function is the function when `(` follows.
    if (hit && !(KNOWN.has(lower.slice(i, i + length)) && /^\s*\(/.test(src.slice(i + length)))) {
      out += ` ${hit.name} `;
      i += length;
      continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))?.[0];
    if (number !== undefined && starts) {
      i += number.length;
      const percent = /^\s*%/.exec(src.slice(i))?.[0];
      out += percent === undefined ? number : `(${number}/100)`;
      i += percent?.length ?? 0;
      continue;
    }
    if (/[\p{L}_]/u.test(ch)) {
      const word = /^[\p{L}\p{N}_.]+/u.exec(src.slice(i))![0];
      const fn = word.toLowerCase();
      const call = /^\s*\(/.test(src.slice(i + word.length));
      if (fn === 'pi') {
        const paren = /^\s*\(\s*\)/.exec(src.slice(i + word.length))?.[0];
        out += 'PI';
        i += word.length + (paren?.length ?? 0);
      } else if (call && KNOWN.has(fn)) {
        out += fn;
        i += word.length;
      } else if (call) {
        return { ok: false, code: 'expr.unknown-function', message: `${word}( ) is not a function here.` };
      } else {
        // The run of plain words, for the message: `Shel ID`, not `Shel`.
        unknown ??= /^[\p{L}\p{N}_.]+(?:\s+[\p{L}\p{N}_.]+)*/u.exec(src.slice(i))![0];
        out += ' unknown_size ';
        i += word.length;
      }
      continue;
    }
    if (src.startsWith('<>', i)) {
      out += '!=';
      i += 2;
    } else if (/^[<>!=]=/.test(src.slice(i))) {
      out += src.slice(i, i + 2);
      i += 2;
    } else if (ch === '=') {
      out += '==';
      i++;
    } else {
      out += ch === ';' ? ',' : ch;
      i++;
    }
  }
  if (unknown !== undefined)
    return {
      ok: false,
      code: 'expr.unknown-identifier',
      message: `"${unknown}" is not a size here.`,
      unknown,
    };
  const parsed = parseExpression(out, { names: names.map((n) => n.name) });
  if (!parsed.ok) {
    const d = parsed.diagnostics[0]!;
    return { ok: false, code: d.code, message: d.message };
  }
  return { ok: true, expression: parsed.expr.normalized, names: [...parsed.expr.identifiers] };
}

/**
 * The formula an engineer sees for a stored expression: `Shell_ID - 60` → `=Shell ID - 60`, functions in capitals,
 * `==` as `=` and `!=` as `<>`. Text that does not parse is returned as it is, after `=`. Reading the result back
 * with the same names gives the same expression.
 */
export function expressionToFormula(expression: string, names: readonly FormulaName[]): string {
  const parsed = parseExpression(expression);
  if (!parsed.ok) return `=${expression}`;
  const text = printExpression(parsed.expr);
  const labels = new Map(names.map((n) => [n.name, n.label]));
  const shown = text.replace(/[A-Za-z_][A-Za-z0-9_]*(\()?|==|!=/g, (m, call: string | undefined) => {
    if (m === '==') return '=';
    if (m === '!=') return '<>';
    if (call) return m === 'ceil(' ? 'CEILING(' : m.toUpperCase();
    return labels.get(m) ?? (Object.hasOwn(EXPR_CONSTANTS, m) ? `${m}()` : m);
  });
  return `=${shown}`;
}
