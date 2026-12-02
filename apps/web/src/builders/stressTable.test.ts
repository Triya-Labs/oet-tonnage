// S table editor model (ADR-0089): rows of a spec after layering, and how edits become project overrides.
// The `stress.synthetic` table is a SYNTHETIC fixture with round numbers, not data.
import { buildDatasetIndex, type DatasetOverride } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  datasetResolverFor,
  defaultTempLabel,
  overrideValues,
  stressKey,
  stressRows,
  stressSpecNames,
  withStressOverride,
} from './stressTable';

const SYNTH = {
  name: 'stress.sec2d-small',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { stress: 'MPa', temperature: 'C' },
  columns: ['spec', 'temp', 'tempC', 'stressMPa', 'verifiedBy'],
  rows: [
    ['X-2', 'RT', null, 110, 'human:t'],
    ['X-2', '100 C', 100, 100, null],
    ['X-2', '300 C', 300, 80, null],
    ['Y-1', 'RT', null, 120, null],
  ],
};
const env = { datasets: buildDatasetIndex([SYNTH]).index };
const ids = (() => {
  let n = 0;
  return () => `id${++n}`;
})();

describe('stress rows', () => {
  const base = datasetResolverFor(env, []);

  it('lists the specs and the rows of one spec, the unbounded RT row first', () => {
    expect(stressSpecNames(base)).toEqual(['X-2', 'Y-1']);
    const rows = stressRows(base, base, 'x-2');
    expect(rows.map((r) => [r.temp, r.tempC, r.stressMPa, r.layer])).toEqual([
      ['RT', undefined, 110, 'builtin'],
      ['100 C', 100, 100, 'builtin'],
      ['300 C', 300, 80, 'builtin'],
    ]);
    expect(rows[1]!.note).toBe('stress.sec2d-small v0.1.0 row X-2|100 C');
  });

  it('a project override shows its layer and value; a row only the override has is custom', () => {
    const over: DatasetOverride[] = [
      { id: 'o1', dataset: 'stress.sec2d-small', key: 'X-2|300 C', values: { stressMPa: 70 } },
      { id: 'o2', dataset: 'stress.sec2d-small', key: 'X-2|400 C', values: { tempC: 400, stressMPa: 50 } },
    ];
    const rows = stressRows(datasetResolverFor(env, over), base, 'X-2');
    expect(rows.map((r) => [r.temp, r.stressMPa, r.layer, r.custom])).toEqual([
      ['RT', 110, 'builtin', false],
      ['100 C', 100, 'builtin', false],
      ['300 C', 70, 'project', false],
      ['400 C', 50, 'project', true],
    ]);
  });
});

describe('overrides from edits', () => {
  it('only columns that differ from the row underneath are stored', () => {
    expect(overrideValues({ tempC: 100, stressMPa: 100 }, { tempC: 100, stressMPa: 90 })).toEqual({
      stressMPa: 90,
    });
    expect(overrideValues({ tempC: 100, stressMPa: 100 }, { tempC: 100, stressMPa: 100 })).toEqual({});
    expect(overrideValues(undefined, { tempC: 400, stressMPa: 50 })).toEqual({ tempC: 400, stressMPa: 50 });
  });

  it('adds, replaces, keeps and removes the override of a key without touching others', () => {
    const none: readonly DatasetOverride[] = [];
    const a = withStressOverride(none, 'X-2|300 C', { stressMPa: 70 }, ids, 'stress.sec2d-small');
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      dataset: 'stress.sec2d-small',
      key: 'X-2|300 C',
      values: { stressMPa: 70 },
    });
    expect(withStressOverride(a, 'X-2|300 C', { stressMPa: 70 }, ids, 'stress.sec2d-small')).toBe(a);
    const b = withStressOverride(a, 'X-2|300 C', { stressMPa: 65 }, ids, 'stress.sec2d-small');
    expect(b[0]!.id).toBe(a[0]!.id);
    expect(b[0]!.values).toEqual({ stressMPa: 65 });
    const other: DatasetOverride = { id: 'z', dataset: 'pipe.b36', key: '6|40', values: { wallMm: 7 } };
    const c = withStressOverride([other, ...b], 'X-2|300 C', {}, ids, 'stress.sec2d-small');
    expect(c).toEqual([other]);
    expect(withStressOverride([other], 'X-2|300 C', {}, ids, 'stress.sec2d-small')).toEqual([other]);
  });

  it('natural key and label of a typed row', () => {
    expect(defaultTempLabel(300)).toBe('300 C');
    expect(defaultTempLabel(287.5)).toBe('287.5 C');
    expect(stressKey('x-2', '300 C')).toBe('X-2|300 C');
    expect(stressKey('', '300 C')).toBeUndefined();
  });
});
