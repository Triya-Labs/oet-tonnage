// Deterministic number formatting for basis strings (KERNEL §11). No locale calls (KERNEL §12): the output
// is the same in every browser and in Node. Display rounding for the UI lives in `units/`.

/** Fixed decimals with trailing zeros trimmed; `-0` prints as `0`. */
function fixed(n: number, decimals: number): string {
  let s = (n + 0).toFixed(decimals);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

/** Group the integer part in thousands with `,` (e.g. `4006` → `4,006`). */
function group(s: string): string {
  const [int, frac] = s.split('.') as [string, string | undefined];
  const sign = int.startsWith('-') ? '-' : '';
  const digits = sign ? int.slice(1) : int;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + grouped + (frac === undefined ? '' : `.${frac}`);
}

/** A dimension or input value as entered: up to 3 decimals, trimmed, no grouping (`1512`, `19.05`). */
export function fmtDim(n: number): string {
  return fixed(n, 3);
}

/**
 * A computed quantity to `sig` significant digits (never rounding the integer part), trimmed and grouped:
 * `1342.37` → `1,342`, `11.304` → `11.3`, `0.471` → `0.471`.
 */
export function fmtSig(n: number, sig = 4): string {
  if (n === 0 || !Number.isFinite(n)) return fixed(n, 0);
  const decimals = Math.min(6, Math.max(0, sig - 1 - Math.floor(Math.log10(Math.abs(n)))));
  return group(fixed(n, decimals));
}
