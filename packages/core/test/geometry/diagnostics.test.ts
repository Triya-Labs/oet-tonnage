// Bad user data becomes Diagnostics, never exceptions (.claude/rules/kernel.md). Mass is 0 for a primitive
// that cannot be evaluated; the evaluation completes.
import { describe, expect, it } from 'vitest';
import { primitiveGeometry, sumLineMass, type GeometryContext, type Primitive } from '../../src/index';

const RHO: GeometryContext = { densityKgM3: 7850 };

function run(kind: Primitive['kind'], params: Primitive['params'], ctx: GeometryContext = RHO) {
  return primitiveGeometry({ id: 'x', kind, params, qty: 1 }, ctx);
}

function codes(r: ReturnType<typeof run>): string[] {
  return r.diagnostics.map((d) => `${d.code}@${d.path ?? ''}`);
}

describe('invalid primitive params', () => {
  it.each([
    ['missing thickness', 'plate-rect', { w: 100, h: 100 }, 'geometry.param-missing@params.t'],
    [
      'unresolved expression',
      'plate-rect',
      { w: 'D/2', h: 100, t: 10 },
      'geometry.param-unresolved@params.w',
    ],
    ['negative dimension', 'plate-circle', { d: -5, t: 10 }, 'geometry.param-negative@params.d'],
    [
      'point list where a number belongs',
      'plate-circle',
      { d: [[1, 2]], t: 10 },
      'geometry.param-invalid@params.d',
    ],
    ['annulus id > od', 'annulus', { od: 100, id: 200, t: 10 }, 'geometry.invalid@params.id'],
    [
      'unknown cylinder basis',
      'cylinder',
      { d: 1000, basis: 'mean', L: 100, t: 10 },
      'geometry.param-invalid@params.basis',
    ],
    [
      'OD basis thinner than t',
      'cylinder',
      { d: 10, basis: 'OD', L: 100, t: 12 },
      'geometry.invalid@params.t',
    ],
    ['cone without h or halfAngle', 'cone', { d1: 2000, d2: 1000, t: 10 }, 'geometry.param-missing@params.h'],
    [
      'cone half-angle 90°',
      'cone',
      { d1: 2000, d2: 1000, halfAngle: 90, t: 10 },
      'geometry.param-invalid@params.halfAngle',
    ],
    [
      'cone half-angle with equal ends',
      'cone',
      { d1: 1000, d2: 1000, halfAngle: 30, t: 10 },
      'geometry.invalid@params.halfAngle',
    ],
    [
      'sphere chord > 2R',
      'sphere-zone',
      { R: 1000, d_top: 0, d_bot: 2500, t: 10 },
      'geometry.invalid@params.d_bot',
    ],
    [
      'sphere z outside ±R',
      'sphere-zone',
      { R: 1000, z_top: 1200, z_bot: 0, t: 10 },
      'geometry.invalid@params.z_top',
    ],
    [
      'sphere without chords or heights',
      'sphere-zone',
      { R: 1000, t: 10 },
      'geometry.param-missing@params.d_top',
    ],
    [
      'coil without turns or height',
      'torus',
      { Dm: 1000, pitch: 100, kgPerM: 5 },
      'geometry.param-missing@params.turns',
    ],
    [
      'coil H with zero pitch',
      'torus',
      { Dm: 1000, pitch: 0, H: 1000, kgPerM: 5 },
      'geometry.invalid@params.pitch',
    ],
    [
      'coil without a mass basis',
      'torus',
      { Dm: 1000, pitch: 100, turns: 2 },
      'geometry.param-missing@params.kgPerM',
    ],
    [
      'polygon with two points',
      'plate-polygon',
      {
        points: [
          [0, 0],
          [1, 1],
        ],
        t: 10,
      },
      'geometry.invalid@params.points',
    ],
    ['polygon as a number', 'plate-polygon', { points: 5, t: 10 }, 'geometry.param-invalid@params.points'],
    [
      'polygon point with an expression',
      'plate-polygon',
      {
        points: [
          [0, 0],
          ['a', 0],
          [0, 1],
        ],
        t: 10,
      },
      'geometry.param-unresolved@params.points',
    ],
    [
      'revolve with negative radius',
      'revolve',
      {
        profile: [
          [-1, 0],
          [10, 10],
        ],
        t: 5,
      },
      'geometry.invalid@params.profile',
    ],
    [
      'revolve sweep > 360',
      'revolve',
      {
        profile: [
          [1, 0],
          [10, 10],
        ],
        sweepDeg: 400,
        t: 5,
      },
      'geometry.param-invalid@params.sweepDeg',
    ],
    [
      'solid revolve needs a closed profile',
      'revolve',
      {
        profile: [
          [1, 0],
          [10, 10],
        ],
      },
      'geometry.invalid@params.profile',
    ],
    [
      'extrude with two points',
      'extrude',
      {
        profile: [
          [0, 0],
          [1, 1],
        ],
        L: 10,
      },
      'geometry.invalid@params.profile',
    ],
    ['tube wall over half the OD', 'tube', { od: 20, wall: 11, L: 1000 }, 'geometry.invalid@params.wall'],
    ['fixed without kg', 'fixed', {}, 'geometry.param-missing@params.kg'],
    ['area rate as text', 'area', { areaM2: 2, kgPerM2: 'rate' }, 'geometry.param-unresolved@params.kgPerM2'],
    ['volume negative', 'volume', { volumeM3: -1, kgPerM3: 100 }, 'geometry.param-negative@params.volumeM3'],
    [
      'solid ordered volume negative',
      'volume',
      { volumeM3: 1, orderedVolumeM3: -1 },
      'geometry.param-negative@params.orderedVolumeM3',
    ],
    ['solid area as text', 'volume', { volumeM3: 1, areaM2: 'A' }, 'geometry.param-unresolved@params.areaM2'],
  ] as const)('%s → %s', (_name, kind, params, code) => {
    const r = run(kind, params as Primitive['params']);
    expect(codes(r)).toContain(code);
    expect(r.diagnostics.every((d) => d.severity === 'error' && d.sourceId === 'x')).toBe(true);
    expect(r.finishedKg).toBe(0);
    expect(r.unitKg).toBe(0);
    expect(r.basis).toMatch(new RegExp(`^${kind} not evaluated`));
  });

  it('reports every bad param, not just the first', () => {
    const r = run('plate-rect', { w: -1, h: 'x' });
    expect(codes(r)).toEqual([
      'geometry.param-negative@params.w',
      'geometry.param-unresolved@params.h',
      'geometry.param-missing@params.t',
    ]);
  });

  it('a non-finite number is invalid, not a crash', () => {
    expect(codes(run('plate-circle', { d: Number.NaN, t: 10 }))).toEqual(['geometry.param-invalid@params.d']);
    expect(codes(run('plate-circle', { d: Infinity, t: 10 }))).toEqual(['geometry.param-invalid@params.d']);
  });

  it('a non-finite qty is invalid', () => {
    const r = primitiveGeometry({ id: 'x', kind: 'fixed', params: { kg: 5 }, qty: Number.NaN }, RHO);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['geometry.param-invalid']);
    expect(r.diagnostics[0]!.path).toBe('qty');
    expect(r.finishedKg).toBe(0);
  });
});

describe('missing material and dataset inputs', () => {
  it('density-based kinds need a density', () => {
    const r = run('plate-rect', { w: 100, h: 100, t: 10 }, {});
    expect(codes(r)).toEqual(['geometry.density-missing@']);
    expect(r.finishedKg).toBe(0);
  });

  it('a solid volume (no kgPerM3) needs a density', () => {
    const r = run('volume', { volumeM3: 1 }, {});
    expect(codes(r)).toEqual(['geometry.density-missing@']);
    expect(r.finishedKg).toBe(0);
  });

  it('a zero or negative density is reported', () => {
    expect(codes(run('plate-rect', { w: 100, h: 100, t: 10 }, { densityKgM3: 0 }))).toEqual([
      'geometry.density-missing@',
    ]);
  });

  it('rate kinds do not need a density', () => {
    expect(run('fixed', { kg: 5 }, {}).diagnostics).toEqual([]);
    expect(run('area', { areaM2: 1, kgPerM2: 5 }, {}).diagnostics).toEqual([]);
    expect(run('volume', { volumeM3: 1, kgPerM3: 5 }, {}).diagnostics).toEqual([]);
    expect(run('torus', { Dm: 1000, pitch: 0, turns: 1, kgPerM: 5 }, {}).diagnostics).toEqual([]);
  });

  it('pipe with no resolver or an unknown row is a dataset diagnostic', () => {
    const params = { nps: 6, schedule: '40', L: 1000 };
    expect(codes(run('pipe', params))).toEqual(['geometry.dataset-missing@params.nps']);
    expect(codes(run('pipe', params, { densityKgM3: 7850, resolvePipe: () => undefined }))).toEqual([
      'geometry.dataset-missing@params.nps',
    ]);
  });

  it('a pipe row with impossible dimensions is reported', () => {
    const r = run(
      'pipe',
      { nps: 6, schedule: '40', L: 1000 },
      { densityKgM3: 7850, resolvePipe: () => ({ od: 10, wall: 6 }) },
    );
    expect(codes(r)).toEqual(['geometry.invalid@params.nps']);
  });

  it('section with no resolver or an unknown row is a dataset diagnostic', () => {
    const params = { designation: 'X', L: 1000 };
    expect(codes(run('section', params))).toEqual(['geometry.dataset-missing@params.designation']);
    expect(codes(run('section', params, { resolveSection: () => undefined }))).toEqual([
      'geometry.dataset-missing@params.designation',
    ]);
  });

  it('a coil by nps/schedule uses the pipe resolver', () => {
    // stub row 100 × 10 → 7.065·π kg/m (see pipe fixture); 1 turn, pitch 0, Dm 1000/π → L = 1.000 m
    const r = run(
      'torus',
      { Dm: 1000 / Math.PI, pitch: 0, turns: 1, nps: 4, schedule: '40' },
      { densityKgM3: 7850, resolvePipe: () => ({ od: 100, wall: 10 }) },
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.finishedKg).toBeCloseTo(7.065 * Math.PI, 9);
  });

  it('a throwing resolver becomes a diagnostic', () => {
    const r = run(
      'pipe',
      { nps: 6, schedule: '40', L: 1000 },
      {
        densityKgM3: 7850,
        resolvePipe: () => {
          throw new Error('boom');
        },
      },
    );
    expect(codes(r)).toEqual(['geometry.dataset-missing@params.nps']);
  });
});

describe('sumLineMass (KERNEL §1: a line is Σ primitives, floored at 0)', () => {
  it('sums signed primitive masses', () => {
    // plate 61.65 − hole 2.47 = 59.18
    expect(sumLineMass('line', [61.65, -2.47])).toEqual({ finishedKg: 61.65 - 2.47, diagnostics: [] });
  });

  it('floors a negative line at 0 with a warning', () => {
    // 10 − 15 = −5 → 0
    const r = sumLineMass('line', [10, -15]);
    expect(r.finishedKg).toBe(0);
    expect(r.diagnostics).toEqual([
      {
        severity: 'warning',
        code: 'line.negative-mass',
        message: 'Line mass is -5 kg (more removed than added); counted as 0 kg.',
        sourceId: 'line',
      },
    ]);
  });

  it('treats round-off around zero as zero without a diagnostic', () => {
    // a disc minus the same disc: 0.1 + 0.2 − 0.3 is −5.5·10⁻¹⁷ in floating point
    expect(sumLineMass('line', [0.1, 0.2, -0.3])).toEqual({ finishedKg: 0, diagnostics: [] });
  });

  it('an empty line weighs 0', () => {
    expect(sumLineMass('line', [])).toEqual({ finishedKg: 0, diagnostics: [] });
  });
});
