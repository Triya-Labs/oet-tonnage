// Tank access, M6 item 7 (docs/KERNEL.md §7, §7.4, ADR-0070, PRD §10 "Access"): the spiral stairway (stringers,
// treads and handrails along the helices, or a lump kg/m), a ladder with cage, the roof-edge handrail, and
// Platforms-tab platforms hosted on the tank shell. Preset, rules and section rows are SYNTHETIC round values
// (not catalogue data). Expected values are derived by hand in the comments.
//
// Tank 10 000 ID, three courses bottom first: h 2000 × t 10, h 2000 × t 8, h 1500 × t 6 (shell height 5500).
// Shell OD per course = ID + 2·t: 10 020 (0–2000), 10 016 (2000–4000), 10 012 (4000–5500).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CAGE_PRESET,
  DEFAULT_HANDRAIL_PRESET,
  DEFAULT_LADDER_PRESET,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  spiralStairGeometry,
  spiralStairTreads,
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
const LADDER = preset(
  'ladder',
  ['key', 'kgPerM'],
  [
    [DEFAULT_LADDER_PRESET, 14],
    [DEFAULT_CAGE_PRESET, 18],
  ],
);
/** Synthetic stair rules (the keys `rules.tank` uses): width 800, rise 200, tread 250, inner rail beyond 200. */
const RULES = {
  name: 'rules.tank',
  version: '0.1.0',
  kind: 'transcribed',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['key', 'value', 'unit'],
  rows: [
    ['STAIR WIDTH', 800, 'mm'],
    ['STAIR TREAD WIDTH', 250, 'mm'],
    ['STAIR RISE', 200, 'mm'],
    ['STAIR INNER HANDRAIL CLEARANCE', 200, 'mm'],
  ],
};
/** Synthetic stringer section: TC 150 = 16 kg/m. */
const SECTIONS = {
  name: 'section.test',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['designation', 'kgPerM'],
  rows: [['TC 150', 16]],
};

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([PLATFORM, HANDRAIL, LADDER, RULES, SECTIONS]).index,
};
const NO_DATASETS: EvaluationEnvironment = { materials: ENV.materials };
const PRESETS_ONLY: EvaluationEnvironment = {
  materials: ENV.materials,
  datasets: buildDatasetIndex([PLATFORM, HANDRAIL, LADDER, SECTIONS]).index,
};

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

describe('spiralStairGeometry: helices √((π·D·turns)² + H²) at the inner, centre and outer diameter (KERNEL §7)', () => {
  it('turns given: D_i 10 220, width 800 → D_c 11 020, D_o 11 820; 0.25 turn, H 5500', () => {
    // centre run π × 11.020 × 0.25 = 2.755π = 8.65509 m; L_c = √(8.65509² + 5.5²) = √(74.9105 + 30.25) = 10.25478 m
    // inner run 2.555π = 8.02677 m; L_i = √(64.4290 + 30.25) = 9.73032 m
    // outer run 2.955π = 9.28341 m; L_o = √(86.1817 + 30.25) = 10.79035 m
    const g = spiralStairGeometry({ innerDiameterMm: 10220, widthMm: 800, heightMm: 5500, turns: 0.25 })!;
    expect([g.innerDiameterMm, g.centreDiameterMm, g.outerDiameterMm]).toEqual([10220, 11020, 11820]);
    close(g.centreM, Math.sqrt((2.755 * PI) ** 2 + 5.5 ** 2));
    close(g.innerM, Math.sqrt((2.555 * PI) ** 2 + 5.5 ** 2));
    close(g.outerM, Math.sqrt((2.955 * PI) ** 2 + 5.5 ** 2));
    expect(g.centreM).toBeCloseTo(10.2548, 4);
    expect(g.turns).toBe(0.25);
    expect(g.turnsFromRiseTread).toBe(false);
    // angle on the centreline = atan(5.5 / 8.65509) = atan(0.635466) = 32.43°
    expect(g.angleDeg).toBeCloseTo(32.43, 2);
  });

  it('no turns: the centreline climbs at rise/tread 200/250 → run = 5.5 × 250/200 = 6.875 m', () => {
    // D_i 10 120, width 800 → D_c 10 920, D_o 11 720. turns = 6.875 / (π × 10.92) = 0.200401
    // L_c = √(6.875² + 5.5²) = √(47.265625 + 30.25) = √77.515625 = 8.80430 m; angle atan(200/250) = 38.66°
    // runs scale with D: inner 6.875 × 10.12/10.92 = 6.37134 → L_i = 8.41688; outer 6.875 × 11.72/10.92 = 7.37866
    //   → L_o = 9.20297 m
    const g = spiralStairGeometry({
      innerDiameterMm: 10120,
      widthMm: 800,
      heightMm: 5500,
      riseMm: 200,
      treadMm: 250,
    })!;
    close(g.centreM, Math.sqrt(77.515625));
    close(g.turns, 6.875 / (10.92 * PI));
    close(g.innerM, Math.hypot((6.875 * 10.12) / 10.92, 5.5));
    close(g.outerM, Math.hypot((6.875 * 11.72) / 10.92, 5.5));
    expect(g.innerM).toBeCloseTo(8.41688, 5);
    expect(g.outerM).toBeCloseTo(9.20297, 5);
    expect(g.angleDeg).toBeCloseTo(38.66, 2);
    expect(g.turnsFromRiseTread).toBe(true);
  });

  it('neither turns nor rise and tread → undefined', () => {
    expect(spiralStairGeometry({ innerDiameterMm: 10120, widthMm: 800, heightMm: 5500 })).toBeUndefined();
  });

  it('treads = risers − 1, risers = ceil(H / rise): 5500 / 200 = 27.5 → 28 risers, 27 treads; 6000 / 200 → 29', () => {
    expect(spiralStairTreads(5500, 200)).toBe(27);
    expect(spiralStairTreads(6000, 200)).toBe(29);
    expect(spiralStairTreads(150, 200)).toBe(0);
  });
});

describe('spiral stairway from its geometry (body.stairs, no kg/m): stringers, treads, handrails', () => {
  const id = `${EQ}:stairs`;
  // Defaults: clearance 50, width 800 (rules STAIR WIDTH), turns from rise 200 / tread 250.
  // D_i = 10 020 + 2 × 50 = 10 120; D_c 10 920; D_o 11 720 → L_i 8.41688, L_c 8.80430, L_o 9.20297 m (above).
  // stringers TC 150 at 16 kg/m: 16 × 8.41688 = 134.670 kg (inner), 16 × 9.20297 = 147.248 kg (outer)
  // treads 27 × 0.800 × 0.250 = 5.4 m² × 40 kg/m² = 216 kg
  // handrail outer only (clearance 50 ≤ 200): 9.20297 m × 10 kg/m = 92.030 kg
  // line 134.670 + 147.248 + 216 + 92.030 = 589.947 kg
  const Li = Math.hypot((6.875 * 10.12) / 10.92, 5.5);
  const Lo = Math.hypot((6.875 * 11.72) / 10.92, 5.5);
  const r = run({ stairs: { type: 'spiral', height: 5500, stringerSectionId: 'TC 150', treadKgPerM2: 40 } });

  it('stringer pair, treads and the outer handrail; 589.95 kg; category platform', () => {
    const l = line(r, id)!;
    expect(l.category).toBe('platform');
    expect(l.source).toBe('elements');
    expect(l.sourceId).toBe(EQ);
    expect(l.label).toBe('Spiral stairway H 5500, 0.2004 turn');
    const ps = prims(r, id);
    expect(ps.map((p) => p.id)).toEqual([
      `${id}:stringer-inner`,
      `${id}:stringer-outer`,
      `${id}:treads`,
      `${id}:handrail`,
    ]);
    close(ps[0]!.finishedKg, 16 * Li);
    close(ps[1]!.finishedKg, 16 * Lo);
    close(ps[2]!.finishedKg, 216);
    close(ps[2]!.areaM2, 5.4);
    close(ps[3]!.finishedKg, 10 * Lo);
    expect(l.finishedKg).toBeCloseTo(589.947, 2);
  });

  it('the rules it used travel as provenance; turns from rise/tread is an info', () => {
    const l = line(r, id)!;
    for (const k of ['STAIR WIDTH', 'STAIR RISE', 'STAIR TREAD WIDTH', 'STAIR INNER HANDRAIL CLEARANCE'])
      expect(l.provenance).toContainEqual(expect.objectContaining({ source: 'rules.tank', rowId: k }));
    const d = r.diagnostics.find((x) => x.code === 'tank.stairs-turns-from-rise')!;
    expect(d.severity).toBe('info');
    expect(d.path).toBe('body.stairs.turns');
    expect(d.message).toContain('38.66°');
  });

  it('the basis names the helix diameters, turns and lengths', () => {
    const b = line(r, id)!.basis;
    expect(b).toContain('D 10120');
    expect(b).toContain('D 11720');
    expect(b).toContain('27 treads × 800 × 250');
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

  it('clearance 300 > 200 adds the shell-side handrail; tread rate from preset.platform', () => {
    // D_i = 10 020 + 600 = 10 620, D_c 11 420, D_o 12 220; 0.25 turn:
    // L_i = √((π × 10.62 × 0.25)² + 5.5²) = 9.99105; L_o = √((π × 12.22 × 0.25)² + 5.5²) = 11.06179 m
    // stringers 16 × (9.99105 + 11.06179) = 336.845; treads 216; rails 10 × (11.06179 + 9.99105) = 210.528
    const a = run({
      stairs: {
        type: 'spiral',
        height: 5500,
        turns: 0.25,
        clearance: 300,
        stringerSectionId: 'TC 150',
        treadPresetId: 'GRATING A',
      },
    });
    const li = Math.hypot(PI * 10.62 * 0.25, 5.5);
    const lo = Math.hypot(PI * 12.22 * 0.25, 5.5);
    const ps = prims(a, id);
    expect(ps.map((p) => p.id.slice(id.length))).toEqual([
      ':stringer-inner',
      ':stringer-outer',
      ':treads',
      ':handrail',
      ':handrail-inner',
    ]);
    close(ps[3]!.finishedKg, 10 * lo);
    close(ps[4]!.finishedKg, 10 * li);
    close(line(a, id)!.finishedKg, 26 * (li + lo) + 216);
    expect(line(a, id)!.finishedKg).toBeCloseTo(763.374, 2);
    expect(line(a, id)!.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.platform', rowId: 'GRATING A' }),
    );
    expect(codes(a)).not.toContain('tank.stairs-turns-from-rise');
  });

  it('no stringer section or tread rate → warnings; the handrail still counts', () => {
    const a = run({ stairs: { type: 'spiral', height: 5500 } });
    expect(prims(a, id).map((p) => p.id)).toEqual([`${id}:handrail`]);
    const w = a.diagnostics.filter((d) => d.severity === 'warning').map((d) => [d.code, d.path]);
    expect(w).toContainEqual(['tank.stairs-stringer-missing', 'body.stairs.stringerSectionId']);
    expect(w).toContainEqual(['tank.stairs-tread-missing', 'body.stairs.treadKgPerM2']);
  });

  it('clears the shell insulation: 50 mm layer → D_i 10 220', () => {
    // D_i 10 220, width 800 → D_o 11 820; 0.25 turn: L_o = √((2.955π)² + 5.5²) = 10.79035 m × 10 = 107.90 kg
    const a = run({ stairs: { type: 'spiral', height: 5500, turns: 0.25 } }, { insulation: [INSULATION_50] });
    close(prims(a, id).find((p) => p.id === `${id}:handrail`)!.finishedKg, 10 * Math.hypot(2.955 * PI, 5.5));
  });

  it('without the rules dataset and without turns there is no helix: no line, the dataset diagnostics', () => {
    const a = run(
      { stairs: { type: 'spiral', height: 5500, stringerSectionId: 'TC 150' } },
      {},
      PRESETS_ONLY,
    );
    expect(line(a, id)).toBeUndefined();
    expect(a.diagnostics.some((d) => d.path === 'body.stairs.turns' && d.severity === 'error')).toBe(true);
  });
});

describe('spiral stairway with a lump kg/m along the centreline helix', () => {
  const id = `${EQ}:stairs`;

  it('60 kg/m × L_c + handrail 12 kg/m × L_o (outer edge)', () => {
    // D_i = 10 020 + 2 × 100 = 10 220; width 800 → D_c 11 020, D_o 11 820; 0.25 turn (above):
    // stair 60 × 10.25478 = 615.287 kg; handrail 12 × 10.79035 = 129.484 kg; Σ 744.771 kg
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
    const ps = prims(r, id);
    expect(ps.map((p) => p.id)).toEqual([`${id}:stair`, `${id}:handrail`]);
    close(ps[0]!.finishedKg, 60 * Math.hypot(2.755 * PI, 5.5));
    close(ps[1]!.finishedKg, 12 * Math.hypot(2.955 * PI, 5.5));
    expect(line(r, id)!.finishedKg).toBeCloseTo(744.771, 2);
    expect(line(r, id)!.label).toBe('Spiral stairway H 5500, 0.25 turn');
    expect(line(r, id)!.basis).toContain('D 11020');
    expect(r.diagnostics.filter((d) => d.path === 'body.stairs')).toEqual([]);
  });

  it('handrail 0 → stair only; stringer and tread inputs are not used with a lump rate', () => {
    const r = run({
      stairs: { type: 'spiral', kgPerM: 60, height: 5500, turns: 0.5, handrailKgPerM: 0, treadKgPerM2: 40 },
    });
    expect(prims(r, id).map((p) => p.id)).toEqual([`${id}:stair`]);
    const d = r.diagnostics.find((x) => x.code === 'tank.stairs-ignored')!;
    expect(d.message).toContain('treadKgPerM2');
  });
});

describe('ladder on a tank (body.stairs type ladder)', () => {
  const id = `${EQ}:stairs`;

  it('entered rates: ladder 6.0 m × 15 = 90 kg; cage 6.0 m × 8 = 48 kg; Σ 138 kg', () => {
    const r = run({ stairs: { type: 'ladder', kgPerM: 15, height: 6000, cageKgPerM: 8 } });
    const l = line(r, id)!;
    expect(l.label).toBe('Ladder H 6000 with cage');
    expect(l.category).toBe('platform');
    expect(prims(r, id).map((p) => p.id)).toEqual([`${id}:ladder`, `${id}:cage`]);
    close(l.finishedKg, 138);
    expect(codes(r)).not.toContain('tank.stairs-ignored');
  });

  it('preset defaults: ladder 6.0 m × 14 = 84 kg; cage: true → 6.0 m × 18 = 108 kg; Σ 192 kg', () => {
    const r = run({ stairs: { type: 'ladder', height: 6000, cage: true } });
    const l = line(r, id)!;
    close(l.finishedKg, 192);
    expect(l.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.ladder', rowId: DEFAULT_LADDER_PRESET }),
    );
    expect(l.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.ladder', rowId: DEFAULT_CAGE_PRESET }),
    );
  });

  it('without a cage: 84 kg; spiral-only fields are ignored with an info', () => {
    const r = run({ stairs: { type: 'ladder', height: 6000, handrailKgPerM: 10, turns: 0.5 } });
    const l = line(r, id)!;
    expect(l.label).toBe('Ladder H 6000');
    close(l.finishedKg, 84);
    const d = r.diagnostics.find((x) => x.code === 'tank.stairs-ignored')!;
    expect(d.severity).toBe('info');
    expect(d.message).toContain('handrailKgPerM');
    expect(d.message).toContain('turns');
  });

  it('no preset.ladder and no rate → the dataset diagnostic on kgPerM, no line', () => {
    const r = run({ stairs: { type: 'ladder', height: 6000 } }, {}, NO_DATASETS);
    expect(line(r, id)).toBeUndefined();
    expect(r.diagnostics.some((d) => d.path === 'body.stairs.kgPerM')).toBe(true);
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

  it('a platform ladder takes the preset rates: 5.5 m × 14 = 77 kg + cage 5.5 m × 18 = 99 kg', () => {
    // grating 112.12π + handrail 30.53π (top landing above) + 77 + 99
    const r = run({}, { platforms: [platform({ ladder: { height: 5500, cage: true } })] });
    close(line(r, pid)!.finishedKg, 142.65 * PI + 176);
    expect(line(r, pid)!.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.ladder', rowId: DEFAULT_CAGE_PRESET }),
    );
  });
});
