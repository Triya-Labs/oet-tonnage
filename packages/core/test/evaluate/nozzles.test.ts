// Nozzle builder (docs/KERNEL.md §3, §16.6, ADR-0022): neck pipe + flange + blind + pad + davit − cut-out on the
// nozzle line, studs and nuts on a bolting line. Dataset rows are the synthetic fixtures of
// test/datasets/fixtures.ts (pipe 6|40: OD 100, wall 10; flange.testcat 6|150|WN 10 kg, 6|150|BL 12 kg;
// bolting 6|150: 8 studs Ø20 × 100 mm, nuts AF 30 × H 20 mm) plus a davit preset row below. Expected values are derived by
// hand in the comments; ρ 7850 kg/m³; projection table ≤ 12" → 200 mm; pad rule OD × 2, shell thickness.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createEvaluationContext,
  createNozzleBuilder,
  evaluateEquipment,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type NozzleRow,
} from '../../src/index';
import { BOLTING, BOLTING_KG, FLANGE, PIPE } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

/** Synthetic davit preset (round value, not catalogue data). */
const PRESET_DAVIT = {
  name: 'preset.davit',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['key', 'massKg'],
  rows: [['6', 30]],
};

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([PIPE, FLANGE, BOLTING, PRESET_DAVIT]).index,
  builders: { nozzles: createNozzleBuilder({ flangeCatalogue: 'testcat' }) },
};

const EQ = uid('e0');
const SHELL = uid('e2');
const HEAD = uid('e3');
const N1 = uid('a1');

const shell: Element = {
  id: SHELL,
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 2000,
};
const head: Element = { id: HEAD, type: 'head-hemi', diameterBasis: 'ID', diameter: 1000, thickness: 16 };

function nozzle(id: string, patch: Partial<NozzleRow> = {}): NozzleRow {
  return {
    id,
    mark: 'N1',
    qty: 1,
    nps: 6,
    cls: 150,
    flangeType: 'WN',
    schedule: '40',
    blind: false,
    davit: false,
    elementId: SHELL,
    ...patch,
  };
}

function run(
  nozzles: NozzleRow[],
  patch: Partial<Equipment> = {},
  env: EvaluationEnvironment = ENV,
  projectPatch = {},
) {
  const eq = equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: { kind: 'vessel', orientation: 'vertical', elements: [shell, head] },
    nozzles,
    ...patch,
  });
  const ctx = createEvaluationContext(project([eq], projectPatch), env);
  return evaluateEquipment(ctx, eq);
}

const line = (r: ReturnType<typeof run>, id: string) => r.result.lines.find((l) => l.id === id)!;
const prim = (r: ReturnType<typeof run>, id: string) => r.result.primitives!.find((p) => p.id === id)!;

// One N1 (6" #150 WN SCH 40 on the 10 mm shell, blind, default projection and pad), qty 2:
//   neck L = projection 200 + shell t 10 + inside projection 0 = 210 mm
//     kg/m = π × 7850 × (100 − 10) × 10 × 1e-6 = 7.065π; neck = 0.210 × 7.065π = 1.48365π kg
//   flange 10 kg; blind 12 kg
//   pad annulus OD 2 × 100 = 200, ID 100, t 10: π/4 × (0.2² − 0.1²) × 0.010 × 7850 = 0.58875π kg
//   cut-out plate-circle Ø100 × 10: −π/4 × 0.1² × 0.010 × 7850 = −0.19625π kg
//   one nozzle = 1.48365π + 0.58875π − 0.19625π + 22 = 1.87615π + 22 = 27.89413 kg; × 2 = 3.7523π + 44
//   bolting (blind fitted, ADR-0023), solids of the bolting material (SA-193 B7, ρ 7850):
//     stud V = π/4 × 20² × 100 = 10000π mm³ → 7850 × 1e-5π = 0.0785π kg (0.246615)
//     nut  V = (√3/2 × 30² − π/4 × 20²) × 20 = 9000√3 − 2000π mm³ → 0.07065√3 − 0.0157π kg (0.073046)
//     × 2: 16 studs = 1.256π kg; 32 nuts = 2.2608√3 − 0.5024π kg; line = 0.7536π + 2.2608√3 = 6.28333 kg
describe('nozzle builder: flanged nozzle with blind, default projection and pad', () => {
  const r = run([nozzle(N1, { qty: 2, blind: true })]);

  it('a nozzle line and a bolting line after the body lines', () => {
    const ids = r.result.lines.map((l) => l.id);
    expect(ids.slice(0, 4)).toEqual([`${SHELL}:element`, `${HEAD}:element`, `${N1}:nozzle`, `${N1}:bolting`]);
    const n = line(r, `${N1}:nozzle`);
    expect(n.category).toBe('nozzle');
    expect(n.source).toBe('nozzles');
    expect(n.sourceId).toBe(N1);
    expect(n.label).toBe('N1 6" #150 WN × 2');
    expect(line(r, `${N1}:bolting`).category).toBe('bolting');
  });

  it('nozzle line = 2 × (neck + flange + blind + pad − cut-out) = 3.7523π + 44 kg', () => {
    close(line(r, `${N1}:nozzle`).finishedKg, 3.7523 * PI + 44);
    expect(r.result.primitives!.filter((p) => p.lineId === `${N1}:nozzle`).map((p) => p.id)).toEqual([
      `${N1}:nozzle:neck`,
      `${N1}:nozzle:flange`,
      `${N1}:nozzle:blind`,
      `${N1}:nozzle:pad`,
      `${N1}:nozzle:cutout`,
    ]);
  });

  it('neck: pipe NPS 6 SCH 40 × 210 L, qty 2 → 2 × 1.48365π kg', () => {
    const p = prim(r, `${N1}:nozzle:neck`);
    expect(p.qty).toBe(2);
    close(p.finishedKg, 2 * 1.48365 * PI);
    close(p.lengthM, 0.42);
    expect(p.material!.form).toBe('pipe');
  });

  it('flange and blind are dataset weights with provenance in the basis and the line', () => {
    const n = line(r, `${N1}:nozzle`);
    close(prim(r, `${N1}:nozzle:flange`).finishedKg, 20);
    close(prim(r, `${N1}:nozzle:blind`).finishedKg, 24);
    expect(n.basis).toContain('flange: fixed 10 kg × 2 = 20 kg [flange.testcat v2.1.0 row 6|150|WN]');
    expect(n.basis).toContain('[flange.testcat v2.1.0 row 6|150|BL]');
    expect(n.provenance).toContainEqual({
      layer: 'builtin',
      datasetVersion: '2.1.0',
      rowId: '6|150|WN',
      source: 'flange.testcat',
    });
    expect(prim(r, `${N1}:nozzle:flange`).material!.form).toBe('forging');
  });

  it('pad: annulus 200/100 × t 10 (shell thickness), × 2 → 1.1775π kg', () => {
    close(prim(r, `${N1}:nozzle:pad`).finishedKg, 2 * 0.58875 * PI);
  });

  it('cut-out: −2 × π/4 × 0.1² × 0.010 × 7850 = −0.3925π kg, in the shell plate material', () => {
    const p = prim(r, `${N1}:nozzle:cutout`);
    expect(p.qty).toBe(-2);
    close(p.finishedKg, -0.3925 * PI);
    expect(p.material!.specId).toBe('sa-516-70');
  });

  it('bolting: 16 studs (1.256π kg) + 32 nuts (2.2608√3 − 0.5024π kg) = 6.28333 kg from dimensions', () => {
    const b = line(r, `${N1}:bolting`);
    close(b.finishedKg, 0.7536 * PI + 2.2608 * Math.sqrt(3));
    const studs = prim(r, `${N1}:bolting:studs`);
    const nuts = prim(r, `${N1}:bolting:nuts`);
    expect(studs.qty).toBe(16);
    expect(nuts.qty).toBe(32);
    close(studs.finishedKg, 1.256 * PI);
    close(nuts.finishedKg, 2.2608 * Math.sqrt(3) - 0.5024 * PI);
    close(studs.solidVolumeM3, 16 * 1e-5 * PI);
    expect(studs.material!.form).toBe('bolting');
    expect(nuts.material!.specId).toBe('sa-193-b7');
  });

  it('bolting basis names the stud and nut sizes and the dataset row', () => {
    const b = line(r, `${N1}:bolting`);
    expect(b.basis).toContain('stud Ø20 × 100 mm');
    expect(b.basis).toContain('heavy hex nut AF 30 × H 20 mm, bore Ø20');
    expect(b.basis).toContain('[bolting.b165 v1.0.0 row 6|150]');
  });

  it('snapshot rows record every dataset row served', () => {
    expect(Object.keys(r.resolved.datasetRows)).toEqual([
      'bolting.b165|6|150',
      'flange.testcat|6|150|BL',
      'flange.testcat|6|150|WN',
      'pipe.b36|6|40',
    ]);
  });
});

// NPS 30 class 150 with a blind: the bolting comes from the B16.47 table of the flange's series (ADR-0126).
//   Series A 24 studs, Series B 36 studs, both Ø20 × 100 with nuts AF 30 × H 20 (synthetic), so one stud with two nuts is
//   as above: (0.0785π + 2 × (0.07065√3 − 0.0157π)) = 0.0471π + 0.1413√3 kg
describe('nozzle builder: bolting above NPS 24', () => {
  const rows = (count: number) => [['30', 150, count, '3/4', 20, 100, 30, 20]];
  const env: EvaluationEnvironment = {
    ...ENV,
    datasets: buildDatasetIndex([
      PIPE,
      {
        ...FLANGE,
        rows: [
          ['30', 150, 'WN', 10],
          ['30', 150, 'WN-B', 11],
          ['30', 150, 'BL', 12],
          ['30', 150, 'BL-B', 14],
        ].map((r) => [...r, ...FLANGE.rows[0]!.slice(4)]),
      },
      BOLTING,
      { ...BOLTING, name: 'bolting.b1647a', rows: rows(24) },
      { ...BOLTING, name: 'bolting.b1647b', rows: rows(36) },
    ]).index,
  };
  const blindKg = { WN: 12, 'WN-B': 14 };
  const set = 0.0471 * PI + 0.1413 * Math.sqrt(3);

  it.each([
    ['WN', 24, 'bolting.b1647a'],
    ['WN-B', 36, 'bolting.b1647b'],
  ] as const)('%s: %i studs from %s', (flangeType, count, dataset) => {
    const r = run([nozzle(N1, { nps: 30, flangeType, blind: true })], {}, env);
    const b = line(r, `${N1}:bolting`);
    close(b.finishedKg, count * set);
    expect(b.basis).toContain(`[${dataset} v1.0.0 row 30|150]`);
    // the blind is of the same series
    close(prim(r, `${N1}:nozzle:blind`).finishedKg, blindKg[flangeType]);
  });
});

describe('nozzle builder: options per row', () => {
  it('no blind → no bolting line; entered projection; no pad; no flange', () => {
    // neck L = 150 + 10 = 160: 0.160 × 7.065π = 1.1304π; cut-out −0.19625π → 0.93415π kg
    const r = run([nozzle(N1, { flangeType: 'none', projection: 150, pad: false })]);
    expect(r.result.lines.map((l) => l.id)).not.toContain(`${N1}:bolting`);
    close(line(r, `${N1}:nozzle`).finishedKg, 0.93415 * PI);
  });

  it('inside projection adds to the neck; nozzle on a head uses the head thickness', () => {
    // neck L = 200 + 16 + 100 = 316: 0.316 × 7.065π = 2.23254π; pad 200/100 × 16: π/4 × 0.03 × 0.016 × 7850
    //   = 0.942π; cut-out −π/4 × 0.01 × 0.016 × 7850 = −0.314π; flange 10 → 2.86054π + 10
    const r = run([nozzle(N1, { elementId: HEAD, insideProjection: 100 })]);
    close(line(r, `${N1}:nozzle`).finishedKg, 2.86054 * PI + 10);
  });

  it('pad overrides; fixed pad rule thickness', () => {
    // pad OD 250, t 12: π/4 × (0.0625 − 0.01) × 0.012 × 7850 = 1.236375π
    const r = run([nozzle(N1, { pad: { od: 250, thickness: 12 } })]);
    close(prim(r, `${N1}:nozzle:pad`).finishedKg, 1.236375 * PI);
    // fixed 8 mm by the equipment settings override: π/4 × 0.03 × 0.008 × 7850 = 0.471π
    const r2 = run([nozzle(N1)], {
      settingsOverride: { padRule: { odFactor: 2, thicknessMode: 'fixed', fixedMm: 8 } },
    });
    close(prim(r2, `${N1}:nozzle:pad`).finishedKg, 0.471 * PI);
  });

  it('cut-out deduction off → no cut-out primitive', () => {
    const r = run([nozzle(N1)], { settingsOverride: { cutoutDeduction: false } });
    expect(r.result.primitives!.map((p) => p.id)).not.toContain(`${N1}:nozzle:cutout`);
  });

  it('projection above the table range uses the last row', () => {
    // projection table [≤12 → 200, ≤60 → 250]; NPS 6 → 200; a table [≤4 → 150] → NPS 6 uses 150: L = 160
    const r = run([nozzle(N1, { flangeType: 'none', pad: false })], {
      settingsOverride: { projectionTable: [{ maxNps: 4, projectionMm: 150 }] },
    });
    close(prim(r, `${N1}:nozzle:neck`).lengthM, 0.16);
  });

  it('davit: preset.davit row 6 → 30 kg fixed', () => {
    const r = run([nozzle(N1, { davit: true, flangeType: 'none', pad: false })]);
    close(prim(r, `${N1}:nozzle:davit`).finishedKg, 30);
    expect(line(r, `${N1}:nozzle`).basis).toContain('[preset.davit v0.1.0 row 6]');
  });

  it('material overrides go to their components', () => {
    const r = run([
      nozzle(N1, {
        blind: true,
        materialOverride: {
          neck: 'sa-312-tp316l',
          flange: 'sa-182-f316l',
          pad: 'sa-240-316l',
          bolting: 'sa-193-b7',
        },
      }),
    ]);
    expect(prim(r, `${N1}:nozzle:neck`).material!.specId).toBe('sa-312-tp316l');
    expect(prim(r, `${N1}:nozzle:flange`).material!.specId).toBe('sa-182-f316l');
    expect(prim(r, `${N1}:nozzle:blind`).material!.specId).toBe('sa-182-f316l');
    expect(prim(r, `${N1}:nozzle:pad`).material!.specId).toBe('sa-240-316l');
    expect(prim(r, `${N1}:bolting:studs`).material!.specId).toBe('sa-193-b7');
  });

  it('category and bucket overrides apply to the nozzle line; the bucket override also to bolting', () => {
    const r = run([
      nozzle(N1, {
        blind: true,
        categoryOverride: 'welded-external',
        bucketOverride: { fabrication: false },
      }),
    ]);
    expect(line(r, `${N1}:nozzle`).category).toBe('welded-external');
    expect(line(r, `${N1}:nozzle`).buckets.fabrication).toBe(false);
    expect(line(r, `${N1}:bolting`).category).toBe('bolting');
    expect(line(r, `${N1}:bolting`).buckets.fabrication).toBe(false);
  });

  it('nozzle placement: the line sits on its element', () => {
    // A per-element liquid in the shell counts the nozzle only if flagged installedDuringTest: nozzles are not.
    const r = run([nozzle(N1)]);
    expect(r.result.lines.find((l) => l.id === `${N1}:nozzle`)!.flags).toEqual({});
  });
});

describe('nozzle builder: problems', () => {
  it('missing flange row → dataset.row-missing on the row, the rest still counts', () => {
    // 6" #300 SO is not in the fixture: neck + pad − cut-out only = 1.48365π + 0.58875π − 0.19625π = 1.87615π
    const r = run([nozzle(N1, { cls: 300, flangeType: 'SO' })]);
    const d = r.result.diagnostics.find((x) => x.code === 'dataset.row-missing')!;
    expect(d.sourceId).toBe(N1);
    expect(d.path).toBe('nozzles.0.flangeType');
    close(line(r, `${N1}:nozzle`).finishedKg, 1.87615 * PI);
  });

  it('missing pipe row → no pad or cut-out (no neck OD), nozzle.neck-od-missing', () => {
    const r = run([nozzle(N1, { schedule: '160' })]);
    expect(r.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'nozzle.neck-od-missing', sourceId: N1, path: 'nozzles.0.schedule' }),
    );
    expect(r.result.primitives!.map((p) => p.id)).not.toContain(`${N1}:nozzle:pad`);
    close(line(r, `${N1}:nozzle`).finishedKg, 10); // flange only; the neck reports geometry.dataset-missing
  });

  it('unknown element → evaluate.element-unknown, falls back to the first shell', () => {
    const r = run([nozzle(N1, { elementId: uid('ff') })]);
    expect(r.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'evaluate.element-unknown', path: 'nozzles.0.elementId' }),
    );
    close(line(r, `${N1}:nozzle`).finishedKg, 1.87615 * PI + 10);
  });

  it('no shell to sit on (custom body) → nozzle.shell-missing; neck = projection only, no pad or cut-out', () => {
    // neck 200 mm: 0.2 × 7.065π = 1.413π; flange 10
    const r = run([nozzle(N1, { elementId: undefined })], {
      type: 'custom',
      body: { kind: 'custom', lump: {} },
    });
    expect(r.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'nozzle.shell-missing', sourceId: N1 }),
    );
    close(line(r, `${N1}:nozzle`).finishedKg, 1.413 * PI + 10);
  });

  it('LWN: flange row only (catalogue neck at its standard length), nozzle.lwn-neck info', () => {
    const r = run([nozzle(N1, { flangeType: 'LWN' })]);
    expect(r.result.primitives!.map((p) => p.id)).not.toContain(`${N1}:nozzle:neck`);
    expect(r.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'nozzle.lwn-neck', severity: 'info' }),
    );
  });

  it('says in words which table is not loaded', () => {
    const r = run([nozzle(N1)], {}, { ...ENV, builders: {} });
    const d = r.result.diagnostics.find((x) => x.code.startsWith('dataset.') && x.sourceId === N1)!;
    expect(d.message).toBe('The flange table is not loaded.');
  });
});

describe('nozzle builder: bolting catalogues', () => {
  it('a catalogue with studKg/nutKg weights is used as fixed weights: 16 × 0.5 + 32 × 0.25 = 16 kg', () => {
    const env: EvaluationEnvironment = {
      ...ENV,
      datasets: buildDatasetIndex([PIPE, FLANGE, BOLTING_KG, PRESET_DAVIT]).index,
    };
    const r = run([nozzle(N1, { qty: 2, blind: true })], {}, env);
    close(line(r, `${N1}:bolting`).finishedKg, 16);
    expect(prim(r, `${N1}:bolting:studs`).qty).toBe(16);
    expect(prim(r, `${N1}:bolting:nuts`).qty).toBe(32);
  });

  it('a row without dimensions or weights is an error and no bolting line', () => {
    const bare = { ...BOLTING, columns: ['nps', 'cls', 'count'], rows: [['6', 150, 8]] };
    const env: EvaluationEnvironment = {
      ...ENV,
      datasets: buildDatasetIndex([PIPE, FLANGE, bare, PRESET_DAVIT]).index,
    };
    const r = run([nozzle(N1, { blind: true })], {}, env);
    expect(r.result.lines.map((l) => l.id)).not.toContain(`${N1}:bolting`);
    expect(r.result.diagnostics.find((d) => d.code === 'dataset.value-missing')?.message).toContain(
      'the number, diameter and length of the studs and the size of the nuts are needed',
    );
  });

  it('a nut no wider than its bore is an error (no negative nut mass)', () => {
    const bad = { ...BOLTING, rows: [['6', 150, 8, '3/4', 20, 100, 20, 20]] };
    const env: EvaluationEnvironment = {
      ...ENV,
      datasets: buildDatasetIndex([PIPE, FLANGE, bad, PRESET_DAVIT]).index,
    };
    const r = run([nozzle(N1, { blind: true })], {}, env);
    expect(r.result.lines.map((l) => l.id)).not.toContain(`${N1}:bolting`);
    expect(r.result.diagnostics.some((d) => d.code === 'dataset.value-invalid')).toBe(true);
  });
});

// A size or class left open (ADR-0118): reported on its cell, never guessed.
describe('nozzle builder: size or class not given', () => {
  it('no size: an error on the size cell and no weight', () => {
    const r = run([nozzle(N1, { nps: 0 })]);
    expect(r.result.lines.some((l) => l.sourceId === N1)).toBe(false);
    expect(r.result.diagnostics.filter((d) => d.sourceId === N1)).toEqual([
      {
        severity: 'error',
        code: 'nozzle.size-missing',
        message: 'Nozzle N1 has no size, so it is not weighed.',
        sourceId: N1,
        path: 'nozzles.0.nps',
      },
    ]);
  });

  it('no class: an error on the class cell, the neck is weighed and the flange is not', () => {
    const r = run([nozzle(N1, { cls: 0, pad: false, projection: 200 })]);
    expect(
      r.result.diagnostics.filter((d) => d.sourceId === N1).map((d) => [d.severity, d.code, d.path]),
    ).toEqual([['error', 'nozzle.class-missing', 'nozzles.0.cls']]);
    // neck 1.48365π − cut-out 0.19625π = 1.2874π kg (as derived above, without flange and pad)
    close(line(r, `${N1}:nozzle`).finishedKg, 1.2874 * PI);
  });

  it('a nozzle without a flange needs no class', () => {
    const r = run([nozzle(N1, { cls: 0, flangeType: 'none', pad: false, projection: 200 })]);
    expect(r.result.diagnostics.filter((d) => d.sourceId === N1)).toEqual([]);
  });
});

// The plate is 316L for this equipment only, its flanges still the project's SA-105 (KERNEL §14.6, ADR-0117).
describe('flange material left behind', () => {
  const codes = (r: ReturnType<typeof run>) =>
    r.result.diagnostics
      .filter((d) => d.code === 'material.default-differs')
      .map((d) => [d.severity, d.path]);

  it('warns once, naming the forms', () => {
    const r = run([nozzle(N1), nozzle(uid('99'), { mark: 'N9' })], {
      formDefaultsOverride: { plate: 'sa-240-316l' },
    });
    expect(codes(r)).toEqual([['warning', 'formDefaultsOverride.pipe']]);
    const d = r.result.diagnostics.find((x) => x.code === 'material.default-differs')!;
    expect(d.message).toContain('SA-240 316L');
    expect(d.message).toContain('pipe (SA-106 Gr.B)');
    expect(d.message).toContain('flanges (SA-105)');
  });

  it('is quiet when the equipment sets them, or chose the other family itself', () => {
    const r = run([nozzle(N1)], {
      formDefaultsOverride: { plate: 'sa-240-316l', forging: 'sa-182-f316l', pipe: 'sa-106-b' },
    });
    expect(codes(r)).toEqual([]);
    expect(codes(run([nozzle(N1)]))).toEqual([]);
  });
});
