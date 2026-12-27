// materialCatalogFromDataset: the `materials` dataset (oet-datasets 1.0.0 layout) → MaterialCatalog families and
// built-in specs (KERNEL §14.1, ADR-0026). Synthetic rows with round numbers, NOT catalogue data.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createEvaluationContext,
  createMaterialLibrary,
  materialCatalogFromDataset,
  type DatasetOverride,
} from '../../src/index';
import { project, uid } from '../fixtures/evaluate';

const COLUMNS = [
  'id',
  'kind',
  'name',
  'familyId',
  'form',
  'density',
  'aliases',
  'srcValue',
  'verifiedBy',
  'verifiedOn',
];
const V = ['synthetic', 'script:test', '2026-12-01'];

function file(rows: unknown[][]) {
  return {
    name: 'materials',
    version: '1.2.3',
    kind: 'transcribed',
    source: 'synthetic materials fixture',
    units: { density: 'kg/m3' },
    columns: COLUMNS,
    rows: rows.map((r) => [...r, ...V]),
  };
}

function index(rows: unknown[][]) {
  return buildDatasetIndex([file(rows)]).index;
}

describe('materialCatalogFromDataset', () => {
  it('maps family and spec rows, keeps file order, splits "; " aliases, carries version and source', () => {
    // Rows deliberately out of key order: z-fam before a-fam; the catalogue keeps file (display) order.
    const idx = index([
      ['z-fam', 'family', 'Zed family', null, null, 1000, 'ZF; Zed'],
      ['a-fam', 'family', 'Alloy family', null, null, null, null],
      ['z-plate', 'spec', 'Zed plate', 'z-fam', 'plate', null, 'ZP'],
      ['a-pipe', 'spec', 'Alloy pipe', 'a-fam', 'pipe', 2000, null],
    ]);
    const { catalog, diagnostics } = materialCatalogFromDataset(idx);
    expect(diagnostics).toEqual([]);
    expect(catalog.families).toEqual([
      { id: 'z-fam', name: 'Zed family', density: 1000, aliases: ['ZF', 'Zed'] },
      { id: 'a-fam', name: 'Alloy family', aliases: [] },
    ]);
    expect(catalog.builtin).toEqual([
      {
        id: 'z-plate',
        name: 'Zed plate',
        familyId: 'z-fam',
        form: 'plate',
        aliases: ['ZP'],
        scope: 'builtin',
      },
      {
        id: 'a-pipe',
        name: 'Alloy pipe',
        familyId: 'a-fam',
        form: 'pipe',
        density: 2000,
        aliases: [],
        scope: 'builtin',
      },
    ]);
    expect(catalog.datasetVersion).toBe('1.2.3');
    expect(catalog.source).toBe('materials');
  });

  it('builds a library whose spec density falls back to the family (1000 kg/m³) or uses its own (2000)', () => {
    const idx = index([
      ['z-fam', 'family', 'Zed family', null, null, 1000, null],
      ['a-fam', 'family', 'Alloy family', null, null, null, null],
      ['z-plate', 'spec', 'Zed plate', 'z-fam', 'plate', null, null],
      ['a-pipe', 'spec', 'Alloy pipe', 'a-fam', 'pipe', 2000, null],
    ]);
    const lib = createMaterialLibrary(materialCatalogFromDataset(idx).catalog);
    expect(lib.diagnostics).toEqual([]);
  });

  it('is an empty catalogue without diagnostics when the index has no materials dataset', () => {
    const { catalog, diagnostics } = materialCatalogFromDataset(buildDatasetIndex([]).index);
    expect(catalog).toEqual({ families: [], builtin: [] });
    expect(diagnostics).toEqual([]);
  });

  it('leaves out rows it cannot map, with a warning naming the row', () => {
    const idx = index([
      ['cs', 'family', 'Carbon steel', null, null, 7850, null],
      ['odd', 'gadget', 'Unknown kind', null, null, null, null],
      ['no-form', 'spec', 'No form', 'cs', null, null, null],
      ['bad-form', 'spec', 'Bad form', 'cs', 'wire', null, null],
      ['no-family', 'spec', 'No family', null, 'plate', null, null],
      ['neg', 'family', 'Negative', null, null, -1, null],
      ['ok', 'spec', 'Fine', 'cs', 'plate', null, null],
    ]);
    const { catalog, diagnostics } = materialCatalogFromDataset(idx);
    expect(catalog.families.map((f) => f.id)).toEqual(['cs']);
    expect(catalog.builtin?.map((s) => s.id)).toEqual(['ok']);
    expect(diagnostics.map((d) => [d.code, d.severity, d.path])).toEqual([
      ['material.dataset-row-invalid', 'warning', 'materials|odd'],
      ['material.dataset-row-invalid', 'warning', 'materials|no-form'],
      ['material.dataset-row-invalid', 'warning', 'materials|bad-form'],
      ['material.dataset-row-invalid', 'warning', 'materials|no-family'],
      ['material.dataset-row-invalid', 'warning', 'materials|neg'],
    ]);
  });
});

describe('densities changed in the data book (ADR-0123)', () => {
  const idx = index([
    ['z-fam', 'family', 'Zed family', null, null, 1000, 'ZF'],
    ['z-plate', 'spec', 'Zed plate', 'z-fam', 'plate', null, 'ZP'],
    ['z-heavy', 'spec', 'Heavy zed', 'z-fam', 'plate', 1100, null],
  ]);
  const o = (key: string, values: DatasetOverride['values']): DatasetOverride => ({
    id: uid('c1'),
    dataset: 'materials',
    key,
    values,
  });
  const library = (own: DatasetOverride[], all: DatasetOverride[] = []) =>
    createEvaluationContext(
      project([], { scoped: { parts: [], specs: [], packs: [], datasetOverrides: own } }),
      { datasets: idx, datasetOverrides: { library: all } },
    ).materials;

  it('a changed family density reaches its specs, and says which layer it is from', () => {
    const lib = library([], [o('z-fam', { density: 1050 })]);
    const f = lib.families[0]!;
    expect(f).toMatchObject({ name: 'Zed family', density: 1050, provenance: { layer: 'library' } });
    // The project's own value wins over the one for all projects.
    expect(
      library([o('z-fam', { density: 1060 })], [o('z-fam', { density: 1050 })]).families[0]!.density,
    ).toBe(1060);
  });

  it('a changed built-in spec becomes a spec of that layer; other specs stay built in', () => {
    const lib = library([o('z-heavy', { density: 1200, aliases: 'HZ; H' })]);
    expect(lib.specs.map((s) => [s.spec.id, s.layer, s.spec.density])).toEqual([
      ['z-plate', 'builtin', undefined],
      ['z-heavy', 'project', 1200],
    ]);
    expect(lib.specs[1]!.spec.aliases).toEqual(['HZ', 'H']);
  });

  it('a row with a new id adds a grade or a family; one that says too little is skipped', () => {
    const lib = library([
      o('own-fam', { kind: 'family', name: 'Alloy 59', density: 8600, aliases: 'N06059' }),
      o('own-plate', { kind: 'spec', name: 'SB-575 N06059', familyId: 'own-fam', form: 'plate' }),
      o('no-form', { kind: 'spec', name: 'No form', familyId: 'z-fam' }),
      o('no-kind', { density: 5000 }),
    ]);
    expect(lib.families.map((f) => [f.id, f.density])).toEqual([
      ['z-fam', 1000],
      ['own-fam', 8600],
    ]);
    expect(lib.specs.filter((s) => s.layer === 'project').map((s) => s.spec)).toEqual([
      {
        id: 'own-plate',
        name: 'SB-575 N06059',
        familyId: 'own-fam',
        form: 'plate',
        aliases: [],
        scope: 'project',
      },
    ]);
  });

  it('a density that is not a positive number is ignored', () => {
    expect(library([o('z-fam', { density: 0 })]).families[0]!.density).toBe(1000);
  });
});
