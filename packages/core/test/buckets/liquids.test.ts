// Operating liquid, test water and displacement (docs/KERNEL.md §8, PRD §6, §8.3, §9.6). Liquids become
// line items of `volume`/`fixed` primitives, so their masses are evaluated here by the same geometry code the
// pipeline uses. Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULE_MATRIX,
  LineItemSchema,
  LiquidSpecSchema,
  bucketTotals,
  lineDisplacementM3,
  operatingLiquidLines,
  primitiveGeometry,
  resolveBuckets,
  resolveTestWaterDensity,
  sumLineMass,
  testWaterLines,
  type Compartment,
  type CompartmentQuery,
  type Displacer,
  type Hydrotest,
  type LineItem,
  type LiquidContext,
  type LiquidSpec,
} from '../../src/index';

const EQ = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const PI = Math.PI;

/** Mass of a line as the pipeline computes it: Σ primitive kg, floored at 0. */
function lineKg(line: LineItem): number {
  const kgs = line.primitives.map((p) => {
    const g = primitiveGeometry(p, {});
    expect(g.diagnostics).toEqual([]);
    return g.finishedKg;
  });
  return sumLineMass(line.id, kgs).finishedKg;
}

function expectClose(actual: number, expected: number): void {
  expect(
    Math.abs(actual - expected) / Math.max(1, Math.abs(expected)),
    `${actual} vs ${expected}`,
  ).toBeLessThan(1e-9);
}

/**
 * Stub compartment: flat-bottomed vertical cylinder, 2000 mm ID × 3000 mm high, level from the bottom.
 * Cross-section π/4 · 2.0² = π m², so V(L) = π · L/1000 m³ and the full volume is 3π = 9.424 777 96 m³.
 */
const DRUM: Compartment = {
  label: 'whole vessel',
  fullVolumeM3: 3 * PI,
  levelRangeMm: { min: 0, max: 3000 },
  volumeAtLevelM3: (levelMm) => (PI * levelMm) / 1000,
};

/** Exchanger sides: shell side 1.2 m³ (bundle already deducted by the resolver), tube side 0.4 m³. */
const SHELL: Compartment = {
  label: 'shell side',
  fullVolumeM3: 1.2,
  levelRangeMm: { min: 0, max: 1000 },
  volumeAtLevelM3: (l) => (1.2 * l) / 1000,
};
const TUBE: Compartment = {
  label: 'tube side',
  fullVolumeM3: 0.4,
  levelRangeMm: { min: 0, max: 1000 },
  volumeAtLevelM3: (l) => (0.4 * l) / 1000,
};

function drumResolver(q: CompartmentQuery): Compartment | undefined {
  if (q.side !== undefined) return undefined;
  if (q.elementId === undefined || q.elementId === 'shell-1') return DRUM;
  return undefined;
}
function exchangerResolver(q: CompartmentQuery): Compartment | undefined {
  return q.side === 'tube' ? TUBE : SHELL;
}

/**
 * Three internals, as evaluate/ will pass them:
 * - A: shop-fitted trays, installed during test, 0.05 m³ of steel, spanning levels 1000…2000 mm;
 * - B: site-fitted trays, installed during test, 0.03 m³, no level range (counted fully submerged);
 * - C: packing, not installed during test, 0.2 m³.
 */
const A: Displacer = {
  lineId: 'trays-a',
  displacedM3: 0.05,
  installedDuringTest: true,
  shopFitted: true,
  levelRangeMm: { from: 1000, to: 2000 },
};
const B: Displacer = { lineId: 'trays-b', displacedM3: 0.03, installedDuringTest: true, shopFitted: false };
const C: Displacer = { lineId: 'packing', displacedM3: 0.2, installedDuringTest: false, shopFitted: false };

function ctx(over: Partial<LiquidContext> = {}): LiquidContext {
  return {
    equipmentId: EQ,
    resolveCompartment: drumResolver,
    displacers: [],
    testWaterDensityKgM3: 1000,
    ...over,
  };
}

const HYDRO: Hydrotest = { shopFill: 'full', siteFill: 'full' };

describe('operatingLiquidLines: partialVolume(level) × density − displacement (KERNEL §8)', () => {
  it('level in mm: 850 kg/m³ to 1500 mm', () => {
    const r = operatingLiquidLines([{ levelMm: 1500, density: 850 }], ctx());
    expect(r.diagnostics).toEqual([]);
    expect(r.lines).toHaveLength(1);
    const l = r.lines[0]!;
    expect(LineItemSchema.safeParse(l).success).toBe(true);
    expect(l).toMatchObject({
      id: `${EQ}:liquid:0`,
      source: 'liquid',
      sourceId: EQ,
      category: 'liquid',
      flags: {},
    });
    expect(l.bucketOverride).toBeUndefined();
    // V = π · 1500/1000 = 4.712 388 98 m³; × 850 = 4005.530 633 kg
    expectClose(lineKg(l), 1.5 * PI * 850);
    expectClose(lineKg(l), 4005.530633);
  });

  it('line label: "Operating liquid" by default; the spec label names the liquid', () => {
    const r = operatingLiquidLines(
      [
        { levelMm: 1500, density: 850 },
        { levelMm: 1500, density: 850, label: 'Crude' },
      ],
      ctx(),
    );
    expect(r.lines[0]!.label).toBe('Operating liquid, whole vessel, 850 kg/m³, level 1500 mm');
    expect(r.lines[1]!.label).toBe('Operating liquid (Crude), whole vessel, 850 kg/m³, level 1500 mm');
  });

  it('stored material (silo, ADR-0084): same volume × bulk density, "Stored material" label, category liquid', () => {
    const r = operatingLiquidLines(
      [{ levelMm: 1500, density: 1200, label: 'Cement' }, { density: 800 }],
      ctx({ storedMaterial: true }),
    );
    const [a, b] = r.lines;
    expect(a!.label).toBe('Stored material (Cement), whole vessel, 1200 kg/m³, level 1500 mm');
    expect(a!.category).toBe('liquid');
    // V = π · 1.5 = 4.712 388 98 m³; × 1200 kg/m³ bulk density = 5654.866 776 kg
    expectClose(lineKg(a!), 5654.866776);
    expect(b!.label).toBe('Stored material, whole vessel, 800 kg/m³, full');
    // full 3π = 9.424 777 96 m³ × 800 = 7539.822 369 kg; the diagnostic says "stored material", not "liquid"
    expectClose(lineKg(b!), 7539.822369);
    const missing = r.diagnostics.find((d) => d.code === 'liquid.level-missing');
    expect(missing?.message).toBe(
      'No fill level given; the compartment is taken as full of stored material.',
    );
  });

  it('a blank spec label is refused by the schema', () => {
    expect(LiquidSpecSchema.safeParse({ density: 800, label: '' }).success).toBe(false);
    expect(LiquidSpecSchema.safeParse({ density: 800, label: 'Fly ash' }).success).toBe(true);
  });

  it('level as a fraction of the level range: 0.5 × 3000 = 1500 mm, same mass', () => {
    const r = operatingLiquidLines([{ levelPct: 0.5, density: 850 }], ctx());
    expect(r.diagnostics).toEqual([]);
    expectClose(lineKg(r.lines[0]!), 1.5 * PI * 850);
  });

  it('levelPct is measured from the bottom of the range, not from 0', () => {
    // Range −500 … 2500 (e.g. a bottom head below the tangent line). 0.5 → −500 + 0.5 · 3000 = 1000 mm.
    const shifted: Compartment = {
      ...DRUM,
      levelRangeMm: { min: -500, max: 2500 },
      volumeAtLevelM3: (l) => l / 1000,
    };
    const r = operatingLiquidLines(
      [{ levelPct: 0.5, density: 1000 }],
      ctx({ resolveCompartment: () => shifted }),
    );
    // V(1000) = 1 m³ → 1000 kg
    expectClose(lineKg(r.lines[0]!), 1000);
  });

  it('subtracts flagged internals, partly submerged by their level range', () => {
    // Operating subtracts items flagged installedDuringTest (A and B), not C.
    // A spans 1000…2000 mm; at 1500 mm it is (1500 − 1000)/(2000 − 1000) = 0.5 submerged → 0.025 m³.
    // B has no range → fully counted, 0.03 m³.
    // (1.5π − 0.025 − 0.03) · 850 = 4005.530 633 − 46.75 = 3958.780 633 kg
    const r = operatingLiquidLines([{ levelMm: 1500, density: 850 }], ctx({ displacers: [A, B, C] }));
    expect(r.diagnostics).toEqual([]);
    const l = r.lines[0]!;
    expect(l.primitives.map((p) => p.qty)).toEqual([1, -1]);
    expectClose(lineKg(l), (1.5 * PI - 0.055) * 850);
    expectClose(lineKg(l), 3958.780633);
  });

  it('an item entirely above the level displaces nothing; one entirely below displaces all of it', () => {
    // level 800 < A.from 1000 → A contributes 0; only B: (0.8π − 0.03) · 1000
    const low = operatingLiquidLines([{ levelMm: 800, density: 1000 }], ctx({ displacers: [A, B] }));
    expectClose(lineKg(low.lines[0]!), (0.8 * PI - 0.03) * 1000);
    // level 2500 > A.to 2000 → A fully: (2.5π − 0.05 − 0.03) · 1000
    const high = operatingLiquidLines([{ levelMm: 2500, density: 1000 }], ctx({ displacers: [A, B] }));
    expectClose(lineKg(high.lines[0]!), (2.5 * PI - 0.08) * 1000);
  });

  it('a per-element liquid only subtracts internals on that element', () => {
    const onShell: Displacer = { ...B, lineId: 'b-shell', elementId: 'shell-1' };
    const onOther: Displacer = { ...B, lineId: 'b-other', elementId: 'shell-2' };
    const r = operatingLiquidLines(
      [{ levelMm: 1000, density: 1000, elementId: 'shell-1' }],
      ctx({ displacers: [onShell, onOther] }),
    );
    // (π · 1 − 0.03) · 1000 = 3111.592 654 kg
    expectClose(lineKg(r.lines[0]!), (PI - 0.03) * 1000);
  });

  it('one line per spec, in order, with stable ids', () => {
    const specs: LiquidSpec[] = [
      { levelMm: 1000, density: 1000 },
      { levelMm: 500, density: 700 },
    ];
    const r = operatingLiquidLines(specs, ctx());
    expect(r.lines.map((l) => l.id)).toEqual([`${EQ}:liquid:0`, `${EQ}:liquid:1`]);
    // π · 1 · 1000 = 3141.592 654; π · 0.5 · 700 = 1099.557 429
    expectClose(lineKg(r.lines[0]!), PI * 1000);
    expectClose(lineKg(r.lines[1]!), 0.5 * PI * 700);
  });

  it('exchanger sides: each spec resolves its own side, internals default to the shell side', () => {
    const r = operatingLiquidLines(
      [
        { side: 'shell', levelPct: 1, density: 800 },
        { side: 'tube', levelPct: 1, density: 1000 },
      ],
      ctx({ resolveCompartment: exchangerResolver, displacers: [B] }),
    );
    expect(r.diagnostics).toEqual([]);
    // shell: (1.2 − 0.03) · 800 = 936 kg; tube: 0.4 · 1000 = 400 kg (B is on the shell side)
    expectClose(lineKg(r.lines[0]!), 936);
    expectClose(lineKg(r.lines[1]!), 400);
    expect(r.lines[0]!.label).toContain('shell side');
    expect(r.lines[1]!.label).toContain('tube side');
  });

  it('no level given: full, with an info diagnostic', () => {
    const r = operatingLiquidLines([{ density: 1000 }], ctx());
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'info',
        code: 'liquid.level-missing',
        sourceId: EQ,
        path: 'liquids[0]',
      }),
    ]);
    // 3π · 1000 = 9424.777 961 kg
    expectClose(lineKg(r.lines[0]!), 3 * PI * 1000);
  });

  it('a level outside the range is clamped with a warning', () => {
    const r = operatingLiquidLines([{ levelMm: 3500, density: 1000 }], ctx());
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'liquid.level-out-of-range',
        sourceId: EQ,
        path: 'liquids[0].levelMm',
      }),
    ]);
    expectClose(lineKg(r.lines[0]!), 3 * PI * 1000);
  });

  it('an unresolvable compartment is an error and produces no line', () => {
    const r = operatingLiquidLines(
      [
        { levelMm: 1000, density: 1000, elementId: 'gone' },
        { levelMm: 1000, density: 1000 },
      ],
      ctx(),
    );
    expect(r.lines.map((l) => l.id)).toEqual([`${EQ}:liquid:1`]);
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'liquid.compartment-missing',
        sourceId: EQ,
        path: 'liquids[0].elementId',
      }),
    ]);
  });

  it('an invalid displacer is ignored with a warning', () => {
    const bad: Displacer = { ...B, lineId: 'bad', displacedM3: Number.NaN };
    const r = operatingLiquidLines([{ levelMm: 1000, density: 1000 }], ctx({ displacers: [bad] }));
    expect(r.diagnostics).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'displacement.invalid', sourceId: 'bad' }),
    ]);
    expectClose(lineKg(r.lines[0]!), PI * 1000);
  });

  it('displacement larger than the liquid floors the line at 0 (geometry line rule)', () => {
    const huge: Displacer = { ...B, displacedM3: 50 };
    const r = operatingLiquidLines([{ levelMm: 1000, density: 1000 }], ctx({ displacers: [huge] }));
    expect(lineKg(r.lines[0]!)).toBe(0);
  });

  it('empty input gives no lines and no diagnostics', () => {
    expect(operatingLiquidLines([], ctx())).toEqual({ lines: [], diagnostics: [] });
  });
});

describe('testWaterLines: (full inside volume − displacement) × test water density (KERNEL §8)', () => {
  it('shop excludes site-fitted items; site includes every flagged item', () => {
    const r = testWaterLines(HYDRO, ctx({ displacers: [A, B, C] }));
    expect(r.diagnostics).toEqual([]);
    expect(r.lines.map((l) => l.id)).toEqual([`${EQ}:test-water:shop`, `${EQ}:test-water:site`]);
    for (const l of r.lines) {
      expect(LineItemSchema.safeParse(l).success).toBe(true);
      expect(l).toMatchObject({ source: 'liquid', sourceId: EQ, category: 'test-water' });
    }
    // shop: displacers flagged && shop-fitted = A only (full fill → fully submerged)
    //       (3π − 0.05) · 1000 = 9424.777 961 − 50 = 9374.777 961 kg
    expectClose(lineKg(r.lines[0]!), (3 * PI - 0.05) * 1000);
    // site: flagged = A + B → (3π − 0.08) · 1000 = 9344.777 961 kg
    expectClose(lineKg(r.lines[1]!), (3 * PI - 0.08) * 1000);
  });

  it('each test water line lands only in its own hydrotest bucket', () => {
    const r = testWaterLines(HYDRO, ctx());
    const project = DEFAULT_RULE_MATRIX;
    const [shop, site] = r.lines.map((l) => resolveBuckets(l, { project }));
    expect(shop).toEqual({
      fabrication: false,
      empty: false,
      operating: false,
      shopHydro: true,
      siteHydro: false,
    });
    expect(site).toEqual({
      fabrication: false,
      empty: false,
      operating: false,
      shopHydro: false,
      siteHydro: true,
    });
    // And the test-water rule row still governs: switch site hydro off for test water → site line lands nowhere.
    const edited = { ...project, 'test-water': { ...project['test-water'], siteHydro: false } };
    expect(Object.values(resolveBuckets(r.lines[1]!, { project: edited })).some(Boolean)).toBe(false);
  });

  it('site fill to a level uses the partial volume and partial submersion', () => {
    // level 2000 mm: V = 2π = 6.283 185 307 m³; A spans 1000…2000 → fully submerged; B fully.
    // (2π − 0.08) · 1000 = 6203.185 307 kg
    const r = testWaterLines(
      { shopFill: 'full', siteFill: 'level', levelMm: 2000 },
      ctx({ displacers: [A, B] }),
    );
    expect(r.diagnostics).toEqual([]);
    expectClose(lineKg(r.lines[1]!), (2 * PI - 0.08) * 1000);
    expect(r.lines[1]!.label).toContain('2000 mm');
  });

  it('site fill to a level without a level: full, with a warning', () => {
    const r = testWaterLines({ shopFill: 'none', siteFill: 'level' }, ctx());
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'hydrotest.level-missing',
        sourceId: EQ,
        path: 'hydrotest.levelMm',
      }),
    ]);
    expect(r.lines.map((l) => l.id)).toEqual([`${EQ}:test-water:site`]);
    expectClose(lineKg(r.lines[0]!), 3 * PI * 1000);
  });

  it('shopFill none produces no shop line', () => {
    const r = testWaterLines({ shopFill: 'none', siteFill: 'full' }, ctx());
    expect(r.lines.map((l) => l.id)).toEqual([`${EQ}:test-water:site`]);
  });

  it('uses the test water density from the context (seawater 1025)', () => {
    // shop: (3π − 0.05) · 1025 = 9609.147 410 kg
    const r = testWaterLines(HYDRO, ctx({ displacers: [A], testWaterDensityKgM3: 1025 }));
    expectClose(lineKg(r.lines[0]!), (3 * PI - 0.05) * 1025);
    expectClose(lineKg(r.lines[0]!), 9609.14741);
  });

  it('waterWeightOverride replaces the computed water in each filled test', () => {
    const r = testWaterLines({ ...HYDRO, waterWeightOverride: 9000 }, ctx({ displacers: [A, B] }));
    expect(r.lines).toHaveLength(2);
    for (const l of r.lines) {
      expect(l.primitives.map((p) => p.kind)).toEqual(['fixed']);
      expect(lineKg(l)).toBe(9000);
    }
  });

  it('exchangers: one line per side per test; the bucket carries both sides', () => {
    const r = testWaterLines(
      HYDRO,
      ctx({ resolveCompartment: exchangerResolver, testSides: ['shell', 'tube'] }),
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.lines.map((l) => l.id)).toEqual([
      `${EQ}:test-water:shop:shell`,
      `${EQ}:test-water:shop:tube`,
      `${EQ}:test-water:site:shell`,
      `${EQ}:test-water:site:tube`,
    ]);
    // shell 1.2 m³ × 1000 = 1200 kg; tube 0.4 × 1000 = 400 kg
    expect(r.lines.map(lineKg).map((kg) => Math.round(kg * 1e6) / 1e6)).toEqual([1200, 400, 1200, 400]);
    // shopHydro = siteHydro = 1200 + 400 = 1600 kg (both sides full: the conservative test weight)
    const totals = bucketTotals(
      r.lines.map((l) => ({
        finishedKg: lineKg(l),
        buckets: resolveBuckets(l, { project: DEFAULT_RULE_MATRIX }),
      })),
    );
    expect(totals.shopHydro).toBeCloseTo(1600, 9);
    expect(totals.siteHydro).toBeCloseTo(1600, 9);
    expect(totals.operating).toBe(0);
  });

  it('a missing test compartment is an error and that line is skipped', () => {
    const r = testWaterLines(HYDRO, ctx({ resolveCompartment: () => undefined }));
    expect(r.lines).toEqual([]);
    expect(r.diagnostics.map((d) => [d.severity, d.code, d.path])).toEqual([
      ['error', 'liquid.compartment-missing', 'hydrotest.shopFill'],
      ['error', 'liquid.compartment-missing', 'hydrotest.siteFill'],
    ]);
  });
});

describe('resolveTestWaterDensity: hydrotest override ?? equipment setting ?? project setting', () => {
  it('follows the precedence', () => {
    expect(resolveTestWaterDensity(HYDRO, { testWaterDensity: 1000 })).toBe(1000);
    expect(resolveTestWaterDensity(HYDRO, { testWaterDensity: 1000 }, { testWaterDensity: 1025 })).toBe(1025);
    expect(
      resolveTestWaterDensity(
        { ...HYDRO, densityOverride: 1100 },
        { testWaterDensity: 1000 },
        { testWaterDensity: 1025 },
      ),
    ).toBe(1100);
  });
});

describe('lineDisplacementM3: material volume of an evaluated line', () => {
  it('uses the geometry solid volume when present', () => {
    expect(lineDisplacementM3({ finishedKg: 785, solidVolumeM3: 0.1 })).toBe(0.1);
  });
  it('falls back to finishedKg / density for rate primitives', () => {
    // tray deck 562.5 kg of steel at 7850 kg/m³ → 562.5 / 7850 = 0.071 656 05 m³
    expectClose(lineDisplacementM3({ finishedKg: 562.5 }, 7850)!, 562.5 / 7850);
  });
  it('is undefined when neither is known', () => {
    expect(lineDisplacementM3({ finishedKg: 562.5 })).toBeUndefined();
    expect(lineDisplacementM3({ finishedKg: 562.5 }, 0)).toBeUndefined();
  });
});

describe('determinism', () => {
  it('same inputs → deep-equal outputs, inputs untouched', () => {
    const specs: LiquidSpec[] = [{ levelMm: 1500, density: 850 }];
    const c = ctx({ displacers: [A, B, C] });
    const before = JSON.stringify({ specs, d: c.displacers });
    expect(operatingLiquidLines(specs, c)).toEqual(operatingLiquidLines(specs, c));
    expect(testWaterLines(HYDRO, c)).toEqual(testWaterLines(HYDRO, c));
    expect(JSON.stringify({ specs, d: c.displacers })).toBe(before);
  });
});

/**
 * A compartment whose full fill stops below its top (a tank: full = top of the shell, the roof space above it can
 * still hold a stated level; KERNEL §8.1, ADR-0075). Stub: the DRUM cylinder (π m², levels 0 … 3000, full 3π m³)
 * with 500 mm of space above the full level at 0.5 m² (3000 … 3500 mm):
 *   V(L) = π·L/1000 for L ≤ 3000; 3π + 0.5·(L − 3000)/1000 above.
 * Displacer D: 0.04 m³ spanning 2000 … 4000 mm (a dip pipe reaching above the full level).
 */
const TANKLIKE: Compartment = {
  label: 'tank',
  fullVolumeM3: 3 * PI,
  levelRangeMm: { min: 0, max: 3000 },
  fullLevelMm: 3000,
  maxLevelMm: 3500,
  volumeAtLevelM3: (l) => (l <= 3000 ? (PI * l) / 1000 : 3 * PI + (0.5 * (l - 3000)) / 1000),
};
const D: Displacer = {
  lineId: 'dip-pipe',
  displacedM3: 0.04,
  installedDuringTest: true,
  shopFitted: true,
  levelRangeMm: { from: 2000, to: 4000 },
};
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);
const tankCtx = (over: Partial<LiquidContext> = {}) =>
  ctx({ resolveCompartment: (q) => (q.side === undefined ? TANKLIKE : undefined), ...over });

describe('compartments with a full level below their top (tanks, ADR-0075)', () => {
  it('a full test fills to fullLevelMm: D is (3000 − 2000)/(4000 − 2000) = ½ submerged → (3π − 0.02 − 0.03) × 1000', () => {
    // gross 3π m³; D 0.04 × 0.5 = 0.02; B (no range) 0.03 whole → 3π − 0.05 = 9.374 777 96 m³ → 9374.777 96 kg
    const r = testWaterLines({ shopFill: 'none', siteFill: 'full' }, tankCtx({ displacers: [D, B] }));
    expect(r.diagnostics).toEqual([]);
    expectClose(lineKg(r.lines[0]!), (3 * PI - 0.05) * 1000);
    expect(r.lines[0]!.label).toContain('full');
    expect(r.lines[0]!.primitives[1]!.note).toBe('displaced by dip-pipe 0.02 m³, trays-b 0.03 m³');
  });

  it('without fullLevelMm a full fill still submerges every item whole (vessels): 3π − 0.04 − 0.03', () => {
    const r = testWaterLines({ shopFill: 'none', siteFill: 'full' }, ctx({ displacers: [D, B] }));
    expectClose(lineKg(r.lines[0]!), (3 * PI - 0.07) * 1000);
  });

  it('an operating liquid with no level is full to fullLevelMm (½ of D): (3π − 0.02) × 800', () => {
    const r = operatingLiquidLines([{ density: 800 }], tankCtx({ displacers: [D] }));
    expectClose(lineKg(r.lines[0]!), (3 * PI - 0.02) * 800);
  });

  it('a level above the full level up to maxLevelMm is accepted: 3200 mm → 3π + 0.5 × 0.2 = 3π + 0.1 m³, info', () => {
    // D at 3200: (3200 − 2000)/2000 = 0.6 → 0.024 m³; (3π + 0.1 − 0.024) × 1000
    const r = testWaterLines(
      { shopFill: 'none', siteFill: 'level', levelMm: 3200 },
      tankCtx({ displacers: [D] }),
    );
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'info',
        code: 'liquid.level-above-full',
        sourceId: EQ,
        path: 'hydrotest.levelMm',
      }),
    ]);
    expectClose(lineKg(r.lines[0]!), (3 * PI + 0.1 - 0.024) * 1000);
    expect(r.lines[0]!.label).toContain('to 3200 mm');
  });

  it('above maxLevelMm the level is clamped to it with a warning: 3600 → 3500, 3π + 0.25 m³', () => {
    const r = operatingLiquidLines([{ levelMm: 3600, density: 1000 }], tankCtx());
    expect(codes(r.diagnostics)).toEqual(['liquid.level-out-of-range', 'liquid.level-above-full']);
    expect(r.diagnostics[0]!.message).toContain('0 … 3500 mm');
    expectClose(lineKg(r.lines[0]!), (3 * PI + 0.25) * 1000);
  });

  it('levelPct still maps over levelRangeMm: 100 % = 3000 mm (the full level), not maxLevelMm', () => {
    const r = operatingLiquidLines([{ levelPct: 1, density: 1000 }], tankCtx());
    expect(r.diagnostics).toEqual([]);
    expectClose(lineKg(r.lines[0]!), 3 * PI * 1000);
  });
});
