// Override layering and typed accessors (docs/DATASETS.md §3, ARCHITECTURE §6):
// builtin ← pack ← library ← project ← item, sparse by natural key, every value with its provenance.
import { describe, expect, it } from 'vitest';
import {
  boltingDataset,
  buildDatasetIndex,
  createDatasetResolver,
  describeProvenance,
  primitiveGeometry,
  type DatasetOverride,
  type OverrideLayer,
} from '../../src/index';
import { ALL, BOLTING } from './fixtures';

const { index } = buildDatasetIndex(ALL);

let n = 0;
/** A DatasetOverride with a fresh canonical UUID id (the ids only need to be distinct here). */
function ov(dataset: string, key: string, values: Record<string, number | string>): DatasetOverride {
  n += 1;
  return { id: `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`, dataset, key, values };
}

describe('bolting of flanges above NPS 24 (ADR-0126)', () => {
  // Synthetic rows, told apart by the bolt count: B16.5 8 (NPS 6), Series A 24, Series B 36 (NPS 30).
  const large = (name: string, count: number) => ({
    ...BOLTING,
    name,
    rows: [['30', 150, count, '1-1/4', 32, 250, 50, 32]],
  });
  const idx = buildDatasetIndex([BOLTING, large('bolting.b1647a', 24), large('bolting.b1647b', 36)]).index;
  const count = (r: ReturnType<ReturnType<typeof createDatasetResolver>['bolting']>) =>
    r.ok ? r.value.values['count'] : r.diagnostic.code;

  it('names the table by size and flange type', () => {
    expect(boltingDataset(24, 'WN')).toBe('bolting.b165');
    expect(boltingDataset('1-1/2', 'WN')).toBe('bolting.b165');
    expect(boltingDataset(26, 'WN')).toBe('bolting.b1647a');
    expect(boltingDataset('26', 'BL')).toBe('bolting.b1647a');
    expect(boltingDataset(26)).toBe('bolting.b1647a');
    expect(boltingDataset(26, 'WN-B')).toBe('bolting.b1647b');
    expect(boltingDataset(60, 'bl-b')).toBe('bolting.b1647b');
  });

  it('serves the row of that table', () => {
    const r = createDatasetResolver(idx);
    expect(count(r.bolting(6, 150, { flangeType: 'WN' }))).toBe(8);
    expect(count(r.bolting(30, 150, { flangeType: 'WN' }))).toBe(24);
    expect(count(r.bolting(30, 150, { flangeType: 'WN-B' }))).toBe(36);
    expect(count(r.bolting(30, 300, { flangeType: 'WN' }))).toBe('dataset.row-missing');
    expect(Object.keys(r.used())).toEqual(['bolting.b1647a|30|150', 'bolting.b1647b|30|150', 'bolting.b165|6|150']);
  });

  it('a large size someone added to the B16.5 table earlier still counts', () => {
    const own = ov('bolting.b165', '30|150', { count: 28, boltDiaMm: 32, studLenMm: 250, nutAfMm: 50, nutHMm: 32 });
    const r = createDatasetResolver(idx, [{ layer: 'project', overrides: [own] }]);
    expect(count(r.bolting(30, 150, { flangeType: 'WN-B' }))).toBe(28);
  });
});

describe('builtin rows', () => {
  const r = createDatasetResolver(index);

  it('resolves a pipe row with builtin provenance, whatever spelling the caller uses', () => {
    const want = {
      od: 100,
      wall: 10,
      provenance: { layer: 'builtin', datasetVersion: '1.0.0', rowId: '6|40', source: 'pipe.b36' },
    };
    expect(r.pipe(6, '40')).toEqual({ ok: true, value: want });
    expect(r.pipe('6"', 'Sch 40')).toEqual({ ok: true, value: want });
    expect(r.pipe(1.25, 80)).toMatchObject({ ok: true, value: { od: 40, wall: 5 } });
    expect(r.pipe('1 1/4', 'sch80')).toMatchObject({ ok: true, value: { od: 40, wall: 5 } });
  });

  it('resolves a tube by OD in mm (matched to the odMm column) or by inch label, and BWG', () => {
    expect(r.tube(19.05, 16)).toEqual({
      ok: true,
      value: {
        od: 19.05,
        wall: 1.5,
        provenance: { layer: 'builtin', datasetVersion: '1.0.0', rowId: '3/4|16', source: 'tube.tema' },
      },
    });
    expect(r.tube('3/4', '16')).toMatchObject({ ok: true, value: { od: 19.05, wall: 1.5 } });
    expect(r.tube(15.875, 18)).toMatchObject({ ok: true, value: { wall: 1 } });
    // 19.0 mm is not a listed OD (|19.0 − 19.05| = 0.05 mm > 0.001 mm tolerance).
    expect(r.tube(19, 16)).toMatchObject({ ok: false, diagnostic: { code: 'dataset.row-missing' } });
  });

  it('resolves flanges by catalogue (short or full name), NPS, class and type', () => {
    const want = {
      ok: true,
      value: {
        kg: 10,
        provenance: { layer: 'builtin', datasetVersion: '2.1.0', rowId: '6|150|WN', source: 'flange.testcat' },
      },
    };
    expect(r.flange('testcat', 6, 150, 'WN')).toEqual(want);
    expect(r.flange('flange.testcat', '6', '#150', 'wn')).toEqual(want);
    expect(r.flange('testcat', 6, 150, 'BL')).toMatchObject({ ok: true, value: { kg: 12 } });
  });

  it('resolves fittings, bolting, presets and materials rows', () => {
    expect(r.fitting('elbow90', 6, 'Sch 40')).toMatchObject({ ok: true, value: { kg: 25 } });
    expect(r.bolting(6, 150)).toMatchObject({
      ok: true,
      value: { values: { nps: '6', cls: 150, count: 8, boltDia: '3/4', boltDiaMm: 20, studLenMm: 100, nutAfMm: 30, nutHMm: 20 } },
    });
    expect(r.preset('trays', 'Sieve')).toMatchObject({
      ok: true,
      value: {
        values: { key: 'sieve', kgPerM2: 30, note: 'approximate' },
        provenance: { layer: 'builtin', datasetVersion: '0.1.0', rowId: 'SIEVE', source: 'preset.trays' },
      },
    });
    expect(r.row('materials', 'cs-plate')).toMatchObject({
      ok: true,
      value: { dataset: 'materials', key: 'cs-plate', values: { id: 'cs-plate', familyId: 'cs', density: 7000 } },
    });
    // Material ids are exact: no case folding.
    expect(r.row('materials', 'CS-PLATE')).toMatchObject({ ok: false });
  });

  it('searches section catalogues in name order unless an order is given', () => {
    expect(r.section('aa 100')).toMatchObject({
      ok: true,
      value: { kgPerM: 10, provenance: { source: 'section.aa', rowId: 'AA 100' } },
    });
    expect(r.section('AA 100', { datasets: ['section.bb', 'section.aa'] })).toMatchObject({
      ok: true,
      value: { kgPerM: 99, provenance: { source: 'section.bb' } },
    });
    expect(r.section('BB 200')).toMatchObject({ ok: true, value: { kgPerM: 20 } });
    expect(r.section('CC 1')).toEqual({
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'dataset.row-missing',
        message: 'No section "CC 1" in section.aa, section.bb.',
      },
    });
  });

  it('lists every row of a dataset sorted by key', () => {
    const rows = r.rows('pipe.b36');
    expect(rows.map((x) => x.key)).toEqual(['1-1/4|80', '1/2|10S', '1/2|STD', '6|40']);
    expect(rows[3]).toEqual({
      dataset: 'pipe.b36',
      key: '6|40',
      values: { nps: '6', schedule: '40', standard: 'B36.10M', odMm: 100, wallMm: 10 },
      provenance: { layer: 'builtin', datasetVersion: '1.0.0', rowId: '6|40', source: 'pipe.b36' },
      layers: [{ layer: 'builtin', columns: ['nps', 'schedule', 'standard', 'odMm', 'wallMm'] }],
    });
  });
});

describe('misses are diagnostics, never exceptions', () => {
  const r = createDatasetResolver(index);

  it('reports a missing row with the dataset version', () => {
    expect(r.pipe(6, '45')).toEqual({
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'dataset.row-missing',
        message: 'pipe.b36 1.0.0 has no row nps|schedule = 6|45.',
      },
    });
  });

  it('reports a key it cannot read', () => {
    expect(r.pipe(0.3, '40')).toEqual({
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'dataset.bad-key',
        message: 'pipe.b36: nps "0.3" is not a valid fraction label.',
      },
    });
  });

  it('reports a dataset that is not loaded and a group with no layout', () => {
    expect(r.flange('othercat', 6, 150, 'WN')).toEqual({
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'dataset.not-loaded',
        message: 'Dataset flange.othercat is not loaded.',
      },
    });
    expect(r.row('widgets.acme', 'x')).toMatchObject({ ok: false, diagnostic: { code: 'dataset.unknown' } });
    expect(r.rows('flange.othercat')).toEqual([]);
  });

  it('reports a required value that is missing after layering', () => {
    const r2 = createDatasetResolver(index, [
      { layer: 'project', overrides: [ov('pipe.b36', '10|40', { odMm: 200 })] },
    ]);
    expect(r2.pipe(10, 40)).toEqual({
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'dataset.value-missing',
        message: 'pipe.b36 row 10|40 has no numeric wallMm.',
      },
    });
  });
});

describe('override layering', () => {
  it('overrides sparsely: only the given columns change, provenance names the top layer', () => {
    const o = ov('pipe.b36', '6|40', { wallMm: 12 });
    const r = createDatasetResolver(index, [{ layer: 'project', overrides: [o] }]);
    expect(r.diagnostics).toEqual([]);
    const row = r.row('pipe.b36', [6, '40']);
    expect(row).toEqual({
      ok: true,
      value: {
        dataset: 'pipe.b36',
        key: '6|40',
        values: { nps: '6', schedule: '40', standard: 'B36.10M', odMm: 100, wallMm: 12 },
        provenance: { layer: 'project', datasetVersion: '1.0.0', rowId: '6|40', source: 'pipe.b36' },
        layers: [
          { layer: 'builtin', columns: ['nps', 'schedule', 'standard', 'odMm', 'wallMm'] },
          { layer: 'project', overrideId: o.id, columns: ['wallMm'] },
        ],
      },
    });
    expect(r.pipe(6, 40)).toMatchObject({ ok: true, value: { od: 100, wall: 12 } });
  });

  it('applies layers in the fixed order builtin ← pack ← library ← project ← item, not array order', () => {
    const layers: OverrideLayer[] = [
      { layer: 'project', overrides: [ov('flange.testcat', '6|150|WN', { massKg: 13 })] },
      { layer: 'pack', overrides: [ov('flange.testcat', '6|150|WN', { massKg: 11 })] },
      { layer: 'library', overrides: [ov('flange.testcat', '6|150|WN', { massKg: 12 })] },
    ];
    const r = createDatasetResolver(index, layers);
    expect(r.flange('testcat', 6, 150, 'WN')).toMatchObject({
      ok: true,
      value: { kg: 13, provenance: { layer: 'project' } },
    });
    // The item layer (one row's own override, e.g. a nozzle's flange weight) wins over everything.
    const item = r.flange('testcat', 6, 150, 'WN', { item: { massKg: 14 } });
    expect(item).toMatchObject({ ok: true, value: { kg: 14, provenance: { layer: 'item' } } });
    const traced = r.row('flange.testcat', '6|150|WN', { item: { massKg: 14 } });
    expect(traced.ok && traced.value.layers.map((l) => [l.layer, l.columns])).toEqual([
      ['builtin', ['nps', 'cls', 'type', 'massKg']],
      ['pack', ['massKg']],
      ['library', ['massKg']],
      ['project', ['massKg']],
      ['item', ['massKg']],
    ]);
    // Without the project layer the library value shows.
    const r2 = createDatasetResolver(index, layers.slice(1));
    expect(r2.flange('testcat', 6, 150, 'WN')).toMatchObject({ ok: true, value: { kg: 12 } });
  });

  it('matches override keys by their normalised spelling', () => {
    const r = createDatasetResolver(index, [
      { layer: 'project', overrides: [ov('flange.testcat', ' 6 | #150 | wn ', { massKg: 9 })] },
    ]);
    expect(r.flange('testcat', '6', 150, 'WN')).toMatchObject({ ok: true, value: { kg: 9 } });
  });

  it('adds a row that the builtin dataset lacks, with no dataset version in its provenance', () => {
    const r = createDatasetResolver(index, [
      { layer: 'library', overrides: [ov('pipe.b36', '1.5|160', { odMm: 50, wallMm: 9 })] },
    ]);
    expect(r.pipe('1-1/2', '160')).toEqual({
      ok: true,
      value: { od: 50, wall: 9, provenance: { layer: 'library', rowId: '1-1/2|160', source: 'pipe.b36' } },
    });
    expect(r.rows('pipe.b36').map((x) => x.key)).toContain('1-1/2|160');
  });

  it('serves a whole dataset that exists only as overrides (a project-scoped catalogue)', () => {
    const r = createDatasetResolver(index, [
      { layer: 'project', overrides: [ov('flange.mycat', '6|150|WN', { massKg: 21 })] },
    ]);
    expect(r.flange('mycat', 6, 150, 'WN')).toEqual({
      ok: true,
      value: { kg: 21, provenance: { layer: 'project', rowId: '6|150|WN', source: 'flange.mycat' } },
    });
    expect(r.flange('mycat', 6, 300, 'WN')).toEqual({
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'dataset.row-missing',
        message: 'flange.mycat (overrides only) has no row nps|cls|type = 6|300|WN.',
      },
    });
  });

  it('lets a later override in the same layer win, with a warning', () => {
    const a = ov('pipe.b36', '6|40', { odMm: 101, wallMm: 11 });
    const b = ov('pipe.b36', '6|Sch 40', { odMm: 102 });
    const r = createDatasetResolver(index, [{ layer: 'project', overrides: [a, b] }]);
    expect(r.pipe(6, 40)).toMatchObject({ ok: true, value: { od: 102, wall: 11 } });
    expect(r.diagnostics).toEqual([
      {
        severity: 'warning',
        code: 'dataset.override-duplicate',
        message: `pipe.b36 row 6|40 is overridden twice in the project layer; override ${b.id} wins for odMm.`,
        sourceId: b.id,
        path: 'key',
      },
    ]);
  });

  it('rejects overrides it cannot apply and keeps the good parts', () => {
    const badKey = ov('pipe.b36', '6', { odMm: 1 });
    const unknown = ov('widgets.acme', 'x', { a: 1 });
    const cols = ov('pipe.b36', '6|40', {
      nps: '8', // key column
      srcValue: 'x', // provenance column
      colour: 'red', // not a column of pipe.b36
      wallMm: 'thick', // required numeric column given text
      odMm: 105, // fine
    });
    const r = createDatasetResolver(index, [{ layer: 'project', overrides: [badKey, unknown, cols] }]);
    expect(r.diagnostics.map((d) => [d.code, d.sourceId, d.path])).toEqual([
      ['dataset.override-bad-key', badKey.id, 'key'],
      ['dataset.override-unknown-dataset', unknown.id, 'dataset'],
      ['dataset.override-bad-column', cols.id, 'values.nps'],
      ['dataset.override-bad-column', cols.id, 'values.srcValue'],
      ['dataset.override-bad-column', cols.id, 'values.colour'],
      ['dataset.override-bad-value', cols.id, 'values.wallMm'],
    ]);
    expect(r.diagnostics.every((d) => d.severity === 'error')).toBe(true);
    expect(r.pipe(6, 40)).toMatchObject({ ok: true, value: { od: 105, wall: 10 } });
  });

  it('reports a bad item override value as a miss', () => {
    const r = createDatasetResolver(index);
    expect(r.flange('testcat', 6, 150, 'WN', { item: { massKg: Number.NaN } })).toMatchObject({
      ok: false,
      diagnostic: { code: 'dataset.value-missing' },
    });
  });
});

describe('snapshot support: used rows and versions', () => {
  it('records each resolved row once, sorted, with values and provenance', () => {
    const r = createDatasetResolver(index, [
      { layer: 'project', overrides: [ov('flange.testcat', '6|150|WN', { massKg: 13 })] },
    ]);
    r.flange('testcat', 6, 150, 'WN');
    r.pipe(6, 40);
    r.pipe('6', 'sch 40');
    r.pipe(6, 45); // a miss records nothing
    expect(Object.keys(r.used())).toEqual(['flange.testcat|6|150|WN', 'pipe.b36|6|40']);
    expect(r.used()['flange.testcat|6|150|WN']).toEqual({
      values: { nps: '6', cls: 150, type: 'WN', massKg: 13 },
      provenance: { layer: 'project', datasetVersion: '2.1.0', rowId: '6|150|WN', source: 'flange.testcat' },
    });
    expect(r.usedVersions()).toEqual({ 'flange.testcat': '2.1.0', 'pipe.b36': '1.0.0' });
  });

  it('records an item-layer resolution under its own key so it never masks the shared row', () => {
    const r = createDatasetResolver(index);
    r.flange('testcat', 6, 150, 'WN', { item: { massKg: 14 } });
    r.flange('testcat', 6, 150, 'WN');
    expect(r.used()['flange.testcat|6|150|WN']!.values['massKg']).toBe(10);
    expect(Object.keys(r.used())).toEqual(['flange.testcat|6|150|WN']);
  });

  it('is deterministic: two resolvers over the same inputs give equal results', () => {
    const layers: OverrideLayer[] = [{ layer: 'project', overrides: [ov('pipe.b36', '6|40', { wallMm: 12 })] }];
    const a = createDatasetResolver(index, layers);
    const b = createDatasetResolver(index, layers);
    expect(a.rows('pipe.b36')).toEqual(b.rows('pipe.b36'));
    expect(a.pipe(6, 40)).toEqual(b.pipe(6, 40));
    expect(a.diagnostics).toEqual(b.diagnostics);
  });
});

describe('describeProvenance (KERNEL §11 basis text)', () => {
  it.each([
    [{ layer: 'builtin', datasetVersion: '1.0.0', rowId: '6|40', source: 'pipe.b36' }, 'pipe.b36 v1.0.0 row 6|40'],
    [
      { layer: 'project', datasetVersion: '2.1.0', rowId: '6|150|WN', source: 'flange.testcat' },
      'flange.testcat v2.1.0 row 6|150|WN (project override)',
    ],
    [{ layer: 'library', rowId: '6|150|WN', source: 'flange.mycat' }, 'flange.mycat row 6|150|WN (library override)'],
  ])('%j → %s', (p, text) => {
    expect(describeProvenance(p)).toBe(text);
  });
});

describe('geometry integration (KERNEL §1.1)', () => {
  it('feeds pipe rows to primitiveGeometry with provenance', () => {
    const r = createDatasetResolver(index);
    const g = primitiveGeometry(
      { id: 'p1', kind: 'pipe', params: { nps: 6, schedule: '40', L: 2000 }, qty: 1 },
      { densityKgM3: 7850, ...r.geometryResolvers() },
    );
    // Synthetic row OD 100 mm, wall 10 mm (fixtures.ts):
    // kg/m = π·ρ·(OD − t)·t·10⁻⁶ = π × 7850 × 90 × 10 × 10⁻⁶ = π × 7.065 = 22.195352...
    // mass = 2.000 m × 22.195352 = 44.390704 kg
    expect(g.diagnostics).toEqual([]);
    expect(g.kgPerM).toBeCloseTo(22.195352, 5);
    expect(g.finishedKg).toBeCloseTo(44.390704, 5);
    expect(g.provenance).toEqual([
      { layer: 'builtin', datasetVersion: '1.0.0', rowId: '6|40', source: 'pipe.b36' },
    ]);
  });

  it('feeds section rows, and a miss becomes geometry.dataset-missing', () => {
    const r = createDatasetResolver(index);
    const { resolveSection } = r.geometryResolvers();
    const ok = primitiveGeometry(
      { id: 's1', kind: 'section', params: { designation: 'bb 200', L: 3000 }, qty: 2 },
      { resolveSection },
    );
    // 20 kg/m × 3.000 m × 2 = 120 kg
    expect(ok.finishedKg).toBeCloseTo(120, 9);
    const miss = primitiveGeometry(
      { id: 's2', kind: 'section', params: { designation: 'ZZ 9', L: 1000 }, qty: 1 },
      { resolveSection },
    );
    expect(miss.diagnostics.map((d) => d.code)).toContain('geometry.dataset-missing');
  });
});
