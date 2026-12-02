// tonnage-cli (docs/ROADMAP.md M1.12, docs/TESTING.md §2): `eval` a case.json or a package, `ref` a directory of
// reference cases against their expected.json. Every expected weight is worked by hand below.
//
// The fixture equipment V-1 (preliminary, so allowance 0.10 on every category but liquids, KERNEL §9):
//   custom body lump: fabrication 5000, empty 5200, operating 9000, shopHydro 11000, siteHydro 10500 kg
//     → one `loose` line per bucket, landing only in that bucket (KERNEL §16.2)
//   attachment cli-plate: plate-rect 1000 × 1000 × 10, SA-516 Gr.70 (carbon steel 7850)
//     V = 1 × 1 × 0.01 = 0.01 m³ → 0.01 × 7850 = 78.5 kg, category welded-external (all five buckets)
//   attachment cli-spool: pipe NPS 6 SCH 40 × 1000 L from the `pipe.b36` fixture (OD 100, wall 10), SA-106 Gr.B
//     A = π/4 × (100² − 80²) = 900π mm², V = 900π × 1000 mm³ = 9e-4π m³ → 9e-4π × 7850 = 7.065π kg ≈ 22.1953
//     category piping (all five buckets)
//   bucket total = (lump + 78.5 + 7.065π) × 1.10
//     fabrication (5000 + 78.5 + 7.065π) × 1.1 ≈ 5610.7649
//     empty       (5200 + 78.5 + 7.065π) × 1.1 ≈ 5830.7649
//     operating   (9000 + 78.5 + 7.065π) × 1.1 ≈ 10010.7649
//     shopHydro  (11000 + 78.5 + 7.065π) × 1.1 ≈ 12210.7649
//     siteHydro  (10500 + 78.5 + 7.065π) × 1.1 ≈ 11660.7649
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findCases, run } from '../bin/cli';
import { loadDatasetsDir, loadMaterialsFile, DEFAULT_DATASETS_DIR } from '../bin/env';
import {
  CORE_VERSION,
  evaluateProject,
  exportPackage,
  readPackage,
  type Bucket,
  type Part,
  type ProjectDoc,
} from '../src/index';
import { PIPE } from './datasets/fixtures';
import { equipment, project, uid } from './fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from './fixtures/materials';

const PI = Math.PI;
const PARTS_KG = 78.5 + 7.065 * PI;
const LUMP: Record<Bucket, number> = {
  fabrication: 5000,
  empty: 5200,
  operating: 9000,
  shopHydro: 11000,
  siteHydro: 10500,
};
const TOTAL = (b: Bucket): number => (LUMP[b] + PARTS_KG) * 1.1;
const BUCKET_LIST: Bucket[] = ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro'];

const PLATE: Part = {
  id: 'cli-plate',
  name: 'CLI plate',
  version: '1.0.0',
  scope: 'project',
  inputs: [],
  primitives: [{ id: 'p', kind: 'plate-rect', params: { w: 1000, h: 1000, t: 10 }, qty: 1 }],
  category: 'welded-external',
  tags: [],
};
const SPOOL: Part = {
  id: 'cli-spool',
  name: 'CLI spool',
  version: '1.0.0',
  scope: 'project',
  inputs: [],
  primitives: [{ id: 'pipe', kind: 'pipe', params: { nps: '6', schedule: '40', L: 1000 }, qty: 1 }],
  category: 'piping',
  tags: [],
};

const EQ = uid('e1');

function caseProject(patch: Partial<ProjectDoc> = {}, eqPatch = {}): ProjectDoc {
  const p = project(
    [
      equipment({
        id: EQ,
        tag: 'V-1',
        body: { kind: 'custom', lump: { ...LUMP } },
        attachments: [
          { id: uid('a1'), part: { partId: 'cli-plate', partVersion: '1.0.0', qty: 1 } },
          { id: uid('a2'), part: { partId: 'cli-spool', partVersion: '1.0.0', qty: 1 } },
        ],
        ...eqPatch,
      }),
    ],
    patch,
  );
  p.scoped.parts = [PLATE, SPOOL];
  return p;
}

function expected(patch: Record<string, unknown> = {}) {
  return {
    fabricationKg: TOTAL('fabrication'),
    emptyKg: TOTAL('empty'),
    operatingKg: TOTAL('operating'),
    shopHydroKg: TOTAL('shopHydro'),
    siteHydroKg: TOTAL('siteHydro'),
    tolerancePct: 0.5,
    ...patch,
  };
}

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
}

const writeJson = (path: string, v: unknown): void => writeFileSync(path, `${JSON.stringify(v, null, 2)}\n`);

let dir: string;
let datasets: string;
let materials: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tonnage-cli-'));
  datasets = join(dir, 'datasets');
  mkdirSync(datasets);
  writeJson(join(datasets, 'pipe.b36.json'), PIPE);
  writeFileSync(join(datasets, 'README.md'), 'not a dataset');
  materials = join(dir, 'materials.json');
  writeJson(materials, { families: FAMILIES, specs: BUILTIN_SPECS });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function close(actual: number, expectedKg: number): void {
  expect(Math.abs(actual - expectedKg)).toBeLessThan(1e-9 * expectedKg);
}

describe('tonnage-cli basics', () => {
  it('prints the kernel version', () => {
    const c = capture();
    expect(run(['--version'], c.io)).toBe(0);
    expect(c.out).toEqual([CORE_VERSION]);
  });

  it('exits 2 with usage when no command is given, and for unknown commands and options', () => {
    const c = capture();
    expect(run([], c.io)).toBe(2);
    expect(c.err.join('\n')).toContain('Usage: tonnage-cli');
    expect(run(['frobnicate'], capture().io)).toBe(2);
    expect(run(['eval', 'x.json', '--bogus'], capture().io)).toBe(2);
    expect(run(['eval', 'x.json', '--datasets'], capture().io)).toBe(2);
  });

  it('the default datasets directory is the vendored datasets/ at the repository root', () => {
    expect(existsSync(join(DEFAULT_DATASETS_DIR, 'README.md'))).toBe(true);
    expect(readFileSync(join(DEFAULT_DATASETS_DIR, 'README.md'), 'utf8')).toContain('oet-datasets');
  });
});

describe('environment loading (bin/env.ts)', () => {
  it('indexes every *.json in the datasets directory and ignores other files', () => {
    const r = loadDatasetsDir(datasets);
    expect(r.diagnostics).toEqual([]);
    expect([...r.index.datasets.keys()]).toEqual(['pipe.b36']);
  });

  it('a missing datasets directory is an empty index; an unparsable file is a diagnostic, not a throw', () => {
    expect(loadDatasetsDir(join(dir, 'nope')).index.datasets.size).toBe(0);
    writeFileSync(join(datasets, 'broken.json'), '{ not json');
    const r = loadDatasetsDir(datasets);
    expect(r.index.datasets.has('pipe.b36')).toBe(true);
    expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([['cli.dataset-unreadable', 'error']]);
  });

  it('loads datasets/parts/*.json as built-in parts; a part the kernel refuses is cli.part-invalid', () => {
    expect(loadDatasetsDir(datasets).parts).toEqual([]);
    mkdirSync(join(datasets, 'parts'));
    const part: Part = {
      id: 'builtin.plate',
      name: 'Plate',
      version: '1.0.0',
      scope: 'builtin',
      inputs: [{ name: 'n', unit: 'count', default: 2 }],
      primitives: [{ id: 'p', kind: 'plate-rect', params: { w: 100, h: 100, t: 10 }, qty: 'n' }],
      category: 'welded-external',
      tags: [],
    };
    writeJson(join(datasets, 'parts', 'plate.json'), part);
    writeJson(join(datasets, 'parts', 'typo.json'), {
      ...part,
      id: 'builtin.typo',
      primitives: [{ ...part.primitives[0], qty: 'm' }],
    });
    const r = loadDatasetsDir(datasets);
    expect(r.parts.map((p) => p.id)).toEqual(['builtin.plate']);
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([['cli.part-invalid', 'parts/typo.json']]);
    expect(r.diagnostics[0]!.message).toContain('expr.unknown-identifier');
  });

  it('the vendored datasets/ loads its built-in parts with no diagnostics', () => {
    const r = loadDatasetsDir(DEFAULT_DATASETS_DIR);
    expect(r.diagnostics).toEqual([]);
    expect(r.parts.length).toBe(19);
  });

  it('reads a materials catalogue { families, specs } and refuses a malformed one', () => {
    const ok = loadMaterialsFile(materials);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.catalog.families.map((f) => f.id)).toEqual(FAMILIES.map((f) => f.id));
      expect(ok.catalog.builtin?.length).toBe(BUILTIN_SPECS.length);
    }
    writeJson(join(dir, 'bad.json'), { families: [{ id: 'cs' }], specs: [] });
    const bad = loadMaterialsFile(join(dir, 'bad.json'));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toContain('families.0.name');
  });
});

describe('tonnage-cli eval', () => {
  it('evaluates a case.json and prints the ProjectResult JSON with the hand-derived totals', () => {
    const file = join(dir, 'case.json');
    writeJson(file, caseProject());
    const c = capture();
    expect(run(['eval', file, '--datasets', datasets, '--materials', materials], c.io)).toBe(0);
    const out = JSON.parse(c.out.join('\n'));
    for (const b of BUCKET_LIST) close(out.totals[b].total, TOTAL(b));
    // modelled = lump + parts; allowance = 0.1 × modelled
    close(out.totals.fabrication.modelled, 5000 + PARTS_KG);
    expect(out.equipment).toHaveLength(1);
    expect(out.equipment[0].result.lines.map((l: { id: string }) => l.id)).toContain(`${uid('a2')}:part`);
    expect(out.datasetVersions).toEqual({ 'pipe.b36': '1.0.0' });
    expect(out.diagnostics).toEqual([]);
  });

  it('--summary prints the five weights per equipment and the totals only', () => {
    const file = join(dir, 'case.json');
    writeJson(file, caseProject());
    const c = capture();
    expect(run(['eval', file, '--summary', '--datasets', datasets, '--materials', materials], c.io)).toBe(0);
    const out = JSON.parse(c.out.join('\n'));
    expect(Object.keys(out).sort()).toEqual([
      'datasetVersions',
      'diagnostics',
      'equipment',
      'projectId',
      'totals',
    ]);
    expect(out.equipment).toHaveLength(1);
    expect(out.equipment[0].tag).toBe('V-1');
    expect(out.equipment[0].lines).toBeUndefined();
    close(out.equipment[0].weights.operating.total, TOTAL('operating'));
  });

  it('is deterministic: two runs print identical text', () => {
    const file = join(dir, 'case.json');
    writeJson(file, caseProject());
    const a = capture();
    const b = capture();
    run(['eval', file, '--datasets', datasets, '--materials', materials], a.io);
    run(['eval', file, '--datasets', datasets, '--materials', materials], b.io);
    expect(a.out.join('\n')).toBe(b.out.join('\n'));
  });

  it('exits 1 and still prints the result when the evaluation has error diagnostics (no material catalogue)', () => {
    const file = join(dir, 'case.json');
    writeJson(file, caseProject());
    const c = capture();
    expect(run(['eval', file, '--datasets', datasets], c.io)).toBe(1);
    const out = JSON.parse(c.out.join('\n'));
    expect(
      out.equipment[0].result.diagnostics.some((d: { severity: string }) => d.severity === 'error'),
    ).toBe(true);
    expect(c.err.join('\n')).toMatch(/error diagnostic/);
  });

  it('exits 2 on a missing file, a file that is not JSON, and a document that fails migrate()', () => {
    expect(run(['eval'], capture().io)).toBe(2);
    expect(run(['eval', join(dir, 'missing.json')], capture().io)).toBe(2);
    writeFileSync(join(dir, 'text.json'), 'hello');
    expect(run(['eval', join(dir, 'text.json')], capture().io)).toBe(2);
    writeJson(join(dir, 'newer.json'), { ...caseProject(), schemaVersion: 99 });
    const c = capture();
    expect(run(['eval', join(dir, 'newer.json')], c.io)).toBe(2);
    expect(c.err.join('\n')).toContain('newer.json');
    expect(run(['eval', materials, '--materials', join(dir, 'nope.json')], capture().io)).toBe(2);
  });

  it('evaluates a .tonnage.zip package to the same totals as its project', () => {
    const exported = exportPackage(
      caseProject(),
      { materials: { families: FAMILIES, builtin: BUILTIN_SPECS } },
      {
        kind: 'project',
        exportedAt: '2026-12-01T00:00:00Z',
        appVersion: '0.0.1',
        sender: { name: 'A. Engineer' },
      },
    );
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const file = join(dir, 'drum.tonnage.zip');
    writeFileSync(file, exported.bytes);
    const c = capture();
    expect(run(['eval', file, '--datasets', datasets, '--materials', materials], c.io)).toBe(0);
    const out = JSON.parse(c.out.join('\n'));
    for (const b of BUCKET_LIST) close(out.totals[b].total, TOTAL(b));
  });

  it('exits 2 on a .zip that is not a Tonnage package', () => {
    const file = join(dir, 'junk.zip');
    writeFileSync(file, 'PK not really');
    const c = capture();
    expect(run(['eval', file], c.io)).toBe(2);
    expect(c.err.join('\n')).toContain('package.not-a-zip');
  });
});

describe('tonnage-cli ref', () => {
  let cases: string;
  beforeEach(() => {
    cases = join(dir, 'cases');
    mkdirSync(cases);
    writeJson(join(cases, 'materials.json'), { families: FAMILIES, specs: BUILTIN_SPECS });
  });

  function addCase(slug: string, doc: unknown, exp: unknown, readme = true): string {
    const d = join(cases, slug);
    mkdirSync(d, { recursive: true });
    writeJson(join(d, 'case.json'), doc);
    writeJson(join(d, 'expected.json'), exp);
    if (readme) writeFileSync(join(d, 'README.md'), '# hand calculation');
    return d;
  }

  const ref = (c = capture()) => ({ code: run(['ref', cases, '--datasets', datasets], c.io), ...c });

  it('passes on a directory with no cases', () => {
    const c = capture();
    expect(run(['ref', join(dir, 'datasets')], c.io)).toBe(0);
    expect(c.out[0]).toContain('0 reference cases');
  });

  it('rejects a missing directory', () => {
    expect(run(['ref'], capture().io)).toBe(2);
    expect(run(['ref', join(dir, 'nope')], capture().io)).toBe(2);
  });

  it('passes a case whose five weights match expected.json, using the shared materials.json', () => {
    addCase('drum', caseProject(), expected());
    const r = ref();
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toMatch(/PASS drum/);
    expect(r.out.at(-1)).toBe('tonnage-cli ref: 1 of 1 case(s) passed');
  });

  it('applies the tolerance in % of the expected value: 5586.35 vs 5610.76 (−0.43 %) passes, 5580 (−0.55 %) fails', () => {
    // (5610.7649 − 5586.35) / 5586.35 = +0.437 % ≤ 0.5 %
    addCase('inside', caseProject(), expected({ fabricationKg: 5586.35 }));
    // (5610.7649 − 5580) / 5580 = +0.551 % > 0.5 %
    addCase('outside', caseProject(), expected({ fabricationKg: 5580 }));
    const r = ref();
    expect(r.code).toBe(1);
    expect(r.out.join('\n')).toMatch(/PASS inside/);
    expect(r.err.join('\n')).toMatch(
      /FAIL outside: fabrication 5610\.76 kg, expected 5580\.00 kg ±0\.5 % \(\+0\.55 %\)/,
    );
    expect(r.out.at(-1)).toBe('tonnage-cli ref: 1 of 2 case(s) passed');
  });

  it('finds the shared materials.json from a nested community case and when given one case directory', () => {
    const d = addCase('community/drum', caseProject(), expected());
    const r = ref();
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toMatch(/PASS community\/drum/);
    const one = capture();
    expect(run(['ref', join(cases, 'community'), '--datasets', datasets], one.io)).toBe(1); // above the catalogue
    expect(run(['ref', d, '--datasets', datasets], capture().io)).toBe(1); // parent is community/, no catalogue
    const top = addCase('top', caseProject(), expected());
    const single = capture();
    expect(run(['ref', top, '--datasets', datasets], single.io)).toBe(0);
    expect(single.out.join('\n')).toMatch(/PASS \.:/);
  });

  it('a case-local materials.json replaces the shared one', () => {
    const d = addCase('local', caseProject(), expected());
    // A case-local catalogue without SA-106 Gr.B (the project's pipe form-default) leaves the spool without a
    // material: an error diagnostic, so the case fails although the shared catalogue would have passed it.
    writeJson(join(d, 'materials.json'), {
      families: FAMILIES,
      specs: BUILTIN_SPECS.filter((s) => s.id !== 'sa-106-b'),
    });
    const r = ref();
    expect(r.code).toBe(1);
    expect(r.err.join('\n')).toMatch(/FAIL local: error /);
  });

  it('fails on any error diagnostic, and on warnings not listed in allowWarnings', () => {
    // An unknown sub-category is a project warning (evaluate.subcategory-unknown); weights are unaffected.
    addCase('warned', caseProject({}, { subCategoryId: uid('99') }), expected());
    addCase(
      'allowed',
      caseProject({}, { subCategoryId: uid('99') }),
      expected({ allowWarnings: ['evaluate.subcategory-unknown'] }),
    );
    const r = ref();
    expect(r.code).toBe(1);
    expect(r.err.join('\n')).toMatch(/FAIL warned: warning evaluate\.subcategory-unknown/);
    expect(r.out.join('\n')).toMatch(/PASS allowed/);
  });

  it('fails a case without README.md, with more than one equipment, or with an invalid document', () => {
    addCase('no-readme', caseProject(), expected(), false);
    const two = caseProject();
    two.equipment.push({ ...two.equipment[0]!, id: uid('e2'), tag: 'V-2' });
    addCase('two', two, expected());
    addCase('invalid', { schemaVersion: 1, id: 'x' }, expected());
    const r = ref();
    expect(r.code).toBe(1);
    const err = r.err.join('\n');
    expect(err).toMatch(/FAIL no-readme: README\.md missing/);
    expect(err).toMatch(/FAIL two: case\.json must hold exactly one equipment, found 2/);
    expect(err).toMatch(/FAIL invalid: case\.json/);
  });

  it('fails an expected.json it cannot check fully: missing weights, unknown keys, a CG not per bucket or absent', () => {
    const { siteHydroKg: _omit, ...partial } = expected();
    addCase('partial', caseProject(), partial);
    addCase('cg', caseProject(), expected({ cgMm: 1000 }));
    // A custom body has no geometry, so no CG (KERNEL §16.14).
    addCase('cg-none', caseProject(), expected({ cgMm: { fabrication: 1000 } }));
    addCase('typo', caseProject(), expected({ operatinKg: 1 }));
    const r = ref();
    expect(r.code).toBe(1);
    const err = r.err.join('\n');
    expect(err).toMatch(/FAIL partial: expected\.json siteHydroKg/);
    expect(err).toMatch(/FAIL cg: expected\.json cgMm/);
    expect(err).toMatch(/FAIL cg-none: expected\.json gives a fabrication CG, but the kernel has none/);
    expect(err).toMatch(/FAIL typo: expected\.json/);
  });

  describe('bundleKg (exchangers, KERNEL §6.6, ADR-0063)', () => {
    // The temporary datasets have no OTL preset, so the datasheet count is used (warning dataset.not-loaded).
    // BEM, one open shell ID 300 × 6 × 1000 and 10 datasheet tubes 19.05 × 2.11 × 1000, nothing else in the
    // bundle: tubes = 10 × π × 7850 × (19.05 − 2.11) × 2.11 × 10⁻⁶ × 1.0 = 2.8058569π kg; preliminary
    // allowance 10 % → bundleKg = 3.08644259π = 9.6964 kg.
    const BUNDLE_KG = 3.08644259 * PI;
    const exchangerCase = (): ProjectDoc =>
      caseProject(
        {},
        {
          type: 'exchanger',
          attachments: [],
          body: {
            kind: 'exchanger',
            orientation: 'horizontal',
            elements: [
              {
                id: uid('s1'),
                type: 'shell',
                diameterBasis: 'ID',
                diameter: 300,
                thickness: 6,
                length: 1000,
              },
            ],
            tema: { front: 'B', shell: 'E', rear: 'M' },
            tubes: {
              od: 19.05,
              wall: 2.11,
              wallBasis: 'mm',
              length: 1000,
              count: 10,
              pitch: 25.4,
              layoutDeg: 30,
              passes: 1,
              uTube: false,
            },
            tubesheets: [],
            baffles: { type: 'single', count: 0, thickness: 6 },
          },
        },
      );
    // The five bucket totals are the harness's business here, not the formula's: taken from the kernel.
    function exchangerExpected(patch: Record<string, unknown> = {}) {
      const doc = exchangerCase();
      const w = evaluateProject(doc, {
        materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0' },
        datasets: loadDatasetsDir(datasets).index,
      }).equipment[0]!.result.weights;
      return {
        fabricationKg: w.fabrication.total,
        emptyKg: w.empty.total,
        operatingKg: w.operating.total,
        shopHydroKg: w.shopHydro.total,
        siteHydroKg: w.siteHydro.total,
        tolerancePct: 0.5,
        allowWarnings: ['dataset.not-loaded'],
        ...patch,
      };
    }

    it('passes when the bundle weight is within tolerance and prints it', () => {
      addCase('bem', exchangerCase(), exchangerExpected({ bundleKg: BUNDLE_KG }));
      const r = ref();
      expect(r.err).toEqual([]);
      expect(r.code).toBe(0);
      expect(r.out.join('\n')).toMatch(/PASS .*bundle 9\.70 kg \([+−]0\.00 %\)/);
    });

    it('fails a bundle weight out of tolerance, and a bundleKg on equipment without a bundle', () => {
      addCase('heavy', exchangerCase(), exchangerExpected({ bundleKg: BUNDLE_KG * 1.01 }));
      addCase('drum', caseProject(), expected({ bundleKg: 10 }));
      const r = ref();
      expect(r.code).toBe(1);
      const err = r.err.join('\n');
      expect(err).toMatch(/FAIL heavy: bundle 9\.70 kg, expected 9\.79 kg ±0\.5 %/);
      expect(err).toMatch(/FAIL drum: expected\.json bundleKg, but the equipment has no bundle/);
    });

    // CG (KERNEL §16.14, ADR-0111): one shell 0 … 1000 mm with the tubes and both sides' water centred on it (no
    // channels, so the tube side is the bores at the middle of the shell side): every bucket at 500 mm, on the axis.
    it('passes a CG within tolerance and fails one outside it or off the axis', () => {
      const all = { fabrication: 500, empty: 500, operating: 500, shopHydro: 500, siteHydro: 500 };
      addCase('cg-ok', exchangerCase(), exchangerExpected({ cgMm: all, cgOffsetMm: { operating: [0, 0] } }));
      addCase('cg-off', exchangerCase(), exchangerExpected({ cgMm: { fabrication: 510 } }));
      addCase('cg-side', exchangerCase(), exchangerExpected({ cgOffsetMm: { shopHydro: [-100, 0] } }));
      const r = ref();
      expect(r.code).toBe(1);
      expect(r.out.join('\n')).toMatch(/PASS cg-ok: .*fabrication CG 500\.0 mm \([+−]0\.00 %\)/);
      const err = r.err.join('\n');
      expect(err).toMatch(/FAIL cg-off: fabrication CG 500\.0 mm, expected 510\.0 mm ±0\.5 %/);
      expect(err).toMatch(/FAIL cg-side: shopHydro CG offset \[0\.0, 0\.0\] mm, expected \[-100, 0\] mm/);
    });
  });

  it('--package checks a package against one case instead of its case.json', () => {
    const d = addCase('drum', caseProject(), expected());
    const pack = (doc: ProjectDoc, name: string): string => {
      const out = exportPackage(
        doc,
        {},
        { kind: 'project', exportedAt: '2026-12-01T00:00:00Z', appVersion: '0.0.1', sender: { name: 'A' } },
      );
      if (!out.ok) throw new Error(out.diagnostics.map((x) => x.message).join('; '));
      const file = join(dir, name);
      writeFileSync(file, out.bytes);
      return file;
    };
    const refPkg = (file: string, target = d) => {
      const c = capture();
      return { code: run(['ref', target, '--package', file, '--datasets', datasets], c.io), ...c };
    };

    // The same project, packaged: the case's expected weights hold (materials from the case's materials.json).
    const same = refPkg(pack(caseProject(), 'same.tonnage.zip'));
    expect(same.err).toEqual([]);
    expect(same.code).toBe(0);
    expect(same.out.join('\n')).toMatch(/PASS drum from same\.tonnage\.zip: fabrication/);
    expect(same.out.join('\n')).toMatch(/1 of 1 case\(s\) passed/);

    // A heavier lump: fabrication 5000 → 5100 kg modelled, (5100 + parts) × 1.1 is ≈ +2 % over expected → fails.
    const heavy = refPkg(
      pack(caseProject({}, { body: { kind: 'custom', lump: { ...LUMP, fabrication: 5100 } } }), 'heavy.zip'),
    );
    expect(heavy.code).toBe(1);
    expect(heavy.err.join('\n')).toMatch(/FAIL drum from heavy\.zip: fabrication .* expected/);
    expect(heavy.err.join('\n')).not.toMatch(/FAIL drum from heavy\.zip: empty/);

    // Two equipment in the package: refused like a case.json with two.
    const twoDoc = caseProject();
    twoDoc.equipment.push({ ...twoDoc.equipment[0]!, id: uid('e2'), tag: 'V-2' });
    const two = refPkg(pack(twoDoc, 'two.zip'));
    expect(two.code).toBe(1);
    expect(two.err.join('\n')).toMatch(/two\.zip must hold exactly one equipment, found 2/);

    // Misuse: a directory of cases, a missing file, --package with eval.
    expect(refPkg(join(dir, 'same.tonnage.zip'), cases).code).toBe(2);
    expect(refPkg(join(dir, 'nope.zip')).code).toBe(2);
    expect(run(['eval', join(d, 'case.json'), '--package', 'x.zip'], capture().io)).toBe(2);
  });

  it('findCases discovers top-level and community cases in sorted order, skipping fixtures', () => {
    for (const p of ['b-case', 'a-case', 'community/c-case', 'fixtures/schema/v1']) {
      mkdirSync(join(dir, 'f', p), { recursive: true });
    }
    for (const p of ['b-case', 'a-case', 'community/c-case'])
      writeFileSync(join(dir, 'f', p, 'case.json'), '{}');
    writeFileSync(join(dir, 'f', 'fixtures/schema/v1', 'project.json'), '{}');
    expect(findCases(join(dir, 'f')).map((p) => p.slice(join(dir, 'f').length + 1))).toEqual([
      'a-case',
      'b-case',
      'community/c-case',
    ]);
  });
});

describe('shipped reference cases', () => {
  const ROOT = join(DEFAULT_DATASETS_DIR, '..', 'reference-cases');
  const DRUM = join(ROOT, 'drum-horizontal-cs');

  it('drum-horizontal-cs passes ref, and evaluates to the same weights from an exported package', () => {
    const c = capture();
    expect(run(['ref', DRUM], c.io), c.err.join('\n')).toBe(0);

    // Materials come from the vendored `materials` dataset (ADR-0026); there is no shared materials.json.
    expect(existsSync(join(ROOT, 'materials.json'))).toBe(false);
    const doc = JSON.parse(readFileSync(join(DRUM, 'case.json'), 'utf8')) as ProjectDoc;
    const exported = exportPackage(
      doc,
      { datasets: loadDatasetsDir(DEFAULT_DATASETS_DIR).index },
      {
        kind: 'project',
        exportedAt: '2026-12-01T00:00:00Z',
        appVersion: '0.0.1',
        sender: { name: 'A. Engineer' },
      },
    );
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const zip = join(dir, 'drum.tonnage.zip');
    writeFileSync(zip, exported.bytes);
    const a = capture();
    const b = capture();
    const opts = ['--summary'];
    expect(run(['eval', join(DRUM, 'case.json'), ...opts], a.io)).toBe(0);
    expect(run(['eval', zip, ...opts], b.io)).toBe(0);
    expect(JSON.parse(b.out.join('\n')).totals).toEqual(JSON.parse(a.out.join('\n')).totals);
  });

  // reactor-internals (TESTING §2): three custom parts exercising revolve, expressions (profile points, qty) and
  // step/exact lookup tables. Expected weights are hand-derived in its README.md / hand_calc.py:
  // fabrication = empty = 37 293.06 × 1.10 = 41 022.36 kg; operating + liquid 81 890.85 = 122 913.21 kg;
  // shop = site hydro + water 167 551.61 = 208 573.97 kg.
  const REACTOR = join(ROOT, 'reactor-internals');
  const reactorDoc = (): ProjectDoc =>
    JSON.parse(readFileSync(join(REACTOR, 'case.json'), 'utf8')) as ProjectDoc;
  const exportReactor = (doc: ProjectDoc, library: Part[] = []) =>
    exportPackage(
      doc,
      { datasets: loadDatasetsDir(DEFAULT_DATASETS_DIR).index, parts: { library } },
      {
        kind: 'project',
        exportedAt: '2026-12-01T00:00:00Z',
        appVersion: '0.0.1',
        sender: { name: 'A. Engineer' },
      },
    );
  const evalTotals = (target: string): unknown => {
    const c = capture();
    expect(run(['eval', target, '--summary'], c.io), c.err.join('\n')).toBe(0);
    const out = JSON.parse(c.out.join('\n')) as { totals: unknown; diagnostics: unknown[] };
    expect(out.diagnostics).toEqual([]);
    return out.totals;
  };

  it('reactor-internals passes ref with its three project-scoped custom parts', () => {
    const c = capture();
    expect(run(['ref', REACTOR], c.io), c.err.join('\n')).toBe(0);
    const parts = reactorDoc().scoped.parts;
    expect(parts.map((p) => p.id)).toEqual([
      'refcase-internal-dome',
      'refcase-packing-support',
      'refcase-vortex-breaker',
    ]);
    expect(parts[0]!.primitives.map((p) => p.kind)).toContain('revolve');
    expect(parts[1]!.tables?.[0]?.mode).toBe('step');
    expect(parts[2]!.tables?.[0]?.mode).toBe('exact');
  });

  it('reactor-internals evaluates to the same weights from a package with project parts and with library parts', () => {
    const doc = reactorDoc();
    const expectedTotals = evalTotals(join(REACTOR, 'case.json'));

    // 1. Parts in the project: they travel inside project.json.
    const asProject = exportReactor(doc);
    expect(asProject.ok).toBe(true);
    if (!asProject.ok) return;
    const zipProject = join(dir, 'reactor-project.tonnage.zip');
    writeFileSync(zipProject, asProject.bytes);
    expect(evalTotals(zipProject)).toEqual(expectedTotals);

    // 2. Parts in the sender's user library (how a UI-authored part is usually kept): the package carries them
    //    under parts/ and landing makes them project parts again.
    const library = doc.scoped.parts.map((p): Part => ({ ...p, scope: 'library' }));
    const asLibrary = exportReactor({ ...doc, scoped: { ...doc.scoped, parts: [] } }, library);
    expect(asLibrary.ok).toBe(true);
    if (!asLibrary.ok) return;
    const read = readPackage(asLibrary.bytes);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.package.parts.map((p) => p.id).sort()).toEqual(library.map((p) => p.id).sort());
    expect(read.package.project.scoped.parts).toEqual([]);
    const zipLibrary = join(dir, 'reactor-library.tonnage.zip');
    writeFileSync(zipLibrary, asLibrary.bytes);
    expect(evalTotals(zipLibrary)).toEqual(expectedTotals);
  });

  // Exchanger cases (M5 item 9, TESTING §2). Every expected weight is worked in the case's README.md and repeated
  // by its hand_calc.py (plain Python from KERNEL §1, §2, §6; the tube layout re-written from §6.2 in
  // exchanger-beu/tube_layout.py):
  //   exchanger-beu (datasheet maturity, 18 %): steel 4568.571 kg → fabrication = empty = 5390.91 kg; bundle
  //     3317.803 × 1.18 = 3915.01 kg; shell side 1.479606 m³ + tube side 0.779617 m³ of water → hydro 7650.14 kg.
  //   exchanger-aes (preliminary, 10 %): steel 8291.840 kg → 9121.02 kg; bundle 5950.203 × 1.10 = 6545.22 kg;
  //     shell side 3.084075 m³ + tube side 1.740082 m³ → hydro 13 945.18 kg.
  const EXCHANGERS = ['exchanger-beu', 'exchanger-aes'];
  type Evaluated = {
    equipment: {
      result: {
        lines: {
          id: string;
          label?: string;
          category?: string;
          finishedKg: number;
          displacedM3?: number;
          primitives?: { id: string; qty: number }[];
        }[];
        bundle?: { total: number; lineIds: string[] };
        diagnostics: { severity: string; code: string }[];
      };
    }[];
  };
  const evaluated = (slug: string): Evaluated['equipment'][number]['result'] => {
    const c = capture();
    expect(run(['eval', join(ROOT, slug, 'case.json')], c.io), c.err.join('\n')).toBe(0);
    return (JSON.parse(c.out.join('\n')) as Evaluated).equipment[0]!.result;
  };
  const tail = (id: string) => id.slice(id.indexOf(':') + 1);

  it.each(EXCHANGERS)('%s passes ref: five weights and bundleKg within the tolerance', (slug) => {
    const c = capture();
    expect(run(['ref', join(ROOT, slug)], c.io), c.err.join('\n')).toBe(0);
    const expectedJson = JSON.parse(readFileSync(join(ROOT, slug, 'expected.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(expectedJson.bundleKg).toBeTypeOf('number');
    expect(expectedJson.tolerancePct).toBe(0.5);
    expect(expectedJson.allowWarnings).toBeUndefined();
  });

  it('exchanger-beu: 272 U-tubes estimated from the layout (no datasheet count), one stationary tubesheet', () => {
    const r = evaluated('exchanger-beu');
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    expect(r.lines.find((l) => tail(l.id) === 'tubes')?.label).toBe('U-tubes × 272 (estimated)');
    expect(r.bundle?.lineIds.map(tail)).toEqual([
      'tubes',
      'tubesheet-0',
      'tie-rods',
      'partition-plates',
      'baffles',
    ]);
  });

  it('exchanger-aes: datasheet count 640 and OTL from a project override row, S floating-head parts in the bundle', () => {
    const r = evaluated('exchanger-aes');
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    expect(r.lines.find((l) => tail(l.id) === 'tubes')?.label).toBe('Tubes × 640 (datasheet)');
    expect(r.bundle?.lineIds.map(tail)).toEqual([
      'tubes',
      'tubesheet-0',
      'tubesheet-1',
      'tie-rods',
      'partition-plates',
      'impingement',
      'floating-head-cover',
      'backing-ring',
      'baffles',
    ]);
    const doc = JSON.parse(readFileSync(join(ROOT, 'exchanger-aes', 'case.json'), 'utf8')) as ProjectDoc;
    expect(doc.scoped.datasetOverrides.map((o) => `${o.dataset}|${o.key}`)).toEqual([
      'preset.otl-clearance|SPLIT-RING',
    ]);
  });

  // Tank case (M6 item 13, TESTING §2), worked in tank-api650-cone/README.md and repeated by its hand_calc.py
  // (plain Python from KERNEL §7, §8). Preliminary maturity, 10 %: structure 102 073.218 kg → fabrication = empty
  // = shop hydro (no shop test) 112 280.54 kg. In operating and site hydro the liquid dominates, so ±0.5 % (±15 t,
  // ±19 t) does not reach the access steel or the columns' displacement; they are pinned here line by line:
  //   stairway: stringers ISMC 150 16.8 kg/m × (18.764962 + 19.660469 m) = 645.547 kg; treads ⌈12000/200⌉ − 1 = 59
  //     × 0.8 × 0.25 m × 27.5 kg/m² = 324.5 kg; outer handrail 19.660469 m × 9.859 = 193.833 kg → 1163.880 kg
  //   roof handrail 90/360 × π × 20.016 m × 9.859 kg/m = 154.989 kg
  //   columns ISMB 200 24.2 kg/m × (12.6255 + 4 × 12.31275 m) = 1497.411 kg → 1497.411 / 7850 = 0.190753 m³
  //   liquid π/4 × 20² × 11 = 3455.7519 m³ − 0.190753 × 11000/12625.5 = 3455.5857 m³ × 850 = 2 937 247.866 kg
  //   site test π/4 × 20² × 12 = 3769.9112 m³ − 0.190753 × 12000/12625.5 = 3769.7299 m³ × 1000 = 3 769 729.882 kg
  it('tank-api650-cone passes ref, and the lines below its hydro tolerance match the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'tank-api650-cone')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('tank-api650-cone');
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    const kg = (id: string) => r.lines.find((l) => tail(l.id) === id)?.finishedKg;
    expect(kg('stairs')).toBeCloseTo(1163.88, 2);
    expect(kg('roof-handrail')).toBeCloseTo(154.989, 2);
    expect(kg('roof:columns')).toBeCloseTo(1497.411, 2);
    expect(r.lines.find((l) => tail(l.id) === 'roof:columns')?.displacedM3).toBeCloseTo(0.190753, 5);
    expect(kg('liquid:0')).toBeCloseTo(2937247.866, 1);
    expect(kg('test-water:site')).toBeCloseTo(3769729.882, 1);
    expect(r.lines.some((l) => tail(l.id).startsWith('test-water:shop'))).toBe(false);
  });

  // Sphere case (M7 item 1, TESTING §2), worked in sphere-storage/README.md and repeated by its hand_calc.py
  // (plain Python from KERNEL §2.2, §4.1, §8). Liquid and water dominate operating (±2.95 t) and site hydro
  // (±5.35 t), so the lines are pinned here:
  //   columns 8 × ISHB 450 87.2 kg/m × 8.540 m = 5957.504 kg
  //   bracing chord 2 × 6040 × sin 22.5° = 4622.8159, h = 8540 − 2311.4079 = 6228.5921, diagonal 7756.6607 mm;
  //     16 × ISA 100X100X10 14.9 kg/m × 7.7566607 m = 1849.188 kg
  //   liquid level 40 + 0.85 × 12 000 = 10 240 (y 10 200): π × 10 200² × 7800/3 = 849.8134 m³ × 500 = 424 906.690 kg
  //   site test π × 12³/6 = 904.7787 m³ × 1000 = 904 778.684 kg
  it('sphere-storage passes ref, and the lines below its hydro tolerance match the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'sphere-storage')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('sphere-storage');
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    const kg = (id: string) => r.lines.find((l) => tail(l.id) === id)?.finishedKg;
    expect(kg('sphere:columns')).toBeCloseTo(5957.504, 2);
    expect(kg('sphere:bracing')).toBeCloseTo(1849.188, 2);
    expect(kg('liquid:0')).toBeCloseTo(424906.69, 1);
    expect(kg('test-water:site')).toBeCloseTo(904778.684, 1);
    expect(r.lines.some((l) => tail(l.id).startsWith('test-water:shop'))).toBe(false);
  });

  // Silo case (M7 item 2, TESTING §2), worked in silo-hopper/README.md and repeated by its hand_calc.py (plain
  // Python from KERNEL §1, §2, §8). Steel 9956.662 kg + 10 % → fabrication = empty = shop hydro 10 952.33 kg. The
  // stored material and test water dominate operating and site hydro, so the hopper volume is pinned line by line:
  //   hopper 60°, ID 400 → 4000: H = 1800 tan 60° = 3117.6915 mm; V = π × 3.1176915 × (0.04 + 0.4 + 4)/3 = 14.495885 m³
  //   stored, level 10 000 from the outlet: 14.495885 + π × 2² × (10 − 3.1176915) = 100.981524 m³ × 1200 = 121 177.829 kg
  //   site test, full: 14.495885 + π × 2² × 8 = 115.026849 m³ × 1000 = 115 026.849 kg
  it('silo-hopper passes ref; the stored material is labelled and its hopper volume matches the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'silo-hopper')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('silo-hopper');
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    const stored = r.lines.find((l) => tail(l.id) === 'liquid:0');
    expect(stored?.label).toBe('Stored material (Bulk solid), whole vessel, 1200 kg/m³, level 10000 mm');
    expect(stored?.finishedKg).toBeCloseTo(121177.829, 2);
    expect(r.lines.find((l) => tail(l.id) === 'test-water:site')?.finishedKg).toBeCloseTo(115026.849, 2);
    expect(r.lines.some((l) => tail(l.id).startsWith('test-water:shop'))).toBe(false);
  });

  // Jacketed reactor case (M7 item 3, TESTING §2), worked in jacketed-reactor/README.md and repeated by its
  // hand_calc.py (KERNEL §2, §16.12). Jacket Dj = 2428 + 2 × 75 = 2578; jacket head tangent z = −(614 + 75) + 644.5
  // = −44.5 mm; shell L 2844.5 → shell 1815.4728 + 2:1 head 570.9840 + top ring 55.5550 = 2442.0117 kg. Jacket side
  // 2.221065 m³ (inside 2:1 dish + cylinder − vessel dish inside + material − π/4 × 2.428² × 2.8 − ring) → fluid
  // × 980 = 2176.644 kg, test water × 1000 = 2221.065 kg in each hydrotest bucket.
  it('jacketed-reactor passes ref; the jacket steel, fluid and test water match the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'jacketed-reactor')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('jacketed-reactor');
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    const kg = (t: string) => r.lines.find((l) => tail(l.id) === t)?.finishedKg;
    expect(kg('jacket')).toBeCloseTo(2442.0117, 3);
    expect(kg('jacket:fluid')).toBeCloseTo(2176.644, 2);
    expect(kg('jacket:test-water:shop')).toBeCloseTo(2221.0653, 3);
    expect(kg('jacket:test-water:site')).toBeCloseTo(2221.0653, 3);
    expect(r.lines.filter((l) => tail(l.id).endsWith('loose')).map((l) => l.finishedKg)).toEqual([1200, 900]);
  });

  // Hairpin case (M7 item 4, TESTING §2, ADR-0087), worked in hairpin-double-pipe/README.md and repeated by its
  // hand_calc.py (plain Python from KERNEL §1, §3, §16.9, §16.13). Below the ±0.5 % tolerance, pinned here:
  //   inner pipe 12.6 × 5.441971 + bend 1.4515 + 2 × 2.722 + 2 × (2 × 2.722 + bolting 0.973228) = 88.2988 kg
  //   tube side π/4 × 52.5018² × 12 600 + 1.4515/7850 × 3.122854 = 0.027855197 m³ × 870 = 24.2340 kg
  //   shell side 0.064258926 + 0.001298941 + 0.000577430 = 0.066135297 m³ → test water 66.1353 kg per test
  it('hairpin-double-pipe passes ref; its inner pipe and both sides match the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'hairpin-double-pipe')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('hairpin-double-pipe');
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    const kg = (id: string) => r.lines.find((l) => tail(l.id) === id)?.finishedKg;
    const inner = r.lines.find((l) => l.id === '0190a1b2-0000-7000-8000-0000000009a1:piping');
    expect(inner?.finishedKg).toBeCloseTo(88.2988, 3);
    expect(kg('liquid:0')).toBeCloseTo(24.234, 3);
    expect(kg('test-water:shop:shell')).toBeCloseTo(66.1353, 3);
    expect(kg('test-water:site:tube')).toBeCloseTo(27.8552, 3);
  });

  // Horizontal concentric reducer (issue #168, ADR-0099), worked in drum-horizontal-reducer/README.md and repeated by
  // its hand_calc.py (KERNEL §2.1). One axis 1000 above the bottom of the Ø2000 ID; at level 600 (s = −0.4 m):
  //   big hemi 0.144π = 0.452389; big shell (acos 0.4 − 0.4√0.84) × 2 = 1.585347; cone 2 × (G(1) − G(0.5))
  //   = 2 × (0.1754475 − 0.0015997) = 0.347696; small shell (0.25 acos 0.8 − 0.12) × 1.5 = 0.061313; small hemi
  //   π × 0.01 × 1.4/6 = 0.007330 → 2.454075 m³ × 850 = 2085.964 kg
  //   full 3.7083333π = 11.650073 m³ × 1000 = 11 650.073 kg
  it('drum-horizontal-reducer passes ref; its liquid and test water match the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'drum-horizontal-reducer')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('drum-horizontal-reducer');
    expect(r.diagnostics).toEqual([]);
    const kg = (t: string) => r.lines.find((l) => tail(l.id) === t)?.finishedKg;
    expect(kg('liquid:0')).toBeCloseTo(2085.964, 2);
    expect(kg('test-water:shop')).toBeCloseTo(11650.073, 2);
    expect(kg('test-water:site')).toBeCloseTo(11650.073, 2);
  });

  // Two-compartment column (issue #168, ADR-0099), worked in column-two-compartment/README.md and repeated by its
  // hand_calc.py (KERNEL §2.1, §16.8). The intermediate 2:1 head divides the stack; the upper shell starts at its
  // outside apex (3080 + 400 + 10 = 3490 mm):
  //   lower liquid, level 2000: π × 4.096/24 + 0.64π × 2 = 1.450667π = 4.557404 m³ × 900 = 4101.663 kg
  //   upper liquid, upper shell alone at 40 %: 0.64π × 1.0 = 2.010619 m³ × 700 = 1407.434 kg
  //   full: 3 × 0.170667π + 0.64π × 5.62 = 4.1088π = 12.908176 m³ × 1000 = 12 908.176 kg
  it('column-two-compartment passes ref; both compartments match the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'column-two-compartment')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('column-two-compartment');
    expect(r.diagnostics.map((d) => d.code)).toEqual(['geometry.stack-divider']);
    const kg = (t: string) => r.lines.find((l) => tail(l.id) === t)?.finishedKg;
    expect(kg('liquid:0')).toBeCloseTo(4101.663, 2);
    expect(kg('liquid:1')).toBeCloseTo(1407.434, 2);
    expect(kg('test-water:shop')).toBeCloseTo(12908.176, 2);
    expect(kg('test-water:site')).toBeCloseTo(12908.176, 2);
  });

  // Ring girder column (issue #169, ADR-0106), worked in column-ring-girder/README.md and repeated by its
  // hand_calc.py (KERNEL §4). D = shell OD 2024, outer edge 2624, b 300, h 400, web 1, defaults t_r 20, t_g 12, s_g 600:
  //   rings   2 × π/4 × (2.624² − 2.024²) × 0.020 × 7850 = 2 × 343.880 = 687.760 kg
  //   gussets 4 × ceil(π × 2624/2400) = 16 × 0.288 × 0.400 × 0.012 × 7850 = 16 × 10.85184 = 173.629 kg
  //   web     π × 2.612 × 0.400 × 0.012 × 7850 = 309.196 kg; girder Σ 1170.585 kg, category support
  it('column-ring-girder passes ref; the girder line matches the hand calculation', () => {
    const c = capture();
    expect(run(['ref', join(ROOT, 'column-ring-girder')], c.io), c.err.join('\n')).toBe(0);
    const r = evaluated('column-ring-girder');
    expect(r.diagnostics).toEqual([]);
    const line = (t: string) => r.lines.find((l) => tail(l.id) === t);
    const girder = r.lines.find((l) => l.label === 'Ring girder support')!;
    expect(girder.category).toBe('support');
    expect(girder.finishedKg).toBeCloseTo(1170.585, 2);
    const p = (id: string) => girder.primitives!.find((x) => x.id.endsWith(`:part:${id}`))!;
    expect([p('ring').qty, p('gusset').qty, p('web').qty]).toEqual([2, 16, 1]);
    expect(line('test-water:shop')?.finishedKg).toBeCloseTo(27478.464, 2);
  });
});
