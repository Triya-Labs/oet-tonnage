// Revolve profile templates (ADR-0051). Expected points are worked by hand in the comments; the surface areas
// come from the kernel's own Pappus formula and are compared with the closed-form sphere / torus areas.
import { evaluateExpression, parseExpression, revolveSurfaceAreaMm2, type Point } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  PROFILE_TEMPLATES,
  add,
  div,
  mul,
  neg,
  profileTemplate,
  sq,
  sqrt,
  sub,
  term,
  type Coord,
} from './profileTemplates';

const nums = (pts: [Coord, Coord][]): Point[] => pts.map(([a, b]) => [a as number, b as number]);

/** Every coordinate resolved with the kernel's evaluator at `scope`. */
function resolve(pts: [Coord, Coord][], scope: Record<string, number>): Point[] {
  return pts.map(
    ([a, b]) =>
      [a, b].map((c) => {
        if (typeof c === 'number') return c;
        const r = evaluateExpression(c, scope);
        if (r.diagnostics.length > 0) throw new Error(`${c}: ${JSON.stringify(r)}`);
        return r.value;
      }) as unknown as Point,
  );
}

describe('expression builder', () => {
  it('folds numbers and parenthesises only where needed', () => {
    expect(add(1, 2)).toBe(3);
    expect(sub(term('D'), 0)).toEqual(term('D'));
    expect(mul(term('D'), 1)).toEqual(term('D'));
    expect(mul(0, term('D'))).toBe(0);
    const s = (x: ReturnType<typeof add>) => (typeof x === 'number' ? x : x.s);
    expect(s(sub(term('a'), add(term('b'), term('c'))))).toBe('a - (b + c)');
    expect(s(div(add(term('a'), 1), mul(term('b'), 2)))).toBe('(a + 1) / (b * 2)');
    expect(s(sq(sq(term('a'))))).toBe('(a^2)^2');
    expect(s(sqrt(sub(sq(term('R')), sq(div(term('D'), 2)))))).toBe('sqrt(R^2 - (D / 2)^2)');
    expect(s(neg(term('sf')))).toBe('-sf');
    expect(s(add(term('a'), -5))).toBe('a - 5');
    // A field that is an expression is grouped as a whole.
    expect(s(mul(term('D + 2*t'), 0.5))).toBe('(D + 2*t) * 0.5');
  });
});

describe('dome with hole', () => {
  const dome = profileTemplate('dome-hole');

  it('runs from the rim at z = 0 to the hole edge, crown up', () => {
    // Rc 1500, D 2000, d 400, n 12 → 13 points. Rim (1000, 0).
    // Hole edge: z = √(1500² − 200²) − √(1500² − 1000²) = √2 210 000 − √1 250 000 = 1486.607 − 1118.034 = 368.573.
    const pts = nums(dome.build({ Rc: 1500, D: 2000, d: 400, n: 12 }));
    expect(pts).toHaveLength(13);
    expect(pts[0]).toEqual([1000, 0]);
    expect(pts[12]![0]).toBe(200);
    expect(pts[12]![1]).toBeCloseTo(368.573, 3);
    // Radii fall monotonically and every point lies on the sphere centred 1118.034 below the rim.
    for (let i = 1; i < pts.length; i++) expect(pts[i]![0]).toBeLessThan(pts[i - 1]![0]);
    for (const [r, z] of pts) expect(Math.hypot(r, z + 1118.034)).toBeCloseTo(1500, 0);
  });

  it('has a Pappus area within 0.2 % of the sphere zone 2π·Rc·h', () => {
    // h = 368.573 (above) → 2π × 1500 × 368.573 = 3 473 719 mm². Chords lie inside the sphere, so a bit less.
    const pts = nums(dome.build({ Rc: 1500, D: 2000, d: 400, n: 12 }));
    const exact = 2 * Math.PI * 1500 * 368.573;
    expect(exact).toBeCloseTo(3_473_719, -1);
    const a = revolveSurfaceAreaMm2(pts, 360);
    expect(a).toBeLessThan(exact);
    expect(a / exact).toBeGreaterThan(0.998);
  });

  it('with no hole ends on the axis at the crown height', () => {
    // d 0: last point (0, 1500 − 1118.034) = (0, 381.966).
    const pts = nums(dome.build({ Rc: 1500, D: 2000, d: 0, n: 6 }));
    expect(pts[6]![0]).toBe(0);
    expect(pts[6]![1]).toBeCloseTo(381.966, 3);
  });

  it('follows the inputs when its fields are expressions', () => {
    // Bound to D (shell ID) with Rc = 0.75·D and the hole an input: at D 2000, dh 400 it equals the numeric dome.
    const sym = dome.build({ Rc: '0.75 * D', D: 'D', d: 'dh', n: 12 });
    for (const [a, b] of sym)
      for (const c of [a, b])
        if (typeof c === 'string') expect(parseExpression(c, { names: ['D', 'dh'] }).ok).toBe(true);
    const got = resolve(sym, { D: 2000, dh: 400 });
    const want = nums(dome.build({ Rc: 1500, D: 2000, d: 400, n: 12 }));
    got.forEach(([r, z], i) => {
      expect(r).toBeCloseTo(want[i]![0], 2);
      expect(z).toBeCloseTo(want[i]![1], 2);
    });
    // At another size the same points scale: D 3000 → rim r 1500.
    expect(resolve(sym, { D: 3000, dh: 400 })[0]![0]).toBe(1500);
  });

  it('refuses shapes that cannot exist', () => {
    expect(dome.check({ Rc: 900, D: 2000, d: 0 })).toEqual({ field: 'D', reason: 'rimTooBig' });
    expect(dome.check({ Rc: 1500, D: 2000, d: 2000 })).toEqual({ field: 'd', reason: 'holeTooBig' });
    expect(dome.check({ Rc: 0, D: 2000, d: 0 })).toEqual({ field: 'Rc', reason: 'positive' });
    expect(dome.check({ Rc: 1500, D: 2000, d: 400 })).toBeUndefined();
  });
});

describe('knuckle (torispherical crown)', () => {
  const k = profileTemplate('knuckle');
  // D 2000, Rc 2000, rk 200: a = 1000 − 200 = 800, Rc − rk = 1800, c = √(1800² − 800²) = √2 600 000 = 1612.452.
  // Tangent point r_t = 800 × 2000 / 1800 = 888.889, z_t = 200 × 1612.452 / 1800 = 179.161.
  // Crown top: z = 2000 − 1612.452 = 387.548.
  const v = { D: 2000, Rc: 2000, rk: 200, sf: 50, n: 8 };

  it('runs from the straight flange through the knuckle to the crown top', () => {
    const pts = nums(k.build(v));
    // flange (1000, −50), tangent line (1000, 0), 8 knuckle points, 8 crown points → 18.
    expect(pts).toHaveLength(18);
    expect(pts[0]).toEqual([1000, -50]);
    expect(pts[1]).toEqual([1000, 0]);
    expect(pts[9]![0]).toBeCloseTo(888.889, 3);
    expect(pts[9]![1]).toBeCloseTo(179.161, 3);
    expect(pts[17]![0]).toBe(0);
    expect(pts[17]![1]).toBeCloseTo(387.548, 3);
  });

  it('has a Pappus area within 0.5 % of cap + torus zone + flange', () => {
    // Crown cap: height above the tangent point 387.548 − 179.161 = 208.387 → 2π × 2000 × 208.387 = 2 618 670.
    // Knuckle: sin φt = 1612.452/1800 = 0.895807, φt = 1.110242 rad;
    //   2π·rk·(a·φt + rk·sin φt) = 2π × 200 × (888.194 + 179.161) = 1 341 285.
    // Flange: 2π × 1000 × 50 = 314 159.  Total ≈ 4 274 114 mm².
    const phi = Math.asin(1612.452 / 1800);
    const exact =
      2 * Math.PI * 2000 * 208.387 +
      2 * Math.PI * 200 * (800 * phi + 200 * Math.sin(phi)) +
      2 * Math.PI * 1000 * 50;
    expect(exact).toBeCloseTo(4_274_114, -2);
    const a = revolveSurfaceAreaMm2(nums(k.build(v)), 360);
    expect(Math.abs(a / exact - 1)).toBeLessThan(0.005);
  });

  it('matches its numeric build when bound to inputs', () => {
    const sym = k.build({ D: 'D', Rc: 'D', rk: '0.1 * D', sf: 'sf', n: 8 });
    const got = resolve(sym, { D: 2000, sf: 50 });
    const want = nums(k.build(v));
    got.forEach(([r, z], i) => {
      expect(r).toBeCloseTo(want[i]![0], 2);
      expect(z).toBeCloseTo(want[i]![1], 2);
    });
  });

  it('leaves out a zero flange and refuses impossible proportions', () => {
    expect(k.build({ ...v, sf: 0 })).toHaveLength(17);
    expect(k.check({ D: 2000, Rc: 900, rk: 200, sf: 0 })).toEqual({ field: 'Rc', reason: 'crownTooSmall' });
    expect(k.check({ D: 2000, Rc: 2000, rk: 1000, sf: 0 })).toEqual({ field: 'rk', reason: 'knuckleTooBig' });
    expect(k.check({ D: 2000, Rc: 2000, rk: 200, sf: -1 })).toEqual({ field: 'sf', reason: 'notNegative' });
  });
});

describe('cone to cylinder', () => {
  const c = profileTemplate('cone-cylinder');

  it('is cylinder, cone, cylinder', () => {
    // D 2000 × L 1000, cone 600 high to d 1000, then 300: (1000,0) (1000,1000) (500,1600) (500,1900).
    expect(c.build({ D: 2000, L: 1000, d: 1000, h: 600, l: 300 })).toEqual([
      [1000, 0],
      [1000, 1000],
      [500, 1600],
      [500, 1900],
    ]);
    // Zero lengths are left out.
    expect(c.build({ D: 2000, L: 0, d: 1000, h: 600, l: 0 })).toEqual([
      [1000, 0],
      [500, 600],
    ]);
    expect(c.build({ D: 'D', L: 'L', d: 1000, h: 600, l: 0 })).toEqual([
      ['D / 2', 0],
      ['D / 2', 'L'],
      [500, 'L + 600'],
    ]);
  });
});

it('every template builds from its starting fields and passes its own check', () => {
  for (const tpl of PROFILE_TEMPLATES) {
    const v = Object.fromEntries(tpl.fields.map((f) => [f.name, Number(f.start)]));
    expect(tpl.check(v)).toBeUndefined();
    expect(tpl.build(v).length).toBeGreaterThanOrEqual(2);
  }
});
