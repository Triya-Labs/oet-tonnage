// Rate card editor model (ADR-0091): card ⇄ rows, the empty template, typed values, duplicate cells, CSV paste.
import { rateCardIssues, type RateCard } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { parseCell, validateCell } from '../components/table/columns';
import {
  csvHeader,
  emptyRateCard,
  extraColumns,
  extraRows,
  fabricationColumns,
  fabricationRows,
  familyOptions,
  materialColumns,
  materialRows,
  parseAmount,
  parsePercent,
  parseRateCsv,
  specOptions,
  splitCsvLine,
  withBlock,
  withExtras,
  withFabrication,
  withMaterial,
  type SpecChoice,
} from './rateCard';

const families = familyOptions([
  { id: 'cs', name: 'Carbon steel' },
  { id: 'ss316', name: '316 type' },
]);
const specInfo = new Map<string, SpecChoice>([
  ['SA-516 Gr.70', { id: 'SA-516 Gr.70', name: 'SA-516 Gr.70', form: 'plate' }],
  ['SA-106 Gr.B', { id: 'SA-106 Gr.B', name: 'SA-106 Gr.B', form: 'pipe' }],
]);
const specs = specOptions([...specInfo.values()]);
let n = 0;
const ctx = { families, specs, specInfo, newId: () => `id-${++n}` };

// Synthetic card in a made-up currency: no real prices anywhere.
const card: RateCard = {
  currency: 'XC',
  material: [
    { familyId: 'cs', form: 'plate', ratePerKg: 1.5 },
    { familyId: 'cs', form: 'plate', specId: 'SA-516 Gr.70', ratePerKg: 1.75 },
  ],
  fabrication: [{ equipmentClass: 'vessel-vertical', familyId: 'cs', ratePerKg: 2.25 }],
  extras: [{ id: 'x1', label: 'Painting', kind: 'percent', value: 0.05, scope: 'equipment' }],
};

describe('rate card rows', () => {
  it('the empty template has a trimmed currency and no rates', () => {
    expect(emptyRateCard('  XC ')).toEqual({ currency: 'XC', material: [], fabrication: [], extras: [] });
  });

  it('round-trips each block through its rows, dropping the position ids', () => {
    expect(withMaterial(card, materialRows(card))).toEqual(card);
    expect(withFabrication(card, fabricationRows(card))).toEqual(card);
    expect(withExtras(card, extraRows(card))).toEqual(card);
    expect(materialRows(card).map((r) => r.id)).toEqual(['m0', 'm1']);
  });

  it('a cleared spec leaves no specId key', () => {
    const rows = materialRows(card).map((r) => ({ ...r, specId: '' }));
    expect(withMaterial(card, rows).material.every((r) => !('specId' in r))).toBe(true);
  });

  it('append keeps the existing rows, replace swaps the block only', () => {
    const add = [{ id: '', equipmentClass: 'tank', familyId: 'cs', ratePerKg: 3 }];
    expect(withBlock(card, 'fabrication', add, 'append').fabrication).toHaveLength(2);
    const replaced = withBlock(card, 'fabrication', add, 'replace');
    expect(replaced.fabrication).toEqual([{ equipmentClass: 'tank', familyId: 'cs', ratePerKg: 3 }]);
    expect(replaced.material).toEqual(card.material);
  });
});

describe('typed values', () => {
  it('reads rates, thousands separators and refuses negatives and words', () => {
    expect(parseAmount('1.25')).toEqual({ ok: true, value: 1.25 });
    expect(parseAmount('1,250.5')).toEqual({ ok: true, value: 1250.5 });
    expect(parseAmount('-1').ok).toBe(false);
    expect(parseAmount('abc').ok).toBe(false);
    expect(parseAmount('').ok).toBe(false);
  });

  it('a percentage is typed in percent and stored as a fraction (DATA-MODEL §0)', () => {
    expect(parsePercent('5')).toEqual({ ok: true, value: 0.05 });
    expect(parsePercent('12.5 %')).toEqual({ ok: true, value: 0.125 });
    expect(parsePercent('x%').ok).toBe(false);
  });

  it('the extras value column follows the row kind', () => {
    const [, , value] = extraColumns({ currency: 'XC' });
    const pct = { id: 'a', label: 'OH', kind: 'percent' as const, value: 0.1, scope: 'project' as const };
    const lump = { ...pct, kind: 'lump' as const, value: 4000 };
    expect(value!.format!(pct.value, pct)).toBe('10 %');
    expect(value!.format!(lump.value, lump)).toBe('4000');
    expect(parseCell(value!, '10', pct)).toEqual({ ok: true, value: 0.1 });
    expect(parseCell(value!, '4000', lump)).toEqual({ ok: true, value: 4000 });
  });
});

describe('cell validation', () => {
  const cols = materialColumns({ currency: 'XC', families, specs, specInfo });
  const rows = materialRows({ ...card, material: [card.material[0]!, { ...card.material[0]! }] });

  it('flags the repeat, not the first row (the kernel uses the first)', () => {
    const family = cols.find((c) => c.id === 'familyId')!;
    expect(validateCell(family, rows[0]!, rows)).toBeUndefined();
    expect(validateCell(family, rows[1]!, rows)).toMatch(/Repeats an earlier row/);
    // The kernel reports the same row.
    expect(rateCardIssues({ ...card, material: rows.map(({ id: _i, ...r }) => r) })[0]?.path).toBe(
      'rateCard.material[1]',
    );
  });

  it('a spec of another form is refused', () => {
    const spec = cols.find((c) => c.id === 'specId')!;
    const row = { ...rows[0]!, specId: 'SA-106 Gr.B' };
    expect(validateCell(spec, row, [row])).toMatch(/pipe spec/);
    expect(validateCell(spec, { ...row, specId: 'nope' }, [row])).toMatch(/not in the material library/);
  });

  it('fabrication rows flag a repeated class × family', () => {
    const cols2 = fabricationColumns({ currency: 'XC', families });
    const r = fabricationRows({ ...card, fabrication: [card.fabrication[0]!, card.fabrication[0]!] });
    expect(validateCell(cols2[0]!, r[1]!, r)).toMatch(/Repeats/);
    expect(validateCell(cols2[0]!, r[0]!, r)).toBeUndefined();
  });
});

describe('CSV paste', () => {
  it('splits quoted cells', () => {
    expect(splitCsvLine('a,"b,c","d ""e"""', ',')).toEqual(['a', 'b,c', 'd "e"']);
  });

  it('material rows with a header, by family name or id, in any column order', () => {
    const r = parseRateCsv(
      'material',
      'rate,form,family,spec\n1.5,plate,Carbon steel,\n2.5,Plate,ss316,\n1.75,plate,cs,SA-516 Gr.70',
      ctx,
    );
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { id: '', familyId: 'cs', form: 'plate', ratePerKg: 1.5 },
      { id: '', familyId: 'ss316', form: 'plate', ratePerKg: 2.5 },
      { id: '', familyId: 'cs', form: 'plate', specId: 'SA-516 Gr.70', ratePerKg: 1.75 },
    ]);
  });

  it('without a header the columns are in template order; tab and semicolon work', () => {
    expect(csvHeader('fabrication')).toEqual(['class', 'family', 'rate']);
    const r = parseRateCsv('fabrication', 'Atmospheric tank\tcs\t2\nexchanger-bundle\tss316\t4.5', ctx);
    expect(r.errors).toEqual([]);
    expect(parseRateCsv('fabrication', 'tank;cs;2', ctx).rows).toEqual([
      { id: '', equipmentClass: 'tank', familyId: 'cs', ratePerKg: 2 },
    ]);
    expect(r.rows).toEqual([
      { id: '', equipmentClass: 'tank', familyId: 'cs', ratePerKg: 2 },
      { id: '', equipmentClass: 'exchanger-bundle', familyId: 'ss316', ratePerKg: 4.5 },
    ]);
  });

  it('extras: a percentage in percent, a lump in currency, ids minted per row', () => {
    const r = parseRateCsv(
      'extras',
      'label,kind,value,scope\nOverhead,percent,10 %,project\nNDT,lump,"1,200",equipment',
      ctx,
    );
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { id: expect.stringMatching(/^id-/), label: 'Overhead', kind: 'percent', value: 0.1, scope: 'project' },
      { id: expect.stringMatching(/^id-/), label: 'NDT', kind: 'lump', value: 1200, scope: 'equipment' },
    ]);
  });

  it('all or nothing: every refused line is reported with its number', () => {
    const r = parseRateCsv(
      'material',
      'family,form,spec,rate\ncs,plate,,1\nunobtainium,plate,,2\ncs,pipe,SA-516 Gr.70,x',
      ctx,
    );
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([
      'Line 3: Material family "unobtainium" is not recognised.',
      expect.stringMatching(/^Line 4: SA-516 Gr.70 is a plate spec/),
      expect.stringMatching(/^Line 4: "x" is not a rate/),
    ]);
  });

  it('refuses unknown or missing header columns and empty text', () => {
    expect(parseRateCsv('material', 'family,colour,rate\ncs,red,1', ctx).errors[0]).toMatch(
      /Unknown column: colour/,
    );
    expect(parseRateCsv('material', 'family,rate\ncs,1', ctx).errors[0]).toMatch(/Missing column: form/);
    expect(parseRateCsv('extras', '  \n', ctx).errors).toEqual(['Nothing to import.']);
  });
});
