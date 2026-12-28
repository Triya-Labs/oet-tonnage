// parts/ lookup tables: `step` (nearest lower key) and `exact` (docs/KERNEL.md §15.2, PRD §12.3).
import { describe, expect, it } from 'vitest';
import {
  compilePart,
  expandPart,
  lookupTableRow,
  parsePart,
  type LookupTable,
  type Part,
  type SizeTable,
} from '../../src/index';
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

describe('the largest size a table is meant for (KERNEL §15.8)', () => {
  // One disc whose thickness comes from the table: 10 mm up to 1000, 12 mm up to 2000.
  const part: Part = {
    id: 'own.disc',
    name: 'Blanking disc',
    version: '1.0.0',
    scope: 'project',
    inputs: [
      { name: 'D', label: 'Shell OD', unit: 'mm', default: 900 },
      { name: 't', unit: 'mm', default: 6 },
    ],
    tables: [
      {
        name: 'sizes',
        keyInput: 'D',
        mode: 'step',
        upTo: 2000,
        rows: [
          { key: 0, values: { t: 10 } },
          { key: 1000.001, values: { t: 12 } },
        ],
      },
    ],
    primitives: [{ id: 'p', kind: 'plate-circle', params: { d: 'D', t: 't' }, qty: 1 }],
    category: 'welded-internal',
    tags: [],
  };
  const at = (D: number, sizes?: SizeTable) => {
    const used = sizes ? compilePart(part, { sizes: [{ layer: 'project', tables: [sizes] }] }) : part;
    const r = expandPart(used, { qty: 1, inputValues: { D } }, { idPrefix: 'x' });
    return { t: r.inputs.find((i) => i.name === 't')?.value, codes: r.diagnostics.map((d) => d.code) };
  };

  it('is part of the stored part', () => {
    const r = parsePart(part);
    expect(r.ok && r.part.tables?.[0]?.upTo).toBe(2000);
  });
  it('gives no warning up to that size', () => {
    expect(at(1000)).toEqual({ t: 10, codes: [] });
    expect(at(2000)).toEqual({ t: 12, codes: [] });
  });
  it('does not carry over to a company table that takes the place of the rows', () => {
    const company = { id: 'c', table: 'sizes', whole: true, rows: [{ key: 0, values: { t: 14 } }] };
    expect(at(2400, company)).toEqual({ t: 14, codes: [] });
    expect(at(2400, { ...company, upTo: 2200 })).toEqual({ t: 14, codes: ['part.table-above-range'] });
  });
  it('uses the last row above it, and says so in the words of the sheet', () => {
    expect(at(2400)).toEqual({ t: 12, codes: ['part.table-above-range'] });
    const [d] = expandPart(part, { qty: 1, inputValues: { D: 2400 } }, { idPrefix: 'x' }).diagnostics;
    expect(d?.message).toBe(
      'Part "Blanking disc": Shell OD 2400 is above the largest size in its table of sizes (2000). The last row is used.',
    );
  });
});
