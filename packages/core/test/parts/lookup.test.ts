// parts/ lookup tables: `step` (nearest lower key) and `exact` (docs/KERNEL.md §15.2, PRD §12.3).
import { describe, expect, it } from 'vitest';
import { lookupTableRow, type LookupTable } from '../../src/index';
import { LUG, SADDLE_TABLE } from '../fixtures/parts';

const LUG_TABLE = LUG.tables![0]!;

describe('lookupTableRow — step mode (nearest lower key)', () => {
  // Rows 1000 / 2000 / 2800. A key picks the largest row key ≤ key; above the last row the last row applies.
  it.each([
    [1000, 1000, false], // exactly on a row
    [1999.9, 1000, false], // just below the next row
    [2000, 2000, false],
    [2799, 2000, false],
    [3000, 2800, false], // above the last row → last row
    [1e6, 2800, false],
  ])('key %d → row %d', (key, rowKey, below) => {
    const r = lookupTableRow(SADDLE_TABLE, key);
    expect(r).toMatchObject({ ok: true, belowRange: below });
    expect(r.ok && r.row.key).toBe(rowKey);
  });

  it('below the first row uses the first row and says so', () => {
    const r = lookupTableRow(SADDLE_TABLE, 800);
    expect(r).toMatchObject({ ok: true, belowRange: true });
    expect(r.ok && r.row.key).toBe(1000);
  });

  it('tolerates float noise on a row key (1e-9 relative, as expr comparisons)', () => {
    // 0.1 + 0.2 = 0.30000000000000004 must land on the 0.3 row, and 0.3 − 1e-12 too.
    const t: LookupTable = {
      name: 'x',
      keyInput: 'k',
      mode: 'step',
      rows: [
        { key: 0.2, values: { a: 1 } },
        { key: 0.3, values: { a: 2 } },
      ],
    };
    const near = lookupTableRow(t, 0.1 + 0.2);
    expect(near.ok && near.row.values.a).toBe(2);
    const under = lookupTableRow(t, 0.3 - 1e-12);
    expect(under.ok && under.row.values.a).toBe(2);
  });
});

describe('lookupTableRow — exact mode', () => {
  it('matches a row key exactly (within 1e-9 relative)', () => {
    const r = lookupTableRow(LUG_TABLE, 300);
    expect(r.ok && r.row.values.t).toBe(16);
    const noisy = lookupTableRow(LUG_TABLE, 300 * (1 + 1e-12));
    expect(noisy.ok && noisy.row.values.t).toBe(16);
  });

  it('a key between rows has no match', () => {
    expect(lookupTableRow(LUG_TABLE, 200)).toEqual({ ok: false });
    expect(lookupTableRow(LUG_TABLE, 600)).toEqual({ ok: false });
  });

  it('a non-finite key never matches', () => {
    expect(lookupTableRow(LUG_TABLE, Number.NaN)).toEqual({ ok: false });
    expect(lookupTableRow(SADDLE_TABLE, Number.NaN)).toEqual({ ok: false });
  });
});
