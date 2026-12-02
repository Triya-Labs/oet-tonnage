// Tank liquids and hydrotest, M6 item 9 (docs/KERNEL.md §7.7, §8.1, PRD §10 liquid row, ADR-0075): the roof space
// over the top of the shell, the tank compartment (full = top of the shell, a stated level may rise into the roof
// space), displacement by items in the tank and the bucket rule for a field-erected tank. Expected values are
// derived by hand in the comments; carbon steel ρ 7850 kg/m³, SA-240 316L ρ 8000 kg/m³ (materials fixture).
import { describe, expect, it } from 'vitest';
import {
  bodyCompartment,
  createEvaluationContext,
  evaluateEquipment,
  tankCompartment,
  tankRoofSpace,
  type Builder,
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

const EQ = uid('e0');
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

/**
 * The tank of tank.test.ts: ID 10 000 (a = 5000), courses 2000 t10 / 2000 t8 / 1500 t6, H = 5500; shell volume
 * π/4 × 10² × 5.5 = 137.5π m³ (25π m³ per metre). The roof edge is over the outside of the top course:
 * Rr = 5000 + 6 = 5006.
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

const DOME: TankBody['roof'] = { type: 'dome', thickness: 6, domeRadius: 10012 };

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

/**
 * Two items in the tank, from a stand-in piping builder (the tank piping list is M6 item 8), both solid carbon
 * steel volumes flagged installed during test:
 * - `coil`: 0.03 m³ (235.5 kg) spanning 500 … 1500 mm, site-fitted;
 * - `dip`: 0.04 m³ (314 kg) spanning 5000 … 6000 mm (a dip pipe from a roof nozzle, half of it above the shell top).
 */
const COIL = uid('c1');
const DIP = uid('c2');
const insideItems: Builder = () => ({
  diagnostics: [],
  items: [
    {
      line: {
        id: `${COIL}:coil`,
        source: 'piping',
        sourceId: COIL,
        label: 'Heating coil',
        category: 'coil',
        primitives: [
          { id: `${COIL}:coil:v`, kind: 'volume', params: { volumeM3: 0.03 }, qty: 1, form: 'plate' },
        ],
        flags: { installedDuringTest: true, shopFitted: false },
      },
      levelRangeMm: { from: 500, to: 1500 },
    },
    {
      line: {
        id: `${DIP}:piping`,
        source: 'piping',
        sourceId: DIP,
        label: 'Dip pipe',
        category: 'piping',
        primitives: [
          { id: `${DIP}:piping:v`, kind: 'volume', params: { volumeM3: 0.04 }, qty: 1, form: 'plate' },
        ],
        flags: { installedDuringTest: true },
      },
      levelRangeMm: { from: 5000, to: 6000 },
    },
  ],
});

function run(eq: Equipment, env: Partial<EvaluationEnvironment> = {}) {
  const ENV: EvaluationEnvironment = {
    materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
    ...env,
  };
  const ctx = createEvaluationContext(project([eq]), ENV);
  return evaluateEquipment(ctx, eq).result;
}
const line = (r: ReturnType<typeof run>, id: string) => r.lines.find((l) => l.id === id)!;

describe('tankRoofSpace: the space inside the shell under the roof, above the top of the shell (KERNEL §7.7)', () => {
  /**
   * Cone 1:16 over Rr 5006: rise = 0.0625 × 5006 = 312.875. Inside the shell (r ≤ a = 5000) the underside is
   * f(r) = 0.0625 × (5006 − r) above the shell top: f(a) = 0.0625 × 6 = 0.375 at the shell, rising to the apex.
   * Space = disc of a under f(a) + the cone above it of base a and height 0.0625 × 5000 = 312.5:
   *   π × 5000² × 0.375 + π/3 × 5000² × 312.5 = (9.375 + 2604.1667) × 10⁶π mm³ = 2.6135417π m³ (8.2107 m³).
   */
  const cone = tankRoofSpace(body())!;

  it('cone 1:16: rise 312.875 mm, space π·a²·0.375 + π/3·a²·312.5 = 2.6135417π m³', () => {
    close(cone.riseMm, 312.875);
    close(cone.volumeM3, (9.375e6 + (25e6 * 312.5) / 3) * PI * 1e-9);
  });

  it('cone, 100 mm into the roof: space − the cone above 100 = 2.6135417π − π/3 × 3406² × 212.875 = 1.7903657π m³', () => {
    // At y = 100 the underside is at r_y = (312.875 − 100) / 0.0625 = 3406 (inside a), so the space above the level
    // is a cone of base 3406 and height 212.875: π/3 × 11 600 836 × 212.875 = 823.17599 × 10⁶π mm³ = 0.8231760π m³.
    const above = ((3406 * 3406 * 212.875) / 3) * PI * 1e-9;
    close(cone.volumeBelowM3(100), cone.volumeM3 - above);
    close(cone.volumeBelowM3(100), 1.7903657 * PI, 1e-7);
  });

  it('cone, below the edge step (y ≤ 0.375): a full disc, π × 5000² × 0.2 = 0.005π m³; at the apex the whole space', () => {
    close(cone.volumeBelowM3(0.2), 0.005 * PI);
    expect(cone.volumeBelowM3(0)).toBe(0);
    close(cone.volumeBelowM3(312.875), cone.volumeM3);
    close(cone.volumeBelowM3(400), cone.volumeM3);
  });

  /**
   * Dome Rd 10 012 over Rr 5006 (sphere centre on the axis, b = √(Rd² − Rr²) = 5006√3 = 8670.6463 below the
   * edge): rise = 10 012 − 8670.6463 = 1341.3537. At the shell (r = a = 5000) the sphere is at
   * c_a = √(10 012² − 5000²) = √75 240 144 = 8674.1076, so f(a) = c_a − b = 3.4613 and the cap over the shell
   * is h_a = Rd − c_a = 1337.8924 high. Space = disc a × f(a) + that cap π·h²·(3Rd − h)/3:
   *   π × 25 × 10⁶ × 3.4613 + π × 1337.8924² × (30 036 − 1337.8924)/3 = (86.53 + 17 122.79) × 10⁶π mm³
   *   = 17.2093154π m³ (54.0647 m³; a midpoint-rule integral of 2πr·f(r) over 0 … a gives 54.06466).
   */
  const dome = tankRoofSpace(body({ roof: DOME }))!;
  const b = 5006 * Math.sqrt(3);
  const ca = Math.sqrt(10012 ** 2 - 5000 ** 2);
  const cap = (h: number) => (PI * h * h * (3 * 10012 - h)) / 3;

  it('dome Rd 10 012: rise 1341.3537, space π·a²·(c_a − b) + cap(Rd − c_a) = 17.2093154π m³', () => {
    close(dome.riseMm, 10012 - b);
    close(dome.volumeM3, (PI * 25e6 * (ca - b) + cap(10012 - ca)) * 1e-9);
    close(dome.volumeM3, 17.2093154 * PI, 1e-8);
  });

  it('dome, 500 mm into the roof: space − cap(1341.3537 − 500) = 10.3205858π m³', () => {
    // The space above level 500 is the cap of height 841.3537: π × 841.3537² × (30 036 − 841.3537)/3 = 6.8887296π m³.
    close(dome.volumeBelowM3(500), dome.volumeM3 - cap(10012 - b - 500) * 1e-9);
    close(dome.volumeBelowM3(500), 10.3205858 * PI, 1e-8);
  });

  it('flat roof: no roof space (rise 0)', () => {
    const flat = tankRoofSpace(body({ roof: { type: 'flat', thickness: 6 } }))!;
    expect(flat.riseMm).toBe(0);
    expect(flat.volumeM3).toBe(0);
    expect(flat.volumeBelowM3(100)).toBe(0);
  });

  it('a roof the roof builder cannot draw (cone without a slope, dome radius < Rr) has no roof space', () => {
    expect(tankRoofSpace(body({ roof: { type: 'cone-self', thickness: 6 } }))).toBeUndefined();
    expect(tankRoofSpace(body({ roof: { type: 'dome', thickness: 6, domeRadius: 5000 } }))).toBeUndefined();
  });
});

describe('tankCompartment: full = top of the shell, a stated level may rise into the roof space', () => {
  const c = tankCompartment(body());

  it('levels 0 … 5500 (levelPct span), full level 5500, highest level the apex 5500 + 312.875', () => {
    close(c.fullVolumeM3, 137.5 * PI);
    expect(c.levelRangeMm).toEqual({ min: 0, max: 5500 });
    expect(c.fullLevelMm).toBe(5500);
    close(c.maxLevelMm, 5812.875);
  });

  it('volume at 5600 = shell 137.5π + roof space below 100 mm 1.7903657π m³', () => {
    close(c.volumeAtLevelM3(5600), 137.5 * PI + tankRoofSpace(body())!.volumeBelowM3(100));
    close(c.volumeAtLevelM3(5600), 139.2903657 * PI, 1e-8);
    close(c.volumeAtLevelM3(3000), 75 * PI);
  });

  it('flat roof or a roof input error: no space above the shell (highest level 5500)', () => {
    expect(tankCompartment(body({ roof: { type: 'flat', thickness: 6 } })).maxLevelMm).toBe(5500);
    const bad = tankCompartment(body({ roof: { type: 'cone-supported', thickness: 6 } }));
    expect(bad.maxLevelMm).toBe(5500);
    close(bad.volumeAtLevelM3(6000), 137.5 * PI);
  });

  it('bodyCompartment gives the Tank tab the same compartment', () => {
    const t = bodyCompartment(tank(), settings())!;
    expect(t.levelRangeMm).toEqual({ min: 0, max: 5500 });
    close(t.maxLevelMm, 5812.875);
    expect(t.fullLevelMm).toBe(5500);
  });
});

describe('tank hydrotest and operating liquid through evaluateEquipment', () => {
  it('full site test = to the top of the shell: 137.5π m³ × 1000 = 137 500π kg', () => {
    const r = run(tank());
    close(line(r, `${EQ}:test-water:site`).finishedKg, 137500 * PI);
    expect(line(r, `${EQ}:test-water:site`).label).toBe('Site hydrotest water, 1000 kg/m³, full');
  });

  it('a stated test level 100 mm above the shell top fills the roof space: (137.5 + 1.7903657)π m³ × 1000, info', () => {
    const r = run(tank({ hydrotest: { shopFill: 'none', siteFill: 'level', levelMm: 5600 } }));
    close(line(r, `${EQ}:test-water:site`).finishedKg, 139290.3657 * PI, 1e-8);
    const d = r.diagnostics.find((x) => x.code === 'liquid.level-above-full')!;
    expect(d).toMatchObject({ severity: 'info', sourceId: EQ, path: 'hydrotest.levelMm' });
    expect(d.message).toContain('tank');
  });

  it('a level above the apex is clamped to it (warning): (137.5 + 2.6135417)π m³ × 1000', () => {
    const r = run(tank({ hydrotest: { shopFill: 'none', siteFill: 'level', levelMm: 7000 } }));
    close(line(r, `${EQ}:test-water:site`).finishedKg, 140113.5417 * PI, 1e-8);
    expect(codes(r.diagnostics)).toContain('liquid.level-out-of-range');
  });

  it('a dome roof: a test 500 mm above the shell top adds 10.3205858π m³ (147.8205858π × 1000 kg)', () => {
    const r = run(
      tank({ body: body({ roof: DOME }), hydrotest: { shopFill: 'none', siteFill: 'level', levelMm: 6000 } }),
    );
    close(line(r, `${EQ}:test-water:site`).finishedKg, 147820.5858 * PI, 1e-8);
  });

  it('design liquid level as a percentage maps over the shell height: 90 % = 4950 mm → 123.75π m³ × 900', () => {
    // 25π m³/m × 4.95 m = 123.75π m³; × 900 = 111 375π kg
    const r = run(tank({ liquids: [{ levelPct: 0.9, density: 900 }] }));
    close(line(r, `${EQ}:liquid:0`).finishedKg, 111375 * PI);
  });
});

describe('displacement by items in the tank (installed during test)', () => {
  const builders = { piping: insideItems };

  it('operating at 3000 mm: the coil (500 … 1500) is under, the dip pipe (5000 …) is not: (75π − 0.03) × 900', () => {
    const r = run(tank(), { builders });
    const l = line(r, `${EQ}:liquid:0`);
    close(l.volumeM3, 75 * PI - 0.03);
    close(l.finishedKg, (75 * PI - 0.03) * 900);
  });

  it('full site test to the top of the shell: coil whole, dip pipe (5500 − 5000)/1000 = ½ → 137.5π − 0.03 − 0.02', () => {
    const r = run(tank(), { builders });
    const w = line(r, `${EQ}:test-water:site`);
    close(w.finishedKg, (137.5 * PI - 0.05) * 1000);
    expect(w.primitives.find((p) => p.id.endsWith(':displaced'))!.note).toContain(
      `${COIL}:coil 0.03 m³, ${DIP}:piping 0.02 m³`,
    );
  });

  it('a shop-built tank with a shop test: the site-fitted coil is out, the dip pipe ½ in: 137.5π − 0.02', () => {
    const r = run(tank({ hydrotest: { shopFill: 'full', siteFill: 'full' } }), { builders });
    close(line(r, `${EQ}:test-water:shop`).finishedKg, (137.5 * PI - 0.02) * 1000);
  });

  it('each displacing line carries what it takes out (whole volume, for the liquids panel)', () => {
    const r = run(tank(), { builders });
    close(line(r, `${COIL}:coil`).displacedM3, 0.03);
    close(line(r, `${DIP}:piping`).displacedM3, 0.04);
  });
});

describe('buckets of a field-erected tank (PRD §6, §10: fabrication = shop-fabricated plate and structure)', () => {
  /**
   * Shop test none (a field-erected tank is tested on site), a ladder 5500 × 20 kg/m = 110 kg (category platform):
   * fabrication = empty = shop hydrotest = the steel (courses, bottom, roof); operating = steel + ladder + liquid
   * 67 500π kg; site hydrotest = steel + ladder + water 137 500π kg.
   */
  const r = run(tank({ body: body({ stairs: { type: 'ladder', height: 5500, kgPerM: 20 } }) }));
  const steel = r.lines.filter((l) => l.category === 'pressure').reduce((s, l) => s + l.finishedKg, 0);
  const m = r.weights;

  it('every plate line is fabrication; the ladder, the liquid and the test water are not', () => {
    close(line(r, `${EQ}:stairs`).finishedKg, 110);
    close(m.fabrication.modelled, steel);
    close(m.empty.modelled, steel);
  });

  it('no shop test water: shop hydrotest = the steel alone', () => {
    expect(r.lines.some((l) => l.id === `${EQ}:test-water:shop`)).toBe(false);
    close(m.shopHydro.modelled, steel);
  });

  it('operating = steel + 110 + 67 500π; site hydrotest = steel + 110 + 137 500π', () => {
    close(m.operating.modelled, steel + 110 + 67500 * PI);
    close(m.siteHydro.modelled, steel + 110 + 137500 * PI);
  });
});
