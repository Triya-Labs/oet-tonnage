// materialCatalogFromDataset: the `materials` dataset (oet-datasets 1.0.0 layout) → MaterialCatalog families and
// built-in specs (KERNEL §14.1, ADR-0025). Synthetic rows with round numbers, NOT catalogue data.
import { describe, expect, it } from 'vitest';
import { buildDatasetIndex, createMaterialLibrary, materialCatalogFromDataset } from '../../src/index';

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
