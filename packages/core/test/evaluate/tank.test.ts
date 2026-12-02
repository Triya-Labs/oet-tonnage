// Tank builder, M6 item 1 (docs/KERNEL.md §7, ADR-0066): shell courses as plate lines with plate count and
// ordered weight, and the tank's liquid compartment (a vertical cylinder of the inside diameter up to the top
// of the shell). Expected values are derived by hand in the comments; carbon steel ρ 7850 kg/m³, SA-240 316L
// ρ 8000 kg/m³ (materials fixture).
import { describe, expect, it } from 'vitest';
import {
  EquipmentResultSchema,
  DEFAULT_BUILDERS,
  bodyCompartment,
  coursePlateCount,
  createEvaluationContext,
  evaluateEquipment,
  tankBodyBuilder,
  tankCompartment,
  tankCourses,
  type Equipment,
  type EvaluationEnvironment,
  type TankBody,
} from '../../src/index';
import { equipment, project, settings, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
};

const EQ = uid('e0');
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

/**
 * Tank 10 000 ID, plates 8000 long, three courses (bottom first):
 *
 * Course 1, h 2000, t 10 (CS): Dm = 10 000 + 10 = 10 010; π·Dm = 31 447.3 mm → 31 447.3 / 8000 = 3.93 → 4 plates.
 *   A = π × 10.010 × 2.000 = 20.02π m²; V = 20.02π × 0.010 = 0.2002π m³; m = 0.2002π × 7850 = 1571.57π kg.
 *   Ordered = 4 × 8.000 × 2.000 × 0.010 = 0.64 m³ × 7850 = 5024 kg.
 * Course 2, h 2000, t 8 (CS): Dm 10 008; π·Dm = 31 441.1 → 4 plates. A = 20.016π; V = 0.160128π;
 *   m = 0.160128π × 7850 = 1257.0048π kg. Ordered 4 × 8 × 2 × 0.008 = 0.512 m³ × 7850 = 4019.2 kg.
 * Course 3, h 1500, t 6 (SA-240 316L, ρ 8000): Dm 10 006; π·Dm = 31 434.8 → 4 plates. A = π × 10.006 × 1.5 =
 *   15.009π; V = 0.090054π; m = 0.090054π × 8000 = 720.432π kg. Ordered 4 × 8 × 1.5 × 0.006 = 0.288 m³ × 8000
 *   = 2304 kg.
 * Shell height H = 2000 + 2000 + 1500 = 5500. Inside volume π/4 × 10² × 5.5 = 137.5π m³ (25π m³ per metre).
 */
function body(patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 10000,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 8 },
      { height: 1500, thickness: 6, materialSpecId: 'sa-240-316l' },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8 },
    roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
    windGirders: [],
    ...patch,
  };
}

function tank(patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: EQ,
    type: 'tank',
    tag: 'T-101',
    body: body(),
    hydrotest: { shopFill: 'none', siteFill: 'full' },
    liquids: [{ levelMm: 3000, density: 900 }],
    ...patch,
  });
}

function run(eq: Equipment) {
  const ctx = createEvaluationContext(project([eq]), ENV);
  return evaluateEquipment(ctx, eq).result;
}

describe('coursePlateCount: ceil(π·(D + t) / plate length) (KERNEL §7)', () => {
  it('π × 10 010 = 31 447.3 mm / 8000 = 3.93 → 4', () => {
    expect(coursePlateCount(10010, 8000)).toBe(4);
  });

  it('rounds up, never to nearest: π × 25 460 = 79 985.8 mm / 8000 = 9.998 → 10; / 10 000 = 7.999 → 8', () => {
    expect(coursePlateCount(25460, 8000)).toBe(10);
    expect(coursePlateCount(25460, 10000)).toBe(8);
  });

  it('π × 6010 = 18 881.0 / 6000 = 3.147 → 4 (just over a whole plate still orders one more)', () => {
    expect(coursePlateCount(6010, 6000)).toBe(4);
  });

  it('a shop tank smaller than one plate needs 1 plate: π × 1006 = 3160.4 / 6000 → 1', () => {
    expect(coursePlateCount(1006, 6000)).toBe(1);
  });

  it('an exact multiple does not order an extra plate for floating-point noise: π × 1000 / (π × 250) = 4', () => {
    expect(coursePlateCount(1000, 250 * PI)).toBe(4);
  });

  it('non-positive or non-finite inputs → 0 plates', () => {
    expect(coursePlateCount(10000, 0)).toBe(0);
    expect(coursePlateCount(0, 8000)).toBe(0);
    expect(coursePlateCount(Number.NaN, 8000)).toBe(0);
  });
});

describe('tankCourses: per-course geometry for the course table and the BOM', () => {
  const cs = tankCourses(body());

  it('elevations stack from the bottom: 0–2000, 2000–4000, 4000–5500', () => {
    expect(cs.map((c) => [c.bottomMm, c.topMm])).toEqual([
      [0, 2000],
      [2000, 4000],
      [4000, 5500],
    ]);
  });

  it('course 1: Dm 10 010, π·Dm 31 447.3 mm, 4 plates, A 20.02π m², V 0.2002π m³, ordered 0.64 m³', () => {
    const c = cs[0]!;
    expect(c.index).toBe(0);
    expect(c.meanDiameterMm).toBe(10010);
    close(c.circumferenceMm, 10010 * PI);
    expect(c.plateCount).toBe(4);
    close(c.areaM2, 20.02 * PI);
    close(c.volumeM3, 0.2002 * PI);
    close(c.orderedVolumeM3, 0.64);
    close(c.orderedAreaM2, 64);
  });

  it('course 3: 4 plates, A 15.009π m², V 0.090054π m³, ordered 4 × 8 × 1.5 × 0.006 = 0.288 m³', () => {
    const c = cs[2]!;
    expect(c.plateCount).toBe(4);
    close(c.areaM2, 15.009 * PI);
    close(c.volumeM3, 0.090054 * PI);
    close(c.orderedVolumeM3, 0.288);
  });
});

describe('tankCompartment: vertical cylinder of the inside diameter, 0 … top of shell', () => {
  const c = tankCompartment(body());

  it('full = π/4 × 10² × 5.5 = 137.5π m³; levels 0 … 5500', () => {
    close(c.fullVolumeM3, 137.5 * PI);
    expect(c.levelRangeMm).toEqual({ min: 0, max: 5500 });
  });

  it('at 3000 mm: π/4 × 10² × 3 = 75π m³; at 0: 0', () => {
    close(c.volumeAtLevelM3(3000), 75 * PI);
    expect(c.volumeAtLevelM3(0)).toBe(0);
  });
});

describe('tank body builder: courses and liquids through evaluateEquipment', () => {
  const result = run(tank());
  const course = (i: number) => result.lines.find((l) => l.id === `${EQ}:course:${i}`)!;

  it('is the default body builder for tank bodies (the element-stack builder hands tanks over)', () => {
    // The course and liquid builders read no dataset; a resolver is not needed here.
    const ctx = { equipment: tank(), settings: settings(), datasets: undefined as never };
    const ids = (o: ReturnType<typeof tankBodyBuilder>) =>
      o.items.map((i) => ('line' in i ? i.line.id : i.part.id));
    expect(ids(DEFAULT_BUILDERS.body!(ctx))).toEqual(ids(tankBodyBuilder(ctx)));
    expect(ids(tankBodyBuilder(ctx))).toEqual([
      `${EQ}:course:0`,
      `${EQ}:course:1`,
      `${EQ}:course:2`,
      `${EQ}:bottom:sketch`,
      `${EQ}:roof:plate`,
    ]);
  });

  it('one pressure line per course, bottom first, then the tank bottom, the roof, the liquid and the site test', () => {
    expect(result.lines.map((l) => l.id)).toEqual([
      `${EQ}:course:0`,
      `${EQ}:course:1`,
      `${EQ}:course:2`,
      `${EQ}:bottom:sketch`,
      `${EQ}:roof:plate`,
      `${EQ}:liquid:0`,
      `${EQ}:test-water:site`,
    ]);
    for (const i of [0, 1, 2]) {
      expect(course(i).category).toBe('pressure');
      expect(course(i).source).toBe('elements');
      expect(course(i).sourceId).toBe(EQ);
    }
    expect(course(0).label).toBe('Shell course 1');
    expect(course(2).label).toBe('Shell course 3');
  });

  it('course 1: 0.2002π m³ × 7850 = 1571.57π kg finished; ordered 4 plates 0.64 m³ × 7850 = 5024 kg', () => {
    close(course(0).finishedKg, 1571.57 * PI);
    close(course(0).areaM2, 20.02 * PI);
    close(course(0).volumeM3, 0.2002 * PI);
    close(course(0).orderedKg, 5024);
  });

  it('course 2: 1257.0048π kg; ordered 4019.2 kg', () => {
    close(course(1).finishedKg, 1257.0048 * PI);
    close(course(1).orderedKg, 4019.2);
  });

  it('course 3 in its own material (316L, ρ 8000): 720.432π kg; ordered 0.288 × 8000 = 2304 kg', () => {
    close(course(2).finishedKg, 720.432 * PI);
    close(course(2).orderedKg, 2304);
    const p = result.primitives!.find((x) => x.lineId === `${EQ}:course:2`)!;
    expect(p.material?.specId).toBe('sa-240-316l');
    const p0 = result.primitives!.find((x) => x.lineId === `${EQ}:course:0`)!;
    expect(p0.material).toEqual({
      specId: 'sa-516-70',
      specName: 'SA-516 Gr.70',
      familyId: 'cs',
      form: 'plate',
    });
  });

  it('the basis lets a checker redo the numbers: dimensions, Dm, perimeter, plates and the ordered mass', () => {
    const b = course(0).basis;
    expect(b).toContain('course 1');
    expect(b).toContain('ID 10000');
    expect(b).toContain('h 2000');
    expect(b).toContain('t 10');
    expect(b).toContain('Dm 10010');
    expect(b).toContain('4 plates × 8000');
    expect(b).toContain('SA-516 Gr.70');
    expect(b).toContain('ordered');
  });

  /**
   * Bottom (ADR-0067): sketch t 8 over Db = 10 000 + 2 × 10 + 2 × 50 = 10 120, lap 0 (fixture settings):
   * π/4 × 10.12² × 0.008 = 0.2048288π m³ × 7850 = 1607.90608π kg.
   * Roof (ADR-0071): self-supported cone 1:16, t 6, over Dr = 10 000 + 2 × 6 (top course) = 10 012, Rr 5.006 m,
   * lap 0: area π·Rr²·√(1 + 1/256) = 25.060036π·√257/16 m²; × 0.006 × 7850 = 47.1 →
   * 25.060036 × 47.1 / 16 = 73.770480975 → 73.770480975·√257·π kg ≈ 3715.4 kg.
   */
  it('fabrication = Σ courses + bottom + roof = (1571.57 + 1257.0048 + 720.432 + 1607.90608 + 73.770480975·√257)π kg', () => {
    close(
      result.weights.fabrication.modelled,
      (1571.57 + 1257.0048 + 720.432 + 1607.90608 + 73.770480975 * Math.sqrt(257)) * PI,
    );
  });

  it('operating liquid at 3000 mm: 75π m³ × 900 = 67 500π kg', () => {
    const l = result.lines.find((x) => x.id === `${EQ}:liquid:0`)!;
    close(l.volumeM3, 75 * PI);
    close(l.finishedKg, 67500 * PI);
  });

  it('site hydrotest to the top of the shell: 137.5π m³ × 1000 = 137 500π kg; no shop test line', () => {
    const w = result.lines.find((x) => x.id === `${EQ}:test-water:site`)!;
    close(w.finishedKg, 137500 * PI);
    expect(result.lines.some((x) => x.id === `${EQ}:test-water:shop`)).toBe(false);
  });

  it('site test to a stated level 4000 mm: 100π m³ × 1000 = 100 000π kg', () => {
    const r = run(tank({ hydrotest: { shopFill: 'none', siteFill: 'level', levelMm: 4000 } }));
    close(r.lines.find((x) => x.id === `${EQ}:test-water:site`)!.finishedKg, 100000 * PI);
  });

  it('liquid at 50 % of 0 … 5500 = 2750 mm: 68.75π m³', () => {
    const r = run(tank({ liquids: [{ levelPct: 0.5, density: 1000 }] }));
    close(r.lines.find((x) => x.id === `${EQ}:liquid:0`)!.volumeM3, 68.75 * PI);
  });

  it('no volume-missing; the areas later M6 items build are reported as not evaluated yet', () => {
    expect(codes(result.diagnostics)).not.toContain('evaluate.volume-missing');
    const missing = result.diagnostics.filter((d) => d.code === 'evaluate.builder-missing');
    expect(missing.map((d) => d.path)).toEqual([]);
    for (const d of missing) {
      expect(d.severity).toBe('warning');
      expect(d.sourceId).toBe(EQ);
    }
  });

  it('built areas are not reported (bottom stiffeners, curb angle, wind girders, stairs, roof)', () => {
    const r = run(
      tank({
        body: body({
          bottom: { type: 'flat', sketchThickness: 8, stiffeners: { sectionId: 'ISMC 100', spacing: 1000 } },
          curbAngle: { sectionId: 'ISA 65x65x6' },
          windGirders: [{ elevation: 5000, sectionId: 'ISA 100x100x8' }],
          stairs: { type: 'spiral', kgPerM: 60, height: 5500 },
        }),
      }),
    );
    const missing = r.diagnostics.filter((d) => d.code === 'evaluate.builder-missing');
    expect(missing.map((d) => d.path)).toEqual([]);
  });

  it('the result validates against EquipmentResultSchema', () => {
    expect(EquipmentResultSchema.safeParse(result).success).toBe(true);
  });

  it('is deterministic: two evaluations are deep-equal', () => {
    expect(run(tank())).toEqual(result);
  });
});

describe('bodyCompartment serves tanks for the Tank tab', () => {
  it('whole tank: 137.5π m³, 0 … 5500; tube side and per-element queries have none', () => {
    const c = bodyCompartment(tank(), settings())!;
    close(c.fullVolumeM3, 137.5 * PI);
    expect(c.levelRangeMm).toEqual({ min: 0, max: 5500 });
    expect(bodyCompartment(tank(), settings(), { side: 'tube' })).toBeUndefined();
    expect(bodyCompartment(tank(), settings(), { elementId: uid('e9') })).toBeUndefined();
  });
});
