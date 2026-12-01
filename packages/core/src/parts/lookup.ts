// Lookup tables (docs/KERNEL.md §15.2, PRD §12.3): `step` = nearest lower key, `exact` = equal key.
import { EXPR_COMPARE_TOLERANCE } from '../expr/evaluate';
import type { LookupTable } from '../model/parts';

export type LookupRow = LookupTable['rows'][number];

export type TableLookup = { ok: true; row: LookupRow; belowRange: boolean } | { ok: false };

/** Same tolerance as expression comparisons (ADR-0011): 1e-9 relative, absolute near 0. */
function nearlyEqual(a: number, b: number): boolean {
  return a === b || Math.abs(a - b) <= EXPR_COMPARE_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * Find the row for `key` (the table's key input, in its unit: mm, kg, count…). `step`: the row with the
 * largest key ≤ `key`; above the last row the last row; below the first row the first row with
 * `belowRange: true`. `exact`: the row whose key equals `key`. Keys compare within 1e-9 relative so float
 * noise from an expression never skips a row. Rows are strictly ascending (schema). A non-finite key never
 * matches. Implements docs/KERNEL.md §15.2.
 */
export function lookupTableRow(table: LookupTable, key: number): TableLookup {
  if (!Number.isFinite(key)) return { ok: false };
  const rows = table.rows;
  if (table.mode === 'exact') {
    const row = rows.find((r) => nearlyEqual(r.key, key));
    return row ? { ok: true, row, belowRange: false } : { ok: false };
  }
  let found: LookupRow | undefined;
  for (const r of rows) {
    if (r.key < key || nearlyEqual(r.key, key)) found = r;
    else break;
  }
  if (found) return { ok: true, row: found, belowRange: false };
  const first = rows[0];
  return first ? { ok: true, row: first, belowRange: true } : { ok: false };
}
