// Vessel jackets, M7 item 3 (PRD §8.7, §11 jacketed reactor; docs/KERNEL.md §16.12, ADR-0085): a conventional jacket
// (shell + closure rings, or a jacket head round the bottom head), a dimple / limpet jacket by kg/m² over the covered
// area, the jacket fluid in operating and the jacket's test water in the hydrotest buckets. Expected values are derived
// by hand in the comments; carbon steel ρ 7850 kg/m³ (materials fixture, form-default plate SA-516 70).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DIMPLE_PRESET,
  VesselBodySchema,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  vesselJacketGeometry,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type VesselJacket,
} from '../../src/index';
import { equipment, project, settings, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;
const RHO = 7850;
const EQ = uid('5310');
const J = uid('j1');

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

// Vessel: 2:1 heads ID 2000 × 12 with sf 50, shell ID 2000 × 12 × 2900 (TL–TL 3000). OD = 2024.
// Layout (KERNEL §16.8): bottom dish −512 … 0, its sf 0 … 50, shell 50 … 2950, top sf 2950 … 3000, top dish above.
const head = (s: string): Element => ({
  id: uid(s),
  type: 'head-ellip',
  diameterBasis: 'ID',
  diameter: 2000,
  thickness: 12,
  straightFlange: 50,
});
const ELEMENTS: Element[] = [
  head('e1'),
  { id: uid('e2'), type: 'shell', diameterBasis: 'ID', diameter: 2000, thickness: 12, length: 2900 },
  head('e3'),
];

/** 2:1 ellipsoidal dish of inside diameter D (m): inside area A0 and ∫ mean curvature M (drum hand calc, KERNEL §2.1). */
function ellip(D: number) {
  const a = D / 2;
  const b = D / 4;
  const e = Math.sqrt(1 - (b * b) / (a * a));
  const A0 = PI * a * a + ((PI * b * b) / (2 * e)) * Math.log((1 + e) / (1 - e));
  const c = Math.sqrt(a * a - b * b);
  const M = PI * (b + ((a * a) / c) * Math.asin(c / a));
  return {
    volume: (PI * D ** 3) / 24, // inside volume π·D³/24
    solid: (t: number) => A0 * t + M * t * t + (2 * PI * t ** 3) / 3, // ∫₀ᵗ (A0 + 2Ms + 2πs²) ds
    area: (s: number) => A0 + 2 * M * s + 2 * PI * s * s, // offset area
  };
}

function reactor(jackets: VesselJacket[], patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: EQ,
    type: 'reactor',
    tag: 'R-201',
    body: { kind: 'vessel', orientation: 'vertical', elements: ELEMENTS, jackets },
    ...patch,
  });
}

/** Synthetic `preset.dimple` rows (jacket sheet thickness by gauge, oet-datasets preset.dimple columns). */
const DIMPLE = {
  name: 'preset.dimple',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { length: 'mm' },
  columns: ['key', 'process', 'gauge', 'tMm'],
  rows: [
    [DEFAULT_DIMPLE_PRESET, 'dimple', 14, 1.9],
    ['DIMPLE JACKET 12 GA', 'dimple', 12, 2.7],
  ],
};

function run(eq: Equipment, opts: { datasets?: boolean } = {}) {
  const env: EvaluationEnvironment = {
    materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
    ...(opts.datasets ? { datasets: buildDatasetIndex([DIMPLE]).index } : {}),
  };
  return evaluateEquipment(createEvaluationContext(project([eq]), env), eq).result;
}

const band: VesselJacket = {
  id: J,
  kind: 'conventional',
  bottom: 500,
  top: 2500,
  gap: 50,
  thickness: 8,
  fluidDensity: 1000,
};

describe('conventional jacket over a band of the shell (ADR-0085)', () => {
  const r = run(reactor([band]));
  const line = (id: string) => r.lines.find((l) => l.id === id);

  it('evaluates without warnings or errors', () => {
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });

  it('weighs the jacket shell on Dj = OD + 2·gap and two closure rings', () => {
    // Dj = 2024 + 2 × 50 = 2124 ID, t 8 → Dm 2132; L = 2500 − 500 = 2000
    // shell π × 2.132 × 2.000 × 0.008 × 7850 = 841.2532 kg
    const shell = PI * 2.132 * 2.0 * 0.008 * RHO;
    // ring annulus(2124, 2024, 8): π/4 × (2.124² − 2.024²) × 0.008 × 7850 = π/4 × 0.4148 × 62.8 = 20.4592 kg, × 2
    const ring = (PI / 4) * (2.124 ** 2 - 2.024 ** 2) * 0.008 * RHO;
    const l = line(`${J}:jacket`)!;
    expect(l.category).toBe('pressure');
    expect(l.primitives.map((p) => p.id.split(':').pop())).toEqual([
      'shell',
      'closure-top',
      'closure-bottom',
    ]);
    close(l.finishedKg, shell + 2 * ring);
    close(shell, 841.2532, 1e-6);
    close(ring, 20.4592, 1e-5);
  });

  it('fills the annulus with the jacket fluid in operating only', () => {
    // V = π/4 × (Dj² − OD²) × (L − 2·tc) = π/4 × 0.4148 × (2.000 − 0.016) = 0.646354 m³ → × 1000 = 646.354 kg
    const V = (PI / 4) * 0.4148 * 1.984;
    const l = line(`${J}:jacket:fluid`)!;
    expect(l.category).toBe('liquid');
    close(l.volumeM3, V);
    close(l.finishedKg, V * 1000);
    expect(l.buckets).toEqual({
      fabrication: false,
      empty: false,
      operating: true,
      shopHydro: false,
      siteHydro: false,
    });
  });

  it('fills the jacket with test water in each hydrotest bucket, kept to its own bucket', () => {
    const V = (PI / 4) * 0.4148 * 1.984;
    const shop = line(`${J}:jacket:test-water:shop`)!;
    const site = line(`${J}:jacket:test-water:site`)!;
    close(shop.finishedKg, V * 1000);
    close(site.finishedKg, V * 1000);
    expect(shop.buckets).toEqual({
      fabrication: false,
      empty: false,
      operating: false,
      shopHydro: true,
      siteHydro: false,
    });
    expect(site.buckets).toEqual({
      fabrication: false,
      empty: false,
      operating: false,
      shopHydro: false,
      siteHydro: true,
    });
    // The vessel's own test water is unchanged: still one shop and one site line.
    expect(r.lines.filter((l) => l.id.startsWith(`${EQ}:test-water`)).length).toBe(2);
  });

  it('adds the jacket steel to fabrication and the fluid only to operating', () => {
    const steel = line(`${J}:jacket`)!.finishedKg;
    const fluid = line(`${J}:jacket:fluid`)!.finishedKg;
    const without = run(reactor([]));
    close(r.weights.fabrication.modelled - without.weights.fabrication.modelled, steel);
    close(r.weights.operating.modelled - without.weights.operating.modelled, steel + fluid);
    close(r.weights.shopHydro.modelled - without.weights.shopHydro.modelled, steel + fluid);
  });

  it('closure thickness overrides the ring thickness', () => {
    const r2 = run(reactor([{ ...band, closureThickness: 20 }]));
    const ring = (PI / 4) * (2.124 ** 2 - 2.024 ** 2) * 0.02 * RHO; // 51.1480 kg
    const l = r2.lines.find((x) => x.id === `${J}:jacket`)!;
    close(l.finishedKg, PI * 2.132 * 2.0 * 0.008 * RHO + 2 * ring);
    // V = π/4 × 0.4148 × (2.000 − 0.040)
    close(r2.lines.find((x) => x.id === `${J}:jacket:fluid`)!.volumeM3, (PI / 4) * 0.4148 * 1.96);
  });
});

describe('conventional jacket round the bottom head', () => {
  const jacket: VesselJacket = {
    id: J,
    kind: 'conventional',
    top: 2500,
    gap: 50,
    thickness: 8,
    bottomHead: true,
  };
  const r = run(reactor([jacket], { hydrotest: { shopFill: 'none', siteFill: 'full' } }));
  const line = (id: string) => r.lines.find((l) => l.id === id);
  const v = ellip(2.0);
  const j = ellip(2.124);

  it('places the jacket head so the apex gap is the annular gap', () => {
    // Vessel outside depth 500 + 12 = 512; jacket head inside depth 2124/4 = 531
    // tangent z_j = −(512 + 50) + 531 = −31 = −(t + g)/2 → jacket shell L = 2500 + 31 = 2531
    const g = vesselJacketGeometry(
      { orientation: 'vertical', elements: ELEMENTS },
      jacket,
      settings(),
    ).geometry!;
    close(g.head!.tangentMm, -31);
    expect(g.shell).toEqual({ idMm: 2124, thicknessMm: 8, fromMm: -31, toMm: 2500 });
    expect(g.closures.map((c) => c.at)).toEqual(['top']);
  });

  it('weighs the jacket shell, the jacket head and the top ring', () => {
    // shell π × 2.132 × 2.531 × 0.008 × 7850 = 1064.6059 kg
    const shell = PI * 2.132 * 2.531 * 0.008 * RHO;
    // jacket head: 2:1 dish D 2.124, t 0.008, no straight flange: solid = A0 t + M t² + 2πt³/3 (m³) × 7850
    const headKg = j.solid(0.008) * RHO;
    const ring = (PI / 4) * (2.124 ** 2 - 2.024 ** 2) * 0.008 * RHO;
    const l = line(`${J}:jacket`)!;
    expect(l.primitives.map((p) => p.id.split(':').pop())).toEqual(['shell', 'head', 'closure-top']);
    close(l.finishedKg, shell + headKg + ring);
    close(shell, 1064.6059, 1e-6);
  });

  it('jacket volume = jacket inside − vessel outside − ring', () => {
    // jacket inside: π·2.124³/24 + π/4 × 2.124² × 2.531
    // vessel outside: dish π·2³/24 + dish solid(0.012) + π/4 × 2.024² × 2.500 (sf + shell, all OD 2024)
    // ring π/4 × 0.4148 × 0.008
    const V =
      j.volume +
      (PI / 4) * 2.124 ** 2 * 2.531 -
      (v.volume + v.solid(0.012) + (PI / 4) * 2.024 ** 2 * 2.5) -
      (PI / 4) * 0.4148 * 0.008;
    const site = line(`${J}:jacket:test-water:site`)!;
    close(site.volumeM3, V, 1e-8);
    // shopFill none → no jacket shop test line; no fluid density → no fluid line
    expect(line(`${J}:jacket:test-water:shop`)).toBeUndefined();
    expect(line(`${J}:jacket:fluid`)).toBeUndefined();
  });
});

describe('dimple and limpet jackets by kg/m²', () => {
  it('weighs the covered outside area × kg/m², volume = area × channel depth', () => {
    // band 100 … 2900, all on OD 2024 (sf 0 … 50 and shell 50 … 2950): A = π × 2.024 × 2.800 = 17.80403 m²
    // dimple 25 kg/m² → 445.1008 kg; fluid 30 mm × A = 0.534121 m³ × 950 = 507.415 kg
    const r = run(
      reactor([
        {
          id: J,
          kind: 'dimple',
          bottom: 100,
          top: 2900,
          kgPerM2: 25,
          gap: 30,
          fluidDensity: 950,
          testFill: 'none',
        },
      ]),
    );
    const A = PI * 2.024 * 2.8;
    const l = r.lines.find((x) => x.id === `${J}:jacket`)!;
    close(l.areaM2, A);
    close(l.finishedKg, A * 25);
    close(l.finishedKg, 445.1008, 1e-6);
    close(r.lines.find((x) => x.id === `${J}:jacket:fluid`)!.finishedKg, A * 0.03 * 950);
    expect(r.lines.some((x) => x.id.startsWith(`${J}:jacket:test-water`))).toBe(false);
  });

  it('a limpet by area round the bottom head adds the dish outside area', () => {
    // A = π × 2.024 × 1.000 (band 0 … 1000) + dish outside area A0 + 2M·0.012 + 2π·0.012²
    const r = run(reactor([{ id: J, kind: 'limpet', top: 1000, bottomHead: true, kgPerM2: 40 }]));
    const A = PI * 2.024 * 1.0 + ellip(2.0).area(0.012);
    const l = r.lines.find((x) => x.id === `${J}:jacket`)!;
    expect(l.label).toBe('Jacket 1 (limpet (by area))');
    close(l.finishedKg, A * 40, 1e-8);
    // no gap → no fluid or test water, said once
    expect(r.diagnostics.filter((d) => d.code === 'jacket.volume-missing')).toHaveLength(1);
    expect(r.lines.some((x) => x.id.startsWith(`${J}:jacket:`))).toBe(false);
  });
});

describe('dimple jackets by sheet thickness (preset.dimple, M7 D1)', () => {
  // band 100 … 2900 on OD 2024: A = π × 2.024 × 2.800 = 17.804034 m² (as above); carbon steel ρ 7850
  const A = PI * 2.024 * 2.8;
  const dimple: VesselJacket = { id: J, kind: 'dimple', bottom: 100, top: 2900, testFill: 'none' };

  it('an entered sheet thickness: A × t × ρ (solid volume of the jacket material)', () => {
    // 17.804034 × 0.002 = 0.0356081 m³ × 7850 = 279.5233 kg
    const r = run(reactor([{ ...dimple, thickness: 2 }]));
    const l = r.lines.find((x) => x.id === `${J}:jacket`)!;
    close(l.finishedKg, A * 0.002 * RHO);
    close(l.finishedKg, 279.5233, 1e-6);
    close(l.areaM2, A);
    expect(l.basis).toContain('solid');
  });

  it('no rate and no thickness: the preset.dimple default row (14 GA) thickness, with its provenance', () => {
    // 17.804034 × 0.0019 × 7850 = 265.5472 kg
    const r = run(reactor([dimple]), { datasets: true });
    const l = r.lines.find((x) => x.id === `${J}:jacket`)!;
    close(l.finishedKg, 265.5472, 1e-6);
    expect(l.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.dimple', rowId: DEFAULT_DIMPLE_PRESET }),
    );
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('presetId picks another gauge row', () => {
    // 17.804034 × 0.0027 × 7850 = 377.3565 kg
    const r = run(reactor([{ ...dimple, presetId: 'DIMPLE JACKET 12 GA' }]), { datasets: true });
    close(r.lines.find((x) => x.id === `${J}:jacket`)!.finishedKg, 377.3565, 1e-6);
  });

  it('an entered kg/m² wins over the thickness and the preset', () => {
    const r = run(reactor([{ ...dimple, kgPerM2: 25, thickness: 2 }]), { datasets: true });
    close(r.lines.find((x) => x.id === `${J}:jacket`)!.finishedKg, A * 25);
  });

  it('no preset row: the dataset diagnostic on presetId, no line', () => {
    const r = run(reactor([dimple]));
    expect(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.path)).toEqual([
      'body.jackets.0.presetId',
    ]);
    expect(r.lines.some((x) => x.id.startsWith(`${J}:`))).toBe(false);
  });
});

describe('jacket test water rules and problems', () => {
  it('a hydrotest water override is the whole test water: no jacket test lines, info', () => {
    const r = run(
      reactor([band], { hydrotest: { shopFill: 'full', siteFill: 'full', waterWeightOverride: 5000 } }),
    );
    expect(r.lines.some((x) => x.id.includes(':jacket:test-water'))).toBe(false);
    expect(r.diagnostics.map((d) => d.code)).toContain('jacket.test-override');
  });

  it('testFill none leaves the jacket empty in the hydrotests', () => {
    const r = run(reactor([{ ...band, testFill: 'none' }]));
    expect(r.lines.some((x) => x.id.includes(':jacket:test-water'))).toBe(false);
  });

  it('the test density follows the hydrotest density override', () => {
    const r = run(
      reactor([band], { hydrotest: { shopFill: 'full', siteFill: 'full', densityOverride: 1025 } }),
    );
    close(
      r.lines.find((x) => x.id === `${J}:jacket:test-water:site`)!.finishedKg,
      (PI / 4) * 0.4148 * 1.984 * 1025,
    );
  });

  const codes = (jk: VesselJacket) =>
    run(reactor([jk]))
      .diagnostics.filter((d) => d.severity === 'error')
      .map((d) => [d.code, d.path]);

  it('reports missing dimensions, rate, band and head problems as errors with no line', () => {
    expect(codes({ ...band, thickness: undefined })).toEqual([
      ['jacket.dimension-missing', 'body.jackets.0.thickness'],
    ]);
    expect(codes({ ...band, gap: 0 })).toEqual([['jacket.dimension-missing', 'body.jackets.0.gap']]);
    expect(codes({ id: J, kind: 'limpet', bottom: 0, top: 100 })).toEqual([
      ['jacket.rate-missing', 'body.jackets.0.kgPerM2'],
    ]);
    expect(codes({ ...band, bottom: undefined })).toEqual([['jacket.band-invalid', 'body.jackets.0.bottom']]);
    expect(codes({ ...band, top: 400 })).toEqual([['jacket.band-invalid', 'body.jackets.0.top']]);
    // into the top dish (starts at 3000)
    expect(codes({ ...band, top: 3100 })).toEqual([['jacket.band-invalid', 'body.jackets.0.top']]);
    // into the bottom dish without a jacket head
    expect(codes({ ...band, bottom: -100 })).toEqual([['jacket.band-invalid', 'body.jackets.0.top']]);
    const r = run(reactor([{ ...band, thickness: undefined }]));
    expect(r.lines.some((x) => x.id.startsWith(`${J}:`))).toBe(false);
  });

  it('a jacket head needs a dished first head', () => {
    const flat = reactor([{ ...band, bottomHead: true }], {
      body: {
        kind: 'vessel',
        orientation: 'vertical',
        elements: [{ ...ELEMENTS[0]!, type: 'head-flat', straightFlange: undefined }, ...ELEMENTS.slice(1)],
        jackets: [{ ...band, bottomHead: true }],
      },
    });
    expect(run(flat).diagnostics.map((d) => d.code)).toContain('jacket.head-invalid');
  });

  it('the band may run onto the top head straight flange', () => {
    // top 2980: shell 500 … 2950 and sf 2950 … 2980, both OD 2024 → same annulus over L 2480
    const r = run(reactor([{ ...band, top: 2980 }]));
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    close(r.lines.find((x) => x.id === `${J}:jacket:fluid`)!.volumeM3, (PI / 4) * 0.4148 * (2.48 - 0.016));
  });

  it('is deterministic', () => {
    expect(run(reactor([band]))).toEqual(run(reactor([band])));
  });
});

describe('schema: jackets are an additive optional field', () => {
  it('parses a body with and without jackets', () => {
    expect(
      VesselBodySchema.parse({ kind: 'vessel', orientation: 'vertical', elements: [] }).jackets,
    ).toBeUndefined();
    const b = VesselBodySchema.parse({
      kind: 'vessel',
      orientation: 'vertical',
      elements: [],
      jackets: [band],
    });
    expect(b.jackets).toEqual([band]);
  });

  it('refuses an unknown jacket kind', () => {
    expect(
      VesselBodySchema.safeParse({
        kind: 'vessel',
        orientation: 'vertical',
        elements: [],
        jackets: [{ ...band, kind: 'coil' }],
      }).success,
    ).toBe(false);
  });
});
