// Tank access, M6 item 7 (docs/KERNEL.md §7, §7.4, ADR-0070, PRD §10 "Access"): the spiral stairway and its
// handrail along the helix, a ladder with cage, the roof-edge handrail, and Platforms-tab platforms hosted on the
// tank shell. Preset rows are synthetic round values (not catalogue data). Expected values are derived by hand
// in the comments.
//
// Tank 10 000 ID, three courses bottom first: h 2000 × t 10, h 2000 × t 8, h 1500 × t 6 (shell height 5500).
// Shell OD per course = ID + 2·t: 10 020 (0–2000), 10 016 (2000–4000), 10 012 (4000–5500).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HANDRAIL_PRESET,
  DEFAULT_STAIR_ANGLE_DEG,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  spiralStairGeometry,
  tankShellOdAtMm,
  type Equipment,
  type EvaluationEnvironment,
  type PlatformItem,
  type TankBody,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const preset = (name: string, columns: string[], rows: unknown[][]) => ({
  name: `preset.${name}`,
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns,
  rows,
});

const PLATFORM = preset('platform', ['key', 'kgPerM2'], [['GRATING A', 40]]);
const HANDRAIL = preset('handrail', ['key', 'kgPerM'], [[DEFAULT_HANDRAIL_PRESET, 10]]);

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([PLATFORM, HANDRAIL]).index,
};
const NO_DATASETS: EvaluationEnvironment = { materials: ENV.materials };

const EQ = uid('e0');
const P1 = uid('f1');

function body(patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 10000,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 8 },
      { height: 1500, thickness: 6 },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8 },
    roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
    windGirders: [],
    ...patch,
  };
}

function run(b: Partial<TankBody>, patch: Partial<Equipment> = {}, env = ENV) {
  const eq = equipment({ id: EQ, type: 'tank', tag: 'T-101', body: body(b), ...patch });
  return evaluateEquipment(createEvaluationContext(project([eq]), env), eq).result;
}

type Result = ReturnType<typeof run>;
const line = (r: Result, id: string) => r.lines.find((l) => l.id === id);
const prims = (r: Result, lineId: string) => r.primitives!.filter((p) => p.lineId === lineId);
const codes = (r: Result) => r.diagnostics.map((d) => d.code);

const INSULATION_50 = {
  id: uid('b1'),
  elementIds: [],
  kind: 'hot' as const,
  thickness: 50,
  density: 100,
  claddingKgPerM2: 0,
  extraPct: 0,
};

describe('tankShellOdAtMm: the course at an elevation, OD = ID + 2·t', () => {
  const b = body();
  it('bottom course 0 ≤ el < 2000 → 10 020; 2000 is the second course → 10 016; 4000–5500 → 10 012', () => {
    expect(tankShellOdAtMm(b, 0)).toBe(10020);
    expect(tankShellOdAtMm(b, 1999)).toBe(10020);
    expect(tankShellOdAtMm(b, 2000)).toBe(10016);
    expect(tankShellOdAtMm(b, 4500)).toBe(10012);
  });
  it('above the shell (roof level) → top course 10 012; below the bottom → bottom course 10 020', () => {
    expect(tankShellOdAtMm(b, 5500)).toBe(10012);
    expect(tankShellOdAtMm(b, 9000)).toBe(10012);
    expect(tankShellOdAtMm(b, -300)).toBe(10020);
  });
});

describe('spiralStairGeometry: helix √((π·D_h·turns)² + H²) (KERNEL §7)', () => {
  it('turns given: D_h 11 020, 0.25 turn, H 5500 → run 2.755π m, L = √((2.755π)² + 5.5²) = 10.2548 m', () => {
    // π × 11.020 × 0.25 = 2.755π = 8.65509 m; (8.65509)² = 74.9105; + 30.25 = 105.1605; √ = 10.25478 m
    const g = spiralStairGeometry({ helixDiameterMm: 11020, heightMm: 5500, turns: 0.25 });
    close(g.runM, 2.755 * PI);
    close(g.lengthM, Math.sqrt((2.755 * PI) ** 2 + 5.5 ** 2));
    expect(g.lengthM).toBeCloseTo(10.2548, 4);
    expect(g.turns).toBe(0.25);
    // angle = atan(5.5 / 8.65509) = atan(0.635466) = 32.43°
    expect(g.angleDeg).toBeCloseTo(32.43, 2);
    expect(g.turnsDefaulted).toBe(false);
  });

  it('no turns: the default 45° stair, L = H / sin 45° = 5.5 × √2 = 7.7782 m, turns = H / (π·D_h·tan 45°)', () => {
    // run = 5.5 / tan 45° = 5.5 m; turns = 5.5 / (π × 11.020) = 0.158866
    expect(DEFAULT_STAIR_ANGLE_DEG).toBe(45);
    const g = spiralStairGeometry({ helixDiameterMm: 11020, heightMm: 5500 });
    close(g.lengthM, 5.5 * Math.SQRT2);
    close(g.runM, 5.5);
    close(g.turns, 5.5 / (11.02 * PI));
    close(g.angleDeg, 45);
    expect(g.turnsDefaulted).toBe(true);
  });
});

describe('spiral stairway on a tank (body.stairs)', () => {
  // D_h = bottom-course OD 10 020 + 2 × clearance 100 + width 800 = 11 020 (the stair's centreline).
  // L = 10.25478 m (above). Stair 60 kg/m × L = 615.287 kg; handrail 12 kg/m × L = 123.057 kg.
  const L = Math.sqrt((2.755 * PI) ** 2 + 5.5 ** 2);
  const r = run({
    stairs: {
      type: 'spiral',
      kgPerM: 60,
      height: 5500,
      handrailKgPerM: 12,
      turns: 0.25,
      clearance: 100,
      width: 800,
    },
  });
  const id = `${EQ}:stairs`;

  it('one line `<eq>:stairs`, category platform, stair + handrail along the helix', () => {
    const l = line(r, id)!;
    expect(l.category).toBe('platform');
    expect(l.source).toBe('elements');
    expect(l.sourceId).toBe(EQ);
    expect(l.label).toBe('Spiral stairway H 5500, 0.25 turn');
    const ps = prims(r, id);
    expect(ps.map((p) => p.id)).toEqual([`${id}:stair`, `${id}:handrail`]);
    close(ps[0]!.finishedKg, 60 * L);
    close(ps[1]!.finishedKg, 12 * L);
    close(l.finishedKg, 72 * L);
    expect(l.finishedKg).toBeCloseTo(738.344, 2);
  });

  it('the basis names the helix diameter, turns, height and length so it can be recomputed', () => {
    const b = line(r, id)!.basis;
    expect(b).toContain('D_h 11020');
    expect(b).toContain('0.25 turn');
    expect(b).toContain('10.25 m');
    expect(b).toContain('60 kg/m');
  });

  it('is operating and site-hydro only, like platforms (PRD §6 rule matrix)', () => {
    const k = line(r, id)!.buckets;
    expect([k.fabrication, k.empty, k.operating, k.shopHydro, k.siteHydro]).toEqual([
      false,
      false,
      true,
      false,
      true,
    ]);
  });

  it('is no longer reported as builder-missing', () => {
    expect(r.diagnostics.filter((d) => d.path === 'body.stairs')).toEqual([]);
  });

  it('defaults: clearance 50, no width (inner stringer), handrail from preset.handrail', () => {
    // D_h = 10 020 + 2 × 50 = 10 120; run = π × 10.12 × 0.5 = 5.06π = 15.8965 m;
    // L = √(15.8965² + 5.5²) = √(252.698 + 30.25) = 16.8210 m; stair 60 × L = 1009.26; rail 10 × L = 168.21
    const a = run({ stairs: { type: 'spiral', kgPerM: 60, height: 5500, turns: 0.5 } });
    const La = Math.sqrt((5.06 * PI) ** 2 + 5.5 ** 2);
    const ps = prims(a, id);
    close(ps[0]!.finishedKg, 60 * La);
    close(ps[1]!.finishedKg, 10 * La);
    expect(line(a, id)!.finishedKg).toBeCloseTo(1177.47, 1);
    expect(line(a, id)!.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.handrail', rowId: DEFAULT_HANDRAIL_PRESET }),
    );
  });

  it('clears the shell insulation: 50 mm layer → D_h 10 220', () => {
    // run = π × 10.22 × 0.5 = 5.11π = 16.0535 m; L = √(16.0535² + 5.5²) = 16.9696 m; stair 60 × L = 1018.17
    const a = run(
      { stairs: { type: 'spiral', kgPerM: 60, height: 5500, turns: 0.5, handrailKgPerM: 0 } },
      { insulation: [INSULATION_50] },
    );
    close(line(a, id)!.finishedKg, 60 * Math.sqrt((5.11 * PI) ** 2 + 5.5 ** 2));
  });

  it('handrail 0 → stair only', () => {
    const a = run({ stairs: { type: 'spiral', kgPerM: 60, height: 5500, turns: 0.5, handrailKgPerM: 0 } });
    expect(prims(a, id).map((p) => p.id)).toEqual([`${id}:stair`]);
  });

  it('no turns: the 45° default (L = 5.5√2 = 7.778 m → 466.69 kg stair) with an info naming the default', () => {
    const a = run({ stairs: { type: 'spiral', kgPerM: 60, height: 5500, handrailKgPerM: 0 } });
    close(line(a, id)!.finishedKg, 60 * 5.5 * Math.SQRT2);
    const d = a.diagnostics.find((x) => x.code === 'tank.stairs-angle-default')!;
    expect(d.severity).toBe('info');
    expect(d.path).toBe('body.stairs.turns');
    expect(d.message).toContain('45°');
  });

  it('a missing handrail preset is the dataset diagnostic; the stair still counts', () => {
    const a = run({ stairs: { type: 'spiral', kgPerM: 60, height: 5500, turns: 0.5 } }, {}, NO_DATASETS);
    expect(prims(a, id).map((p) => p.id)).toEqual([`${id}:stair`]);
    expect(a.diagnostics.some((d) => d.path === 'body.stairs.handrailKgPerM')).toBe(true);
  });
});

describe('ladder on a tank (body.stairs type ladder)', () => {
  // ladder 6.0 m × 15 kg/m = 90 kg; cage 6.0 m × 8 kg/m = 48 kg; Σ 138 kg
  const id = `${EQ}:stairs`;

  it('ladder height × kg/m + cage height × kg/m', () => {
    const r = run({ stairs: { type: 'ladder', kgPerM: 15, height: 6000, cageKgPerM: 8 } });
    const l = line(r, id)!;
    expect(l.label).toBe('Ladder H 6000 with cage');
    expect(l.category).toBe('platform');
    expect(prims(r, id).map((p) => p.id)).toEqual([`${id}:ladder`, `${id}:cage`]);
    close(l.finishedKg, 138);
    expect(codes(r)).not.toContain('tank.stairs-ignored');
  });

  it('without a cage: 90 kg; spiral-only fields are ignored with an info', () => {
    const r = run({ stairs: { type: 'ladder', kgPerM: 15, height: 6000, handrailKgPerM: 10, turns: 0.5 } });
    const l = line(r, id)!;
    expect(l.label).toBe('Ladder H 6000');
    close(l.finishedKg, 90);
    const d = r.diagnostics.find((x) => x.code === 'tank.stairs-ignored')!;
    expect(d.severity).toBe('info');
    expect(d.message).toContain('handrailKgPerM');
    expect(d.message).toContain('turns');
  });
});

describe('roof-edge handrail (body.roofHandrail)', () => {
  const id = `${EQ}:roof-handrail`;

  it('360° at the top-course OD: π × 10.012 m × 12 kg/m = 120.144π kg', () => {
    const r = run({ roofHandrail: { spanDeg: 360, kgPerM: 12 } });
    const l = line(r, id)!;
    expect(l.category).toBe('platform');
    expect(l.source).toBe('elements');
    expect(l.label).toBe('Roof handrail 360°');
    close(l.finishedKg, 120.144 * PI);
    expect(l.basis).toContain('10012');
  });

  it('90° with the preset rate: 0.25 × π × 10.012 = 2.503π m × 10 kg/m = 25.03π kg', () => {
    const r = run({ roofHandrail: { spanDeg: 90 } });
    close(line(r, id)!.finishedKg, 25.03 * PI);
    expect(line(r, id)!.provenance).toContainEqual(expect.objectContaining({ source: 'preset.handrail' }));
  });

  it('rate 0 → no line', () => {
    expect(line(run({ roofHandrail: { spanDeg: 360, kgPerM: 0 } }), id)).toBeUndefined();
  });
});

describe('Platforms-tab platforms on a tank are hosted on the course at their elevation', () => {
  const platform = (patch: Partial<PlatformItem> = {}): PlatformItem => ({
    id: P1,
    elevation: 5500,
    spanDeg: 90,
    width: 1000,
    presetId: 'GRATING A',
    clearance: 100,
    ...patch,
  });
  const pid = `${P1}:platform`;

  it('top landing at EL 5500 (top course OD 10 012): grating 112.12π + handrail 30.53π = 142.65π kg', () => {
    // D_in = 10 012 + 2 × 100 = 10 212; D_out = 10 212 + 2 × 1000 = 12 212
    // grating 90/360 × π/4 × (12.212² − 10.212²) = 0.0625π × (2 × 22.424) = 2.803π m² × 40 = 112.12π
    // handrail 0.25 × π × 12.212 = 3.053π m × 10 = 30.53π
    const r = run({}, { platforms: [platform()] });
    expect(codes(r)).not.toContain('platform.shell-missing');
    const l = line(r, pid)!;
    expect(l.source).toBe('platforms');
    close(l.finishedKg, 142.65 * PI);
    expect(l.basis).toContain('(12212² − 10212²)');
  });

  it('EL 1000 sits on the bottom course (OD 10 020): 112.2π + 30.55π = 142.75π kg', () => {
    // D_in 10 220, D_out 12 220: grating 0.0625π × 2 × 22.44 = 2.805π × 40 = 112.2π; rail 0.25π × 12.22 × 10
    const r = run({}, { platforms: [platform({ elevation: 1000 })] });
    close(line(r, pid)!.finishedKg, 142.75 * PI);
  });

  it('clears the tank insulation and carries a ladder: 50 mm → D_in 10 312, D_out 12 312', () => {
    // grating 0.0625π × 2 × 22.624 = 2.828π m² × 40 = 113.12π; rail 0.25π × 12.312 × 10 = 30.78π;
    // ladder 5.5 m × 15 = 82.5 kg
    const r = run(
      {},
      {
        insulation: [INSULATION_50],
        platforms: [platform({ ladder: { height: 5500, kgPerM: 15 } })],
      },
    );
    close(line(r, pid)!.finishedKg, 143.9 * PI + 82.5);
  });
});
