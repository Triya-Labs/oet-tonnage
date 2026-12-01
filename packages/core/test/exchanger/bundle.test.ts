// Exchanger bundle weight, shell-side and tube-side volumes, side-wise liquids and hydrotest (docs/KERNEL.md
// §6.6, ADR-0063, PRD §9.4/§9.6). tube.tema and preset.otl-clearance are read from the vendored files; everything
// else is a test input. Carbon steel ρ = 7850 kg/m³ (materials fixture); test water 1000 kg/m³. Expected values
// are derived by hand in the comments; π is kept symbolic where it factors out.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  bodyCompartment,
  buildDatasetIndex,
  createDatasetResolver,
  createEvaluationContext,
  equipmentReport,
  evaluateEquipment,
  exchangerSideElements,
  exchangerTubeCount,
  resolveSettings,
  tubeLineId,
  tubesheetLineId,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type ExchangerBody,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const ROOT = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
const readJson = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as unknown;
const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([readJson('tube.tema.json'), readJson('preset.otl-clearance.json')]).index,
};

const PI = Math.PI;
function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const EQ = uid('e0');
const el = (id: string, e: Omit<Element, 'id' | 'diameterBasis' | 'diameter'>, d = 1000): Element => ({
  id: uid(id),
  diameterBasis: 'ID',
  diameter: d,
  ...e,
});
// AEL, horizontal: flat cover + channel 500 | shell 6000 | channel 500 + flat cover, all ID 1000.
// A flat head has no inside volume (KERNEL §2), so each channel holds π/4 × 1.0² × 0.5 = 0.125π m³.
const FRONT_COVER = el('a1', { type: 'head-flat', thickness: 30 });
const FRONT_CHANNEL = el('a2', { type: 'spool', thickness: 10, length: 500 });
const SHELL = el('a3', { type: 'shell', thickness: 10, length: 6000 });
const REAR_CHANNEL = el('a4', { type: 'spool', thickness: 10, length: 500 });
const REAR_COVER = el('a5', { type: 'head-flat', thickness: 30 });

function ael(patch: Partial<ExchangerBody> = {}): ExchangerBody {
  return {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements: [FRONT_COVER, FRONT_CHANNEL, SHELL, REAR_CHANNEL, REAR_COVER],
    tema: { front: 'A', shell: 'E', rear: 'L' },
    tubes: {
      od: 19.05,
      wall: 2.11,
      wallBasis: 'mm',
      length: 6000,
      count: 100,
      pitch: 25.4,
      layoutDeg: 30,
      passes: 2,
      uTube: false,
    },
    tubesheets: [
      { type: 'fixed', thickness: 50, od: 1020 },
      { type: 'fixed', thickness: 50, od: 1020 },
    ],
    baffles: { type: 'single', cutPct: 0.25, count: 0, thickness: 6 },
    tieRods: { count: 4, diameter: 12, length: 5900 },
    partitionPlates: { count: 1, height: 1000, length: 500, thickness: 12 },
    ...patch,
  };
}

function run(b: ExchangerBody, patch: Partial<Equipment> = {}) {
  const eq = equipment({ id: EQ, type: 'exchanger', body: b, ...patch });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}
type Result = ReturnType<typeof run>;
const line = (r: Result, id: string) => r.lines.find((l) => l.id === id);
const prim = (r: Result, id: string) => r.primitives!.find((p) => p.id === id);
const diag = (r: Result, code: string) => r.diagnostics.find((d) => d.code === code);

// ── Hand values of the AEL ───────────────────────────────────────────────────────────────────────────
// Shell side (shell element only; rear L is a tube-side channel): π/4 × 1.0² × 6.0 = 1.5π m³.
const SHELL_GROSS = 1.5 * PI;
// Tubes outside the shell side: 100 × π/4 × 19.05² × (6000 − 50 − 50) mm³
//   = π × 100 × 90.725625 × 5900 × 10⁻⁹ = 0.05352811875π m³.
const TUBES_OUT = 0.05352811875 * PI;
// Tie rods: 4 × π/4 × 12² × 5900 × 10⁻⁹ = 4 × 36 × 5900 × 10⁻⁹ π = 0.0008496π m³.
const RODS = 0.0008496 * PI;
// Spacers (no baffles → full rod length): 4 × π × (19.05 − 2.11) × 2.11 × 5900 × 10⁻⁹
//   = 4 × 35.7434 × 5900 × 10⁻⁹ π = 0.00084354424π m³.
const SPACERS = 0.00084354424 * PI;
const SHELL_NET = SHELL_GROSS - TUBES_OUT - RODS - SPACERS; // 1.44477873701π m³
// Tube side: channels 2 × 0.125π + tube bores 100 × π/4 × 14.83² × 6000 × 10⁻⁹
//   = 0.25π + π × 100 × 54.982225 × 6 × 10⁻⁶ = 0.25π + 0.032989335π = 0.282989335π m³.
const TUBE_GROSS = 0.282989335 * PI;
// Partition plate on the tube side: 1.0 × 0.5 × 0.012 = 0.006 m³.
const PARTITION = 0.006;
const TUBE_NET = TUBE_GROSS - PARTITION;

describe('exchangerSideElements: which elements hold which fluid', () => {
  it('AEL: front cover + channel and the rear channel + cover are tube side; the shell is shell side', () => {
    expect(exchangerSideElements(ael())).toEqual({
      front: [0, 1],
      shell: [2],
      rear: [3, 4],
      rearSide: 'tube',
    });
  });
  it('rear U, S and T heads close the shell side', () => {
    for (const rear of ['U', 'S', 'T']) {
      const s = exchangerSideElements(ael({ tema: { front: 'A', shell: 'E', rear } }));
      expect(s?.rearSide).toBe('shell');
    }
  });
  it('a kettle (two shells and a cone) is one shell side; no shell → undefined', () => {
    const cone = el('k1', { type: 'cone', thickness: 10, length: 200, diameter2: 1500 });
    const kettle = el('k2', { type: 'shell', thickness: 10, length: 4000 }, 1500);
    const b = ael({
      elements: [
        FRONT_COVER,
        FRONT_CHANNEL,
        SHELL,
        cone,
        kettle,
        el('k3', { type: 'head-ellip', thickness: 10 }, 1500),
      ],
      tema: { front: 'A', shell: 'K', rear: 'U' },
    });
    expect(exchangerSideElements(b)).toEqual({
      front: [0, 1],
      shell: [2, 3, 4],
      rear: [5],
      rearSide: 'shell',
    });
    expect(exchangerSideElements(ael({ elements: [FRONT_COVER] }))).toBeUndefined();
  });
});

describe('side-wise hydrotest (AEL, horizontal, full)', () => {
  const r = run(ael());

  it('one test water line per side per test', () => {
    const ids = r.lines.filter((l) => l.category === 'test-water').map((l) => l.id);
    expect(ids).toEqual([
      `${EQ}:test-water:shop:shell`,
      `${EQ}:test-water:shop:tube`,
      `${EQ}:test-water:site:shell`,
      `${EQ}:test-water:site:tube`,
    ]);
  });

  it('shell side = shell − tube outsides − tie rods − spacers = 1.44477873701π m³ → 4538.9 kg', () => {
    const l = line(r, `${EQ}:test-water:shop:shell`)!;
    close(prim(r, `${l.id}:volume`)?.finishedKg, SHELL_GROSS * 1000);
    close(l.volumeM3, SHELL_NET);
    close(l.finishedKg, SHELL_NET * 1000);
    expect(l.basis).toContain(`displaced by ${tubeLineId(EQ)}`);
    expect(l.basis).toContain(`${EQ}:tie-rods`);
    expect(l.basis).not.toContain('partition-plates');
  });

  it('tube side = channels + tube bores − partition plate = 0.282989335π − 0.006 m³ → 883.0 kg', () => {
    const l = line(r, `${EQ}:test-water:site:tube`)!;
    close(l.volumeM3, TUBE_NET);
    close(l.finishedKg, TUBE_NET * 1000);
    expect(l.basis).toContain(`${EQ}:partition-plates`);
    expect(l.basis).not.toContain(tubeLineId(EQ));
  });

  it('each hydrotest bucket carries steel + both sides', () => {
    const steel = r.lines
      .filter((l) => l.category !== 'test-water' && l.buckets.shopHydro)
      .reduce((a, l) => a + l.finishedKg, 0);
    close(r.weights.shopHydro.modelled, steel + (SHELL_NET + TUBE_NET) * 1000);
    close(r.weights.siteHydro.modelled, steel + (SHELL_NET + TUBE_NET) * 1000);
  });

  it('bundle lines are flagged installed during test and placed on their side', () => {
    expect(line(r, tubeLineId(EQ))?.flags.installedDuringTest).toBe(true);
    expect(line(r, `${EQ}:partition-plates`)?.flags.installedDuringTest).toBe(true);
    // The fixed tubesheets sit between channel and shell: in neither fluid, so they do not displace.
    expect(line(r, tubesheetLineId(EQ, 0))?.flags.installedDuringTest).toBeUndefined();
  });

  it('no volume-missing or compartment-missing diagnostics', () => {
    expect(diag(r, 'evaluate.volume-missing')).toBeUndefined();
    expect(diag(r, 'liquid.compartment-missing')).toBeUndefined();
  });
});

describe('displacedM3 on the result lines (what the liquids panel lists, ADR-0063)', () => {
  const r = run(ael());
  it('tubes: their outside volume in the shell, 0.05352811875π m³ (not their metal volume)', () => {
    close(line(r, tubeLineId(EQ))?.displacedM3, TUBES_OUT);
  });
  it('tie rods + spacers: their material volume, 0.0008496π + 0.00084354424π m³', () => {
    close(line(r, `${EQ}:tie-rods`)?.displacedM3, RODS + SPACERS);
  });
  it('partition plate: 0.006 m³; lines that do not displace carry none', () => {
    close(line(r, `${EQ}:partition-plates`)?.displacedM3, PARTITION);
    expect(line(r, tubesheetLineId(EQ, 0))?.displacedM3).toBeUndefined();
    expect(line(r, `${SHELL.id}:element`)?.displacedM3).toBeUndefined();
  });
  it('the shell-side water deducts exactly the shell-side lines’ displacedM3', () => {
    const shellSide = [tubeLineId(EQ), `${EQ}:tie-rods`].map((id) => line(r, id)!.displacedM3!);
    close(
      prim(r, `${EQ}:test-water:site:shell:displaced`)?.finishedKg,
      -shellSide.reduce((a, v) => a + v, 0) * 1000,
    );
  });
});

describe('side-wise operating liquids', () => {
  it('shell side at 50 %: half the gross, half of each bundle displacer (linear over the shell ID)', () => {
    // Horizontal: levels 0 … 1000 (bottom of shell ID). 50 % → 500 mm → gross 0.75π; bundle items span
    // 0 … 1000 → half submerged: net = 0.5 × 1.44477873701π m³ × 800 kg/m³ = 1815.6 kg.
    // Tube side full (no level): 0.282989335π − 0.006 m³ × 1000 = 883.0 kg.
    const r = run(ael(), {
      liquids: [
        { side: 'shell', levelPct: 0.5, density: 800 },
        { side: 'tube', density: 1000 },
      ],
    });
    close(line(r, `${EQ}:liquid:0`)?.finishedKg, 0.5 * SHELL_NET * 800);
    close(line(r, `${EQ}:liquid:1`)?.finishedKg, TUBE_NET * 1000);
    expect(line(r, `${EQ}:liquid:0`)?.label).toContain('shell side');
    expect(line(r, `${EQ}:liquid:1`)?.label).toContain('tube side');
  });

  it('tube side at a level fills in step with the shell side: level 500 mm = half the shell → half the tube side', () => {
    // Level 500 mm is half of a horizontal circle → fraction 0.5 of the shell side → tube side × 0.5.
    const r = run(ael(), { liquids: [{ side: 'tube', levelMm: 500, density: 1000 }] });
    close(line(r, `${EQ}:liquid:0`)?.finishedKg, 0.5 * TUBE_NET * 1000);
  });

  it('a liquid without a side is on the shell side, with an info note', () => {
    const r = run(ael(), { liquids: [{ density: 1000 }] });
    close(line(r, `${EQ}:liquid:0`)?.finishedKg, SHELL_NET * 1000);
    expect(diag(r, 'liquid.side-default')).toMatchObject({ severity: 'info', path: 'liquids[0].side' });
  });
});

describe('bundle weight (AEL)', () => {
  const r = run(ael());
  // Tubes 168.351414π (tubes.test.ts); fixed tubesheets 2 × (π/4 × 1.02² × 0.05 × 7850 − 100 × π/4 × 0.01945²
  //   × 0.05 × 7850) = 2 × (102.08925 − 3.712093281)π = 196.754313438π; tie rods 4 × π/4 × 12² × 5900 × 7850
  //   × 10⁻⁹ = 6.66936π; spacers 4 × 35.7434 × 5900 × 7850 × 10⁻⁹ π = 6.62182228π; partition plate 0.006 ×
  //   7850 = 47.1. Σ = 378.396909718π + 47.1 = 1235.85 kg.
  const modelled = 378.396909718 * PI + 47.1;

  it('sums tubes, tubesheets, tie rods/spacers and partition plates', () => {
    expect(r.bundle?.lineIds).toEqual([
      tubeLineId(EQ),
      tubesheetLineId(EQ, 0),
      tubesheetLineId(EQ, 1),
      `${EQ}:tie-rods`,
      `${EQ}:partition-plates`,
    ]);
    close(r.bundle?.modelled, modelled);
  });

  it('allowance = Σ line kg × line allowance %, total = modelled + allowance', () => {
    const lines = r.lines.filter((l) => r.bundle!.lineIds.includes(l.id));
    const allowance = lines.reduce((a, l) => a + l.finishedKg * l.allowancePct, 0);
    expect(allowance).toBeGreaterThan(0);
    close(r.bundle?.allowance, allowance);
    close(r.bundle?.total, modelled + allowance);
  });

  it('the equipment report carries the bundle (PRD §19.3)', () => {
    const eq = equipment({ id: EQ, type: 'exchanger', body: ael() });
    const proj = project([eq]);
    const ev = evaluateEquipment(createEvaluationContext(proj, ENV), eq);
    const rep = equipmentReport(
      proj,
      { equipment: eq, evaluation: ev },
      {
        appVersion: '0.1.0',
        generatedAt: '2026-12-01T10:00:00Z',
        preparedBy: { name: 'Test Engineer' },
      },
    );
    expect(rep.bundle).toEqual(ev.result.bundle);
  });

  it('the expansion joint is not part of the bundle; vessels have no bundle', () => {
    expect(r.bundle?.lineIds.some((id) => id.includes('expansion-joint'))).toBe(false);
    const v = equipment({
      id: EQ,
      type: 'vessel-horizontal',
      body: { kind: 'vessel', orientation: 'horizontal', elements: [SHELL] },
    });
    expect(evaluateEquipment(createEvaluationContext(project([v]), ENV), v).result.bundle).toBeUndefined();
  });

  it('baffles join the bundle and displace their own material volume', () => {
    const b = run(ael({ baffles: { type: 'single', cutPct: 0.25, count: 4, thickness: 6 } }));
    const baffles = line(b, `${EQ}:baffles`)!;
    expect(b.bundle?.lineIds).toContain(baffles.id);
    expect(baffles.flags.installedDuringTest).toBe(true);
    // Spacers shorten by 4 × 6 = 24 mm: 4 × 35.7434 × 5876 × 10⁻⁹ π = 0.000840113... π m³.
    const spacers = 4 * 35.7434 * 5876e-9 * PI;
    const net = SHELL_GROSS - TUBES_OUT - RODS - spacers - baffles.volumeM3!;
    close(line(b, `${EQ}:test-water:site:shell`)?.volumeM3, net);
  });
});

describe('U-tubes (BEU): bends on both sides, rear head on the shell side', () => {
  // B bonnet (2:1 head, no straight flange: π/24 m³) + channel 500 | shell 6000 | 2:1 head (π/24 m³).
  const bonnet = el('b1', { type: 'head-ellip', thickness: 10 });
  const rearHead = el('b5', { type: 'head-ellip', thickness: 10 });
  const b = ael({
    elements: [bonnet, FRONT_CHANNEL, SHELL, rearHead],
    tema: { front: 'B', shell: 'E', rear: 'U' },
    tubes: { ...ael().tubes, count: 50, uTube: true },
    tubesheets: [{ type: 'stationary', thickness: 50, od: 1020 }],
    tieRods: undefined,
    partitionPlates: undefined,
  });
  const r = run(b);
  // Mean bend radius from the layout (layout.test.ts covers its value): R̄.
  const tc = exchangerTubeCount(createDatasetResolver(ENV.datasets!), b);
  const rBar = tc.ok ? tc.value.layout!.uTube!.meanBendRadiusMm : NaN;

  it('shell side = shell + rear head − 50 × π/4 × 19.05² × (2 × (6000 − 50) + π R̄)', () => {
    const gross = 1.5 * PI + PI / 24;
    const out = (50 * (PI / 4) * 19.05 ** 2 * (2 * (6000 - 50) + PI * rBar)) / 1e9;
    close(line(r, `${EQ}:test-water:site:shell`)?.volumeM3, gross - out);
  });

  it('tube side = bonnet + channel + 50 × π/4 × 14.83² × (2 × 6000 + π R̄)', () => {
    const gross = PI / 24 + 0.125 * PI + (50 * (PI / 4) * 14.83 ** 2 * (2 * 6000 + PI * rBar)) / 1e9;
    close(line(r, `${EQ}:test-water:site:tube`)?.volumeM3, gross);
  });
});

describe('floating head (AES): the floating tubesheet displaces its whole disc on the shell side', () => {
  // Rear S: shell cover spool 500 + 2:1 head on the shell side. SPLIT-RING is not in the vendored preset, so the
  // datasheet count is used (warning) — the tubes are still weighed and placed.
  const cover = el('c4', { type: 'spool', thickness: 10, length: 500 });
  const head = el('c5', { type: 'head-ellip', thickness: 10 });
  const b = ael({
    elements: [FRONT_COVER, FRONT_CHANNEL, SHELL, cover, head],
    tema: { front: 'A', shell: 'E', rear: 'S' },
    tubesheets: [
      { type: 'stationary', thickness: 50, od: 1020 },
      { type: 'floating', thickness: 40, od: 980 },
    ],
    tieRods: undefined,
    partitionPlates: undefined,
  });
  const r = run(b);

  it('shell side = shell + cover + head − tubes (L − 50 − 40) − floating disc π/4 × 0.98² × 0.04', () => {
    // Gross 1.5π + 0.125π + π/24; tubes 100 × π/4 × 19.05² × 5910 × 10⁻⁹; disc 0.009604π.
    const gross = 1.5 * PI + 0.125 * PI + PI / 24;
    const tubes = (100 * (PI / 4) * 19.05 ** 2 * 5910) / 1e9;
    const disc = 0.009604 * PI;
    const l = line(r, `${EQ}:test-water:site:shell`)!;
    close(l.volumeM3, gross - tubes - disc);
    expect(l.basis).toContain(tubesheetLineId(EQ, 1));
    expect(l.basis).not.toContain(tubesheetLineId(EQ, 0));
  });

  it('tube side = front channel only + bores (the floating head cover inside is not modelled)', () => {
    const gross = 0.125 * PI + TUBE_GROSS - 0.25 * PI;
    close(line(r, `${EQ}:test-water:site:tube`)?.volumeM3, gross);
    expect(r.bundle?.lineIds).toContain(tubesheetLineId(EQ, 1));
  });
});

describe('horizontal kettle (AKL): flat-bottom shell side, bundle in the port shell band', () => {
  // A | port shell Ø1000 × 1000, cone Ø1000 → Ø2000 over 1000, kettle shell Ø2000 × 4000 | L channel + cover.
  // The shell side stands on one bottom line (eccentric kettle, KERNEL §6.6): levels 0 … 2000. The tubes,
  // tie rods and spacers are the AEL's (shell side 6000 long), so the displacers are TUBES_OUT + RODS + SPACERS;
  // they lie in the port shell band 0 … 1000.
  const port = el('k1', { type: 'shell', thickness: 10, length: 1000 });
  const cone = el('k2', { type: 'cone', thickness: 10, length: 1000, diameter2: 2000 });
  const kettle = el('k3', { type: 'shell', thickness: 12, length: 4000 }, 2000);
  const b = ael({
    elements: [FRONT_COVER, FRONT_CHANNEL, port, cone, kettle, REAR_CHANNEL, REAR_COVER],
    tema: { front: 'A', shell: 'K', rear: 'L' },
  });
  const DISPLACERS = TUBES_OUT + RODS + SPACERS;
  // Full: π × 0.25 × 1 + π × 1 × (0.25 + 0.5 + 1)/3 + π × 1 × 4 = (0.25 + 0.5833333 + 4)π = 4.8333333π m³.
  const FULL = (0.25 + 1.75 / 3 + 4) * PI;

  it('full shell side: gross = the upright stack, every displacer in', () => {
    const r = run(b);
    const l = line(r, `${EQ}:test-water:site:shell`)!;
    close(prim(r, `${l.id}:volume`)?.finishedKg, FULL * 1000);
    close(l.volumeM3, FULL - DISPLACERS);
    expect(diag(r, 'exchanger.shell-flat-bottom')).toMatchObject({ severity: 'info', path: 'body.elements' });
    expect(diag(r, 'geometry.stack-invalid')).toBeUndefined();
  });

  it('level 1000 (top of the port shell): port full, cone 0.25π + 4/9, kettle half; bundle fully covered', () => {
    // port π × 0.5² × 1.0 = 0.25π; cone (heads.test.ts) 0.25π + 4/9; kettle shell half of π × 1² × 4 = 2π.
    // gross = 2.5π + 4/9 = 8.2984260 m³; net = gross − displacers (all below the level).
    const r = run(b, { liquids: [{ side: 'shell', levelMm: 1000, density: 1000 }] });
    const l = line(r, `${EQ}:liquid:0`)!;
    close(l.finishedKg, (2.5 * PI + 4 / 9 - DISPLACERS) * 1000);
  });

  it('level 500: port half, cone 13π/72 − 1/18, kettle segment × 4; half of each displacer', () => {
    // port 0.125π; cone r 500 → 1000, y 500: G(1000) = F = (1e9/3)·acos(0.5) + 0 = π·1e9/9 (w = 7.5e5 = 3y²,
    //   the w terms cancel), G(500) = F = (1.25e8/3)(π/2) − 1.0416667e7 + 2.7777778e7 + 1.0416667e7
    //   = π·1.25e8/6 + 2.5e8/9 → V = 2 × (π/9 − π/48 − 0.25/9)·1e9 mm³ = (13/72)π − 1/18 m³;
    // kettle: segment r 1000 at 500 = 0.6141848493 m² × 4 m. Displacers: band 0 … 1000 → half.
    const gross = 0.125 * PI + (13 / 72) * PI - 1 / 18 + 0.6141848493 * 4;
    const r = run(b, { liquids: [{ side: 'shell', levelMm: 500, density: 1000 }] });
    close(line(r, `${EQ}:liquid:0`)?.finishedKg, (gross - 0.5 * DISPLACERS) * 1000, 1e-8);
  });

  it('bodyCompartment serves the same flat-bottom shell side', () => {
    const eq = equipment({ id: EQ, type: 'exchanger', body: b });
    const s = resolveSettings(project([eq]).settings, undefined);
    const c = bodyCompartment(eq, s, { side: 'shell' }, createDatasetResolver(ENV.datasets!))!;
    expect(c.levelRangeMm).toEqual({ min: 0, max: 2000 });
    close(c.fullVolumeM3, FULL);
    close(c.volumeAtLevelM3(1000), 2.5 * PI + 4 / 9);
  });
});

describe('vertical exchanger', () => {
  it('full volumes do not depend on the orientation', () => {
    const r = run(ael({ orientation: 'vertical' }));
    close(line(r, `${EQ}:test-water:site:shell`)?.volumeM3, SHELL_NET);
    close(line(r, `${EQ}:test-water:site:tube`)?.volumeM3, TUBE_NET);
  });
});

describe('bodyCompartment for exchangers (gross side volumes for the UI)', () => {
  const eq = equipment({ id: EQ, type: 'exchanger', body: ael() });
  const s = resolveSettings(project([eq]).settings, undefined);
  const datasets = createDatasetResolver(ENV.datasets!);

  it('shell and tube sides, before displacement', () => {
    close(bodyCompartment(eq, s, { side: 'shell' }, datasets)?.fullVolumeM3, SHELL_GROSS);
    close(bodyCompartment(eq, s, { side: 'tube' }, datasets)?.fullVolumeM3, TUBE_GROSS);
    expect(bodyCompartment(eq, s, { side: 'shell' }, datasets)?.levelRangeMm).toEqual({ min: 0, max: 1000 });
  });

  it('no side → the shell side; without datasets there is no tube side (no tube count)', () => {
    close(bodyCompartment(eq, s, {}, datasets)?.fullVolumeM3, SHELL_GROSS);
    close(bodyCompartment(eq, s, { side: 'shell' })?.fullVolumeM3, SHELL_GROSS);
    expect(bodyCompartment(eq, s, { side: 'tube' })).toBeUndefined();
  });
});
