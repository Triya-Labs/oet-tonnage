// Every dataset vendored into datasets/ by `pnpm sync:datasets` must load cleanly through the kernel
// (docs/DATASETS.md §4): valid shape, registered key layout, unique keys, kg/mm units, provenance present.
// Before the first M2 sync the directory holds only README.md, and this checks that nothing else is there.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createDatasetResolver,
  createMaterialLibrary,
  materialCatalogFromDataset,
  specById,
} from '../../src/index';

const DIR = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();

describe('vendored datasets', () => {
  it('contains only JSON datasets, packs, parts, VERSION and README.md', () => {
    for (const f of readdirSync(DIR))
      expect(['README.md', 'VERSION', 'packs', 'parts'].includes(f) || f.endsWith('.json')).toBe(true);
  });

  it('every file loads without errors or warnings, under its file name', () => {
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { name?: unknown });
    const { index, diagnostics } = buildDatasetIndex(parsed);
    expect(diagnostics).toEqual([]);
    expect([...index.datasets.keys()].sort()).toEqual(files.map((f) => f.replace(/\.json$/, '')).sort());
  });

  it('every row of every file resolves through the resolver', () => {
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown);
    const { index } = buildDatasetIndex(parsed);
    const r = createDatasetResolver(index);
    for (const [name, ds] of index.datasets) {
      for (const key of ds.rows.keys()) expect(r.row(name, key).ok, `${name} ${key}`).toBe(true);
    }
  });

  it('serves rules.supports by its label key (KERNEL §4: anchor chairs ≤ 2000 mm OD → 8)', () => {
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown);
    const r = createDatasetResolver(buildDatasetIndex(parsed).index);
    const row = r.row('rules.supports', 'skirt anchor chairs 2');
    expect(row.ok).toBe(true);
    if (row.ok) expect(row.value.values).toMatchObject({ odMaxMm: 2000, value: 8, unit: 'count' });
  });

  it('serves heads.blank by head type (KERNEL §2: 2:1 ellipsoidal blank 1.24·D + 2·sf, thinning 0.10)', () => {
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown);
    const r = createDatasetResolver(buildDatasetIndex(parsed).index);
    const row = r.row('heads.blank', 'head-ellip');
    expect(row.ok).toBe(true);
    if (row.ok) expect(row.value.values).toMatchObject({ ellipFactor: 1.24, thinningPct: 0.1, extraMm: 0 });
  });

  it('the materials dataset maps to a material library without diagnostics; the drum case form-defaults resolve', () => {
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown);
    const { catalog, diagnostics } = materialCatalogFromDataset(buildDatasetIndex(parsed).index);
    expect(diagnostics).toEqual([]);
    const lib = createMaterialLibrary(catalog);
    expect(lib.diagnostics).toEqual([]);
    const ids = ['sa-516-70', 'sa-105', 'sa-106-b', 'sa-179', 'sa-234-wpb', 'sa-193-b7', 'is-2062', 'sa-216-wcb'];
    for (const id of ids) expect(specById(lib, id), id).toBeDefined();
  });

  it('serves stress.sec2d-small by spec and temperature label (row as printed in the file: SA-240 S31803 at RT → 177 MPa)', () => {
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown);
    const r = createDatasetResolver(buildDatasetIndex(parsed).index);
    const row = r.row('stress.sec2d-small', ['sa-240 s31803', 'rt']);
    expect(row.ok).toBe(true);
    if (row.ok) expect(row.value.values).toMatchObject({ stressMPa: 177, form: 'plate' });
  });

  it('serves tubecount.ch330 by shell as printed, tube, pitch, layout and passes (8.07 in, 5/8 on 13/16 triangle, 1 pass → 50)', () => {
    // oet-datasets scripts/tubecount.ch330: page 1, first row, read alike by all four OCR readings.
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown);
    const r = createDatasetResolver(buildDatasetIndex(parsed).index);
    const row = r.row('tubecount.ch330', ['8.07', '5/8', '13/16', 'triangular', 1]);
    expect(row.ok).toBe(true);
    if (row.ok) expect(row.value.values).toMatchObject({ count: 50, odMm: 15.875, pitchMm: 20.6375, otlMm: 173.253 });
    const big = r.row('tubecount.ch330', ['42', '1', '1-1/4', 'triangular', 8]);
    expect(big.ok && big.value.values).toMatchObject({ count: 816 });
    // Page 2 OTLs are illegible in the scan: null in the file, so no otlMm is served.
    if (big.ok) expect(big.value.values.otlMm).toBeUndefined();
  });

  it('section(designation) finds the first row of each section catalogue by name alone, at its kgPerM', () => {
    const parsed = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown);
    const r = createDatasetResolver(buildDatasetIndex(parsed).index);
    const sections = files.filter((f) => f.startsWith('section.'));
    for (const f of sections) {
      const d = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { columns: string[]; rows: unknown[][] };
      const row = d.rows[0]!;
      const designation = String(row[d.columns.indexOf('designation')]);
      const got = r.section(designation);
      expect(got.ok, `${f} ${designation}`).toBe(true);
      if (got.ok) expect(got.value.kgPerM).toBe(row[d.columns.indexOf('kgPerM')]);
    }
  });
});

