// Exchanger baffles (docs/KERNEL.md §6.4, ADR-0060, PRD §9.5): single-segmental, double-segmental, NTIW and
// support plates. Disc of the baffle diameter clipped by the cut chords (segment formula) − tube holes on the
// plate, × t. Expected values are derived by hand in the comments.
//
// Fixture (as count.test.ts): shell ID 136, FIXED row (600, 16, 24) → OTL = 136 − 16 = 120 mm; tubes OD 19,
// pitch 25, 90° square, 1 pass. Centre limit Rc = (120 − 19)/2 = 50.5, Rc² = 2550.25. Lattice k·25 centred on
// the axis; a centre is in when x² + y² ≤ 2550.25 → rows (y: holes)
//   y = 50: x = 0 → 1;   y = 25: x = 0, ±25 → 3;   y = 0: x = 0, ±25, ±50 → 5;   y = −25: 3;   y = −50: 1
//   = 13 holes.
// Segment area seg(R, d) = R²·acos(d/R) − d·√(R² − d²).
import { describe, expect, it } from 'vitest';
import {
  baffleCount,
  baffleLineId,
  bafflePlates,
  buildDatasetIndex,
  circleSegmentArea,
  createDatasetResolver,
  createEvaluationContext,
  DEFAULT_BAFFLES,
  evaluateEquipment,
  exchangerBaffles,
  type EvaluationEnvironment,
  type ExchangerBody,
  type BaffleOptions,
  tubeBundleItems,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const OTL = {
  name: 'preset.otl-clearance',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['key', 'idBreakMm', 'clearanceSmallMm', 'clearanceLargeMm'],
  rows: [
    ['FIXED', 600, 16, 24],
    ['U-TUBE', 600, 16, 24],
  ],
};
const INDEX = buildDatasetIndex([OTL]).index;
const resolver = () => createDatasetResolver(INDEX);
const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

function body(
  letters: string,
  baffles: Partial<ExchangerBody['baffles']>,
  patch: Partial<ExchangerBody> = {},
  tubes: Partial<ExchangerBody['tubes']> = {},
): ExchangerBody {
  return {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements: [
      { id: uid('e1'), type: 'shell', diameterBasis: 'ID', diameter: 136, thickness: 8, length: 3000 },
    ],
    tema: { front: letters[0]!, shell: letters[1]!, rear: letters[2]! },
    tubes: {
      od: 19,
      wall: 2,
      wallBasis: 'mm',
      length: 3000,
      pitch: 25,
      layoutDeg: 90,
      passes: 1,
      uTube: letters[2] === 'U',
      ...tubes,
    },
    tubesheets: [],
    baffles: { type: 'single', thickness: 6, ...baffles },
    ...patch,
  };
}

// Baffle Ø = 136 − 6 = 130, R = 65; hole Ø = 19 + 1 = 20.
const OPTS: BaffleOptions = { shellClearanceMm: 6, holeClearanceMm: 1 };

function baffles(b: ExchangerBody, opts: BaffleOptions = OPTS) {
  const r = exchangerBaffles(resolver(), b, opts);
  if (!r.ok) throw new Error(r.diagnostic.message);
  if (!r.value) throw new Error('no baffles');
  return r.value;
}

describe('circleSegmentArea', () => {
  it('seg(65, 34) = 65²·acos(34/65) − 34·√(65² − 34²) = 4225 × 1.0203392 − 34 × 55.398556 = 2427.382', () => {
    close(circleSegmentArea(65, 34), 4225 * Math.acos(34 / 65) - 34 * Math.sqrt(4225 - 1156));
    expect(circleSegmentArea(65, 34)).toBeCloseTo(2427.382, 3);
  });

  it('chord through the centre is half the disc; beyond the circle 0 or the whole disc', () => {
    close(circleSegmentArea(10, 0), 50 * PI);
    expect(circleSegmentArea(10, 10)).toBe(0);
    expect(circleSegmentArea(10, 12)).toBe(0);
    close(circleSegmentArea(10, -10), 100 * PI);
  });
});

describe('baffleCount', () => {
  it('an entered count wins over the spacing', () => {
    expect(baffleCount(body('BEM', { count: 7, spacing: 500 }))).toEqual({
      count: 7,
      source: 'entered',
      note: '7 entered',
    });
  });

  it('from spacing: span 3000 − 2 × 50 = 2900; ⌈2900 / 500⌉ − 1 = ⌈5.8⌉ − 1 = 5', () => {
    const ts = [
      { type: 'fixed' as const, thickness: 50 },
      { type: 'fixed' as const, thickness: 50 },
    ];
    expect(baffleCount(body('BEM', { spacing: 500 }, { tubesheets: ts }))).toEqual({
      count: 5,
      source: 'spacing',
      note: '⌈(3000 − 100) / 500⌉ − 1 = 5',
    });
    // 2900 / 725 = 4 exactly → 4 spaces, 3 baffles (no space longer than 725).
    expect(baffleCount(body('BEM', { spacing: 725 }, { tubesheets: ts }))?.count).toBe(3);
  });

  it('neither count nor spacing → undefined', () => {
    expect(baffleCount(body('BEM', {}))).toBeUndefined();
  });
});

describe('single-segmental', () => {
  it('cut 25 %: d = 136 × (0.5 − 0.25) = 34; outline π·65² − seg(65, 34) = 13273.229 − 2427.382 = 10845.847 mm²', () => {
    const v = baffles(body('BEM', { cutPct: 0.25, count: 3 }));
    expect(v.plates.diameterMm).toBe(130);
    expect(v.plates.chordOffsetMm).toBe(34);
    expect(v.holeDiaMm).toBe(20);
    const g = v.plates.groups;
    expect(g).toHaveLength(1);
    expect(g[0]!.key).toBe('segmental');
    expect(g[0]!.plates).toBe(3);
    close(g[0]!.areaMm2, 4225 * PI - circleSegmentArea(65, 34));
    expect(g[0]!.areaMm2).toBeCloseTo(10845.847, 3);
    // Window up: plate y ≤ 34 → rows 25, 0, −25, −50 = 3 + 5 + 3 + 1 = 12; window down likewise 12.
    // 3 baffles alternate up, down, up: 2 × 12 + 1 × 12 = 36.
    expect(g[0]!.holes).toBe(36);
    expect(g[0]!.holesNote).toBe('2 × 12 + 1 × 12');
    expect(v.note).toBe(
      '3 single-segmental baffles (3 entered), cut 25 % of ID 136, Ø130 (ID − 6), holes Ø20',
    );
    expect(v.diagnostics).toEqual([]);
  });

  it('alternating windows see different holes when the layout is not symmetric (impingement plate)', () => {
    // Impingement 60 wide, t 6: plate top y = √(60² − 30²) = 51.96; cut y = 51.96 − 6 − 19/2 = 36.46 → the
    // y = 50 hole goes, 12 holes left. Window up (y ≤ 34): 3 + 5 + 3 + 1 = 12. Window down (y ≥ −34): 3 + 5 + 3 = 11.
    // 3 baffles: 2 × 12 + 1 × 11 = 35.
    const v = baffles(
      body('BEM', { cutPct: 0.25, count: 3 }, { impingement: { width: 60, length: 60, thickness: 6 } }),
    );
    expect(v.plates.groups[0]!.holes).toBe(35);
    expect(v.plates.groups[0]!.holesNote).toBe('2 × 12 + 1 × 11');
  });

  it('a datasheet count scales the layout share: round(12 × 26 / 13) = 24 holes on one baffle', () => {
    const v = baffles(body('BEM', { cutPct: 0.25, count: 1 }, {}, { count: 26 }));
    expect(v.plates.holesTotal).toBe(24);
    expect(v.plates.groups[0]!.holesNote).toBe('1 × 24');
  });

  it('U-tubes: holes are both legs; a datasheet count of U-tubes is doubled', () => {
    // BEU, 2 passes: bend lane half width max(16/2 + 19/2, 1.5 × 19) = 28.5; first row at y = ±28.5 (53.5 > 50.5
    // is out); x² ≤ 2550.25 − 812.25 = 1738 → |x| ≤ 41.7 → x = 0, ±25: 3 per leg row → 6 holes, 3 U-tubes.
    // Cut 25 %, d = 34: every hole is on both plates (|y| = 28.5 ≤ 34). 2 baffles: 6 + 6 = 12.
    const est = baffles(body('BEU', { cutPct: 0.25, count: 2 }, {}, { passes: 2 }));
    expect(est.plates.holesTotal).toBe(12);
    // Datasheet 4 U-tubes → 8 holes; round(6 × 8 / 6) = 8 per plate → 16.
    const ds = baffles(body('BEU', { cutPct: 0.25, count: 2 }, {}, { passes: 2, count: 4 }));
    expect(ds.plates.holesTotal).toBe(16);
  });

  it('no drawn layout: holes from the area share of the centre-limit circle', () => {
    // maxLayoutHoles 5 < 12.82 → formula: ⌊12.819⌋ = 12 holes. Window-up plate share of the Rc 50.5 circle:
    // 1 − seg(50.5, 34)/(π·50.5²) = 1 − (2550.25 × acos(0.673267) − 34 × 37.33966)/8011.85
    //   = 1 − (2122.264 − 1269.548)/8011.85 = 1 − 852.712/8011.85 = 0.893569; × 12 = 10.72 → 11.
    const v = baffles(body('BEM', { cutPct: 0.25, count: 1 }), {
      ...OPTS,
      tubeCount: { maxLayoutHoles: 5 },
    });
    expect(v.plates.holesTotal).toBe(11);
    expect(v.diagnostics.map((d) => d.code)).toEqual(['exchanger.baffle-holes-area']);
  });
});

describe('double-segmental', () => {
  it('cut 20 %: centre |y| ≤ 136 × 0.3 = 40.8, wings |y| ≥ 136 × 0.2 = 27.2', () => {
    const v = baffles(body('BEM', { type: 'double', cutPct: 0.2, count: 4 }));
    expect(v.plates.chordOffsetMm).toBeCloseTo(40.8, 12);
    expect(v.plates.wingChordOffsetMm).toBeCloseTo(27.2, 12);
    const [c, w] = v.plates.groups;
    // Centre: π·65² − 2·seg(65, 40.8) = 13273.229 − 2 × (4225 × 0.892211 − 40.8 × 50.6) = 13273.229 − 2 × 1705.112
    //   = 9863.005 mm²; 2 centre plates (positions 1, 3), each rows 25, 0, −25 = 11 holes → 22.
    expect(c!.key).toBe('centre');
    expect(c!.plates).toBe(2);
    expect(c!.areaMm2).toBeCloseTo(9863.005, 3);
    expect(c!.holes).toBe(22);
    // Wings: seg(65, 27.2) = 4225 × 1.139046 − 27.2 × 59.035244 = 3206.709 mm² each; 2 pairs = 4 plates, each pair
    // rows ±50 = 2 holes → 4.
    expect(w!.key).toBe('wing');
    expect(w!.plates).toBe(4);
    expect(w!.areaMm2).toBeCloseTo(3206.709, 3);
    expect(w!.holes).toBe(4);
    expect(w!.holesNote).toBe('2 pairs × 2');
    expect(v.plates.holesTotal).toBe(26);
    expect(v.diagnostics).toEqual([]);
  });

  it('one baffle is a centre plate only', () => {
    const v = baffles(body('BEM', { type: 'double', cutPct: 0.2, count: 1 }));
    expect(v.plates.groups.map((g) => g.key)).toEqual(['centre']);
  });

  it('cut ≥ 25 %: wings and centre plates do not overlap → warning', () => {
    const v = baffles(body('BEM', { type: 'double', cutPct: 0.3, count: 2 }));
    expect(v.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'exchanger.baffle-overlap', severity: 'warning' }),
    );
  });
});

describe('no-tubes-in-window', () => {
  it('cut 25 %: same outline as single; every plate carries the band |y| ≤ 34 = 3 + 5 + 3 = 11 holes', () => {
    const v = baffles(body('BEM', { type: 'ntiw', cutPct: 0.25, count: 2 }));
    expect(v.plates.groups[0]!.areaMm2).toBeCloseTo(10845.847, 3);
    expect(v.plates.holesTotal).toBe(22);
  });

  it('a datasheet count is all in the band: 2 × 10 = 20', () => {
    const v = baffles(body('BEM', { type: 'ntiw', cutPct: 0.25, count: 2 }, {}, { count: 10 }));
    expect(v.plates.holesTotal).toBe(20);
  });
});

describe('support plates', () => {
  it('full disc π·65² = 13273.229 mm², all 13 holes each; no cut', () => {
    const v = baffles(body('BEM', { type: 'support', count: 2 }));
    expect(v.cut).toBeUndefined();
    expect(v.plates.groups[0]!.key).toBe('full');
    close(v.plates.groups[0]!.areaMm2, 4225 * PI);
    expect(v.plates.holesTotal).toBe(26);
    expect(v.note).toBe('2 support plate baffles (2 entered), Ø130 (ID − 6), holes Ø20');
  });
});

describe('exchangerBaffles: defaults and diagnostics', () => {
  it('defaults: clearance 5, hole clearance 0.8, cut 25 % (20 % double) with an info note', () => {
    expect(DEFAULT_BAFFLES).toMatchObject({
      shellClearanceMm: 5,
      holeClearanceMm: 0.8,
      cutPct: 0.25,
      doubleCutPct: 0.2,
    });
    const v = baffles(body('BEM', { count: 1 }), {});
    expect(v.plates.diameterMm).toBe(131);
    expect(v.holeDiaMm).toBeCloseTo(19.8, 12);
    expect(v.cut).toBe(0.25);
    expect(v.diagnostics.map((d) => d.code)).toEqual(['exchanger.baffle-cut-default']);
    expect(baffles(body('BEM', { type: 'double', count: 1 }), {}).cut).toBe(0.2);
  });

  it('no count and no spacing → warning, nothing weighed; count 0 → nothing', () => {
    const r = exchangerBaffles(resolver(), body('BEM', {}));
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.diagnostic).toMatchObject({ code: 'exchanger.baffle-count-missing', severity: 'warning' });
    expect(exchangerBaffles(resolver(), body('BEM', { count: 0 }))).toEqual({ ok: true, value: undefined });
  });

  it('cut 0 or ≥ 50 % → error', () => {
    for (const cutPct of [0, 0.5, 0.7]) {
      const r = exchangerBaffles(resolver(), body('BEM', { cutPct, count: 1 }), OPTS);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.diagnostic.code).toBe('exchanger.baffle-cut-invalid');
    }
  });

  it('clearance ≥ shell ID → error', () => {
    const r = exchangerBaffles(resolver(), body('BEM', { cutPct: 0.25, count: 1 }), {
      shellClearanceMm: 136,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostic.code).toBe('exchanger.baffle-diameter-invalid');
  });

  it('no shell element → exchanger.shell-missing', () => {
    const r = exchangerBaffles(resolver(), body('BEM', { cutPct: 0.25, count: 1 }, { elements: [] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostic.code).toBe('exchanger.shell-missing');
  });

  it('tube count fails (no SPLIT-RING row): plates weighed without holes, warning with the reason', () => {
    const v = baffles(body('AES', { cutPct: 0.25, count: 2 }));
    expect(v.plates.holesTotal).toBe(0);
    expect(v.plates.groups[0]!.plates).toBe(2);
    expect(v.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'exchanger.baffle-holes-missing', severity: 'warning' }),
    );
  });

  it('bafflePlates is pure: hand-placed holes, no scaling when actual = estimated', () => {
    const r = bafflePlates({
      type: 'single',
      shellIdMm: 100,
      cut: 0.25,
      shellClearanceMm: 0,
      count: 2,
      holes: [
        { x: 0, y: 30 },
        { x: 0, y: 0 },
        { x: 0, y: -30 },
      ],
      ctlMm: 80,
      holesEstimated: 3,
      holesActual: 3,
      datasheet: false,
    });
    // d = 100 × 0.25 = 25: window up keeps y ≤ 25 → 2; window down keeps y ≥ −25 → 2. 1 × 2 + 1 × 2 = 4.
    expect(r.ok && r.value.holesTotal).toBe(4);
  });
});

// ── In the evaluation ──────────────────────────────────────────────────────────────────────────────────
// Default options: Ø = 136 − 5 = 131, R = 65.5; hole Ø = 19 + 0.8 = 19.8. Carbon steel ρ = 7850.
// Single, cut 25 %, 3 baffles, t 6: seg(65.5, 34) = 4290.25 × 1.0250175 − 34 × 55.984373 = 2494.112;
//   outline π·65.5² − 2494.112 = 13478.218 − 2494.112 = 10984.105 mm².
//   plates: 3 × 10984.105e-6 × 0.006 × 7850 = 1.552054 kg.
//   holes: 36 × π/4 × 19.8² = 36 × 307.9075 mm² → 36 × 307.9075e-6 × 0.006 × 7850 = 0.522088 kg.
//   line = 1.552054 − 0.522088 = 1.029966 kg.
const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: INDEX,
};
const EQ = uid('e0');

function run(b: ExchangerBody) {
  const eq = equipment({ id: EQ, type: 'exchanger', body: b });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}

describe('baffles in the evaluation', () => {
  const r = run(body('BEM', { cutPct: 0.25, count: 3 }));
  const line = r.lines.find((l) => l.id === baffleLineId(EQ));

  it('one line `<eq>:baffles`, welded-internal, sourced from the equipment', () => {
    expect(line).toBeDefined();
    expect(line).toMatchObject({
      source: 'elements',
      sourceId: EQ,
      category: 'welded-internal',
      label: 'Baffles × 3 (single-segmental)',
    });
  });

  it('plates − holes = 1.552054 − 0.522088 = 1.029966 kg', () => {
    const outline = PI * 65.5 ** 2 - circleSegmentArea(65.5, 34);
    const rho = 7850 * 0.006 * 1e-6;
    close(line!.finishedKg, 3 * outline * rho - 36 * (PI / 4) * 19.8 ** 2 * rho);
    expect(line!.finishedKg).toBeCloseTo(1.029966, 5);
    const plates = r.primitives!.find((p) => p.id === `${baffleLineId(EQ)}:plates`);
    const holes = r.primitives!.find((p) => p.id === `${baffleLineId(EQ)}:holes`);
    expect(plates?.finishedKg).toBeCloseTo(1.552054, 5);
    expect(holes?.finishedKg).toBeCloseTo(-0.522088, 5);
  });

  it('basis strings let a checker recompute: outline formula and the holes per baffle', () => {
    const plates = r.primitives!.find((p) => p.id === `${baffleLineId(EQ)}:plates`);
    const holes = r.primitives!.find((p) => p.id === `${baffleLineId(EQ)}:holes`);
    expect(plates?.basis).toContain('baffle A = π/4·131² − seg(R 65.5, d 34) = 0.01098 m² × t 6');
    expect(holes?.basis).toContain('tube holes 2 × 12 + 1 × 12');
  });

  it('the baffle material spec applies to plates and holes: 316L (ρ 8000) → 1.029966 × 8000/7850 = 1.049647 kg', () => {
    const rr = run(body('BEM', { cutPct: 0.25, count: 3, materialSpecId: 'sa-240-316l' }));
    const l = rr.lines.find((x) => x.id === baffleLineId(EQ));
    close(l!.finishedKg, (line!.finishedKg * 8000) / 7850);
    expect(l!.finishedKg).toBeCloseTo(1.049647, 5);
  });

  it('no count entered: no line and a warning on the equipment', () => {
    const rr = run(body('BEM', {}));
    expect(rr.lines.find((l) => l.id === baffleLineId(EQ))).toBeUndefined();
    expect(rr.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'exchanger.baffle-count-missing', sourceId: EQ }),
    );
  });

  it('is deterministic', () => {
    expect(run(body('BEM', { cutPct: 0.25, count: 3 }))).toEqual(r);
  });

  it('the bundle is complete: no evaluate.builder-missing; the tubes line is there too', () => {
    expect(r.diagnostics.map((d) => d.code)).not.toContain('evaluate.builder-missing');
    expect(r.lines.some((l) => l.id === `${EQ}:tubes`)).toBe(true);
  });

  it('tubeBundleItems hands its tube count to the baffles (one layout): same holes as computing it again', () => {
    const b = body('BEM', { cutPct: 0.25, count: 3 });
    const eq = equipment({ id: EQ, type: 'exchanger', body: b });
    const tb = tubeBundleItems({ equipment: eq, datasets: resolver() });
    expect(tb.tubeCount?.holesEstimated).toBe(13);
    const shared = exchangerBaffles(resolver(), b, { tubes: tb.tubeCount! });
    expect(shared).toEqual(exchangerBaffles(resolver(), b));
  });
});

// ADR-0134. Same bundle: baffle diameter 136 − 5 = 131, 13 holes.
describe('helical and rod baffles', () => {
  const plates = (type: 'helical' | 'rod', patch: Partial<ExchangerBody['baffles']>, tubes = {}) => {
    const r = exchangerBaffles(resolver(), body('BEM', { type, ...patch }, {}, tubes));
    if (!r.ok || !r.value) throw new Error('no baffles');
    return r.value;
  };

  it('helical: four quarter plates a turn, tilted by atan(pitch / (√2·D))', () => {
    // 3000 / 200 = 15 turns; tan β = 200 / (1.41421 × 131) = 1.079561 → β = 47.19°, 1/cos β = √(1 + 1.079561²) = 1.471540
    // quarter = π/16 × 131² × 1.471540 = 4958.5 mm²; 60 plates; 15 × 13 = 195 holes
    const v = plates('helical', { spacing: 200 });
    expect(v.count).toBe(15);
    expect(v.plates.helixDeg).toBeCloseTo(47.19, 2);
    const [g] = v.plates.groups;
    close(g!.areaMm2, (PI / 16) * 131 ** 2 * Math.sqrt(1 + (200 / (Math.SQRT2 * 131)) ** 2));
    expect(g!.areaMm2).toBeCloseTo(4958.5, 0);
    expect([g!.plates, v.plates.holesTotal]).toEqual([60, 195]);
    expect(v.cut).toBeUndefined();
  });

  it('helical: with the turns entered the pitch is the length of the bundle over them', () => {
    // 3000 / 10 turns = 300
    close(plates('helical', { count: 10 }).plates.helixDeg, (Math.atan(300 / (Math.SQRT2 * 131)) * 180) / PI);
  });

  it('rod: a flat ring and rods in every second lane, no holes', () => {
    // 3000 / 150 − 1 = 19 baffles; ring max(25, 0.03 × 136) = 25 wide: π/4 (131² − 81²) = 8325.2 mm²
    // rods Ø25 − 19 = 6: π/4 × 131² / 50 = 269.56 mm a baffle
    const v = plates('rod', { spacing: 150 });
    expect(v.count).toBe(19);
    close(v.plates.groups[0]!.areaMm2, (PI / 4) * (131 ** 2 - 81 ** 2));
    expect(v.plates.rods).toMatchObject({ diaMm: 6 });
    close(v.plates.rods!.lengthMm, ((PI / 4) * 131 ** 2) / 50);
    expect(v.plates.holesTotal).toBe(0);
  });

  it('rod: says when the layout has no straight lanes', () => {
    const v = plates('rod', { count: 5 }, { layoutDeg: 30 });
    expect(v.diagnostics.map((d) => d.code)).toContain('exchanger.rod-baffle-layout');
  });

  it('weighs both on an exchanger', () => {
    const kg = (type: 'helical' | 'rod', patch: Partial<ExchangerBody['baffles']>) => {
      const b = body('BEM', { type, ...patch });
      const eq = equipment({ id: uid('e0'), type: 'exchanger', body: b });
      const env: EvaluationEnvironment = {
        datasets: INDEX,
        materials: { families: FAMILIES, builtin: BUILTIN_SPECS },
      };
      const { result } = evaluateEquipment(createEvaluationContext(project([eq]), env), eq);
      return result.lines.find((l) => l.id === baffleLineId(eq.id))!.finishedKg;
    };
    // 60 × 4958.5 × 6 less 195 holes Ø19.8 × 6, × 7.85e-6 = 14.013 − 2.828 = 11.185 kg
    expect(kg('helical', { spacing: 200 })).toBeCloseTo(11.185, 2);
    // 19 × (8325.2 × 6 + π/4 × 6² × 269.56) × 7.85e-6 = 7.4503 + 1.1368 = 8.587 kg
    expect(kg('rod', { spacing: 150 })).toBeCloseTo(8.587, 2);
  });
});
