// Tube layout generator and count estimator (docs/KERNEL.md §6.2, ADR-0056). Small layouts are counted by
// hand: every expected hole is listed in the comment with its centre and the circle check against the
// centre limit Rc = (OTL − OD)/2. Most cases use OTL 120 mm, tube OD 19 mm, so Rc = (120 − 19)/2 = 50.5 mm,
// Rc² = 2550.25 mm².
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TUBE_LAYOUT,
  tubeCountFormula,
  tubeLanes,
  tubeLayout,
  type TubeLayoutInput,
} from '../../src/index';

const base: TubeLayoutInput = {
  otlMm: 120,
  tubeOdMm: 19,
  pitchMm: 25,
  layoutDeg: 90,
  passes: 1,
  uTube: false,
  laneWidthMm: 10,
};

function layout(patch: Partial<TubeLayoutInput>) {
  const r = tubeLayout({ ...base, ...patch });
  if (!r.ok) throw new Error(r.diagnostic.message);
  return r.value;
}

const key = (p: { x: number; y: number }) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;

describe('tubeLanes', () => {
  it('1 pass: no lanes', () => {
    expect(tubeLanes(base)).toEqual([]);
  });

  it('2 passes: one horizontal lane at y = 0, half width = lane/2 + OD/2 = 5 + 9.5 = 14.5', () => {
    expect(tubeLanes({ ...base, passes: 2 })).toEqual([
      { axis: 'h', offsetMm: 0, halfWidthMm: 14.5, role: 'pass' },
    ]);
  });

  it('4 passes: horizontal + vertical centre lanes (quadrants)', () => {
    expect(tubeLanes({ ...base, passes: 4 })).toEqual([
      { axis: 'h', offsetMm: 0, halfWidthMm: 14.5, role: 'pass' },
      { axis: 'v', offsetMm: 0, halfWidthMm: 14.5, role: 'pass' },
    ]);
  });

  it('6 passes (straight tubes): two equal-area horizontal lanes + a vertical centre lane (3 × 2)', () => {
    // Chords at ±d cut the centre circle (Rc 50.5) into thirds: Rc²·acos(d/Rc) − d·√(Rc² − d²) = π·Rc²/3,
    // i.e. acos(t) − t·√(1 − t²) = π/3 = 1.0472 with t = d/Rc → t = 0.26493 (acos 1.30266 − 0.26493 × 0.96427
    // = 1.30266 − 0.25546 = 1.04720), d = 0.26493 × 50.5 = 13.379.
    const lanes = tubeLanes({ ...base, passes: 6 });
    expect(lanes.map((l) => l.axis)).toEqual(['h', 'h', 'v']);
    expect(lanes[0]!.offsetMm).toBeCloseTo(13.379, 3);
    expect(lanes[1]!.offsetMm).toBeCloseTo(-13.379, 3);
    expect(lanes[2]!.offsetMm).toBe(0);
  });

  it('8 passes (straight tubes): three equal-area horizontal lanes (0, ±d) + a vertical centre lane (4 × 2)', () => {
    // Quarters: acos(t) − t·√(1 − t²) = π/4 = 0.7854 → t = 0.40397 (acos 1.15494 − 0.40397 × 0.91477
    // = 1.15494 − 0.36954 = 0.78540), d = 0.40397 × 50.5 = 20.40.
    const lanes = tubeLanes({ ...base, passes: 8 });
    expect(lanes.map((l) => l.axis)).toEqual(['h', 'h', 'h', 'v']);
    expect(lanes[0]!.offsetMm).toBeCloseTo(20.4, 1);
    expect(lanes[1]!.offsetMm).toBe(0);
    expect(lanes[2]!.offsetMm).toBeCloseTo(-20.4, 1);
  });

  it('6-pass U-tubes keep the centre bend lane + vertical lanes at x = −Rc + i·2Rc/3 = ±16.833', () => {
    // 2Rc/3 = 101/3 = 33.667; −50.5 + 33.667 = −16.833; −50.5 + 67.333 = 16.833.
    const lanes = tubeLanes({ ...base, passes: 6, uTube: true, minBendRadiusMm: 20 });
    expect(lanes.map((l) => [l.axis, l.role])).toEqual([
      ['h', 'u-bend'],
      ['v', 'pass'],
      ['v', 'pass'],
    ]);
    expect(lanes[1]!.offsetMm).toBeCloseTo(-16.8333, 3);
    expect(lanes[2]!.offsetMm).toBeCloseTo(16.8333, 3);
  });

  it('3 passes (straight tubes): two vertical lanes at x = −Rc + i·2Rc/3', () => {
    const lanes = tubeLanes({ ...base, passes: 3 });
    expect(lanes.map((l) => l.axis)).toEqual(['v', 'v']);
    expect(lanes[0]!.offsetMm).toBeCloseTo(-16.8333, 3);
  });

  it('U-tubes: the centre lane is the U-bend lane, half width = max(lane/2 + OD/2, min bend radius)', () => {
    // max(14.5, 20) = 20; default bend radius 1.5 × OD = 28.5 → max(14.5, 28.5) = 28.5.
    expect(tubeLanes({ ...base, passes: 2, uTube: true, minBendRadiusMm: 20 })).toEqual([
      { axis: 'h', offsetMm: 0, halfWidthMm: 20, role: 'u-bend' },
    ]);
    expect(tubeLanes({ ...base, passes: 2, uTube: true })[0]!.halfWidthMm).toBeCloseTo(28.5, 9);
    expect(DEFAULT_TUBE_LAYOUT.minBendRadiusFactor).toBe(1.5);
  });
});

describe('tubeLayout', () => {
  it('90° square, 1 pass: 13 holes', () => {
    // Grid (25i, 25j) centred on the axis; inside when 625(i² + j²) ≤ 2550.25 → i² + j² ≤ 4.08:
    // (0,0); (±1,0), (0,±1); (±1,±1); (±2,0), (0,±2) → 1 + 4 + 4 + 4 = 13. (±1,±2): 5 > 4.08 out.
    const l = layout({});
    expect(l.holeCount).toBe(13);
    expect(l.tubeCount).toBe(13);
    expect(l.ctlMm).toBe(101);
    expect(l.compartmentHoles).toEqual([13]);
    expect(new Set(l.holes.map(key)).has('0.000,50.000')).toBe(true);
  });

  it('90° square, 2 passes, lane 10: rows anchored at the lane edge y = ±14.5, ±39.5 → 12 holes', () => {
    // y = 14.5: x² ≤ 2550.25 − 210.25 = 2340 → |x| ≤ 48.4 → x = 0, ±25 (3).
    // y = 39.5: x² ≤ 2550.25 − 1560.25 = 990 → |x| ≤ 31.5 → x = 0, ±25 (3).
    // y = 64.5 > 50.5. Top 6, bottom mirrored 6 → 12.
    const l = layout({ passes: 2 });
    expect(l.holeCount).toBe(12);
    expect(l.compartmentHoles).toEqual([6, 6]);
    expect(l.holes.map(key).sort()).toEqual(
      [
        '-25.000,14.500',
        '0.000,14.500',
        '25.000,14.500',
        '-25.000,39.500',
        '0.000,39.500',
        '25.000,39.500',
        '-25.000,-14.500',
        '0.000,-14.500',
        '25.000,-14.500',
        '-25.000,-39.500',
        '0.000,-39.500',
        '25.000,-39.500',
      ].sort(),
    );
  });

  it('90° square, 4 passes: quadrants anchored at both lane edges → 3 per quadrant, 12', () => {
    // Quadrant +,+: centres (14.5 + 25i, 14.5 + 25j): (14.5,14.5) r² = 420.5; (39.5,14.5) and (14.5,39.5)
    // r² = 1770.5; (39.5,39.5) r² = 3120.5 > 2550.25 out. 3 × 4 = 12.
    const l = layout({ passes: 4 });
    expect(l.holeCount).toBe(12);
    expect(l.compartmentHoles).toEqual([3, 3, 3, 3]);
  });

  it('90° square, 3 passes: outer columns anchored at the lane, middle band centred → 3 + 5 + 3 = 11', () => {
    // Lanes x = ±16.833, half width 14.5. Left band x ≤ −31.333: x = −31.333, y² ≤ 2550.25 − 981.8 = 1568.5
    // → |y| ≤ 39.6 → y = 0, ±25 (3); x = −56.3 out. Right band mirrored (3).
    // Middle band −2.333 ≤ x ≤ 2.333 (span 4.667 < pitch) → one column at x = 0: y = 0, ±25, ±50 (5).
    const l = layout({ passes: 3 });
    expect(l.holeCount).toBe(11);
    expect(l.compartmentHoles).toEqual([3, 5, 3]);
  });

  it('90° square, 6 passes, lane 0 (half width = OD/2 = 9.5): 3 + 3 / 2 + 2 / 3 + 3 = 16 holes', () => {
    // Lanes y = ±13.379, x = 0. Bands: top y ≥ 22.879, middle −3.879 … 3.879, bottom y ≤ −22.879;
    // left x ≤ −9.5, right x ≥ 9.5 (columns ±9.5, ±34.5).
    // Top, rows 22.879 (y² 523.4) and 47.879 (y² 2292.4): (9.5, 22.879) r² 613.7, (34.5, 22.879) 1713.7,
    // (9.5, 47.879) 2382.7 ≤ 2550.25; (34.5, 47.879) 3482.6 out → 3 a side.
    // Middle, one row anchored at its low edge y = −3.879 (y² 15.0): x = ±9.5 (105.3), ±34.5 (1205.3);
    // ±59.5 out → 2 a side. Bottom mirrors the top (anchored at −22.879 going down) → 3 a side.
    const l = layout({ passes: 6, laneWidthMm: 0 });
    expect(l.holeCount).toBe(16);
    expect(l.compartmentHoles).toEqual([3, 3, 2, 2, 3, 3]);
  });

  it('30° triangular, 1 pass: 19 holes', () => {
    // Rows y = j·b, b = 25·√3/2 = 21.651; odd rows shifted 12.5.
    // j = 0: x = 0, ±25, ±50 (|x| ≤ 50.5) → 5.
    // j = ±1: y² = 468.75, x² ≤ 2081.5 → |x| ≤ 45.6 → x = ±12.5, ±37.5 → 4 × 2 = 8.
    // j = ±2: y² = 1875, x² ≤ 675.25 → |x| ≤ 26.0 → x = 0, ±25 → 3 × 2 = 6.
    // j = ±3: y = 64.95 > 50.5. Total 5 + 8 + 6 = 19.
    expect(layout({ layoutDeg: 30 }).holeCount).toBe(19);
  });

  it('60° rotated triangular is the 30° layout turned 90°', () => {
    const l30 = layout({ layoutDeg: 30 });
    const l60 = layout({ layoutDeg: 60 });
    expect(l60.holeCount).toBe(19);
    expect(l60.holes.map((p) => key({ x: p.y, y: p.x })).sort()).toEqual(l30.holes.map(key).sort());
  });

  it('45° rotated square, 1 pass: 13 holes', () => {
    // a = 25√2 = 35.355 along rows, rows b = a/2 = 17.678 apart, odd rows shifted a/2: the points
    // (17.678m, 17.678n) with m + n even. Inside when m² + n² ≤ (50.5/17.678)² = 8.16:
    // (0,0); (±1,±1) 4; (±2,0), (0,±2) 4; (±2,±2) 4 (8 ≤ 8.16) → 13. (±3,±1) = 10 out.
    expect(layout({ layoutDeg: 45 }).holeCount).toBe(13);
  });

  it('impingement plate removes the tubes above it', () => {
    // Plate 80 wide, 6 thick, its top corners on the OTL circle (R 60): top face y = √(60² − 40²) = 44.72,
    // bottom face 38.72. A tube is removed when its top y + 9.5 > 38.72, i.e. y > 29.22.
    // From the 13 of the 1-pass square only (0, 50) goes → 12.
    const l = layout({ impingement: { widthMm: 80, thicknessMm: 6 } });
    expect(l.holeCount).toBe(12);
    expect(l.impingementCutMm).toBeCloseTo(29.221, 3);
    expect(new Set(l.holes.map(key)).has('0.000,50.000')).toBe(false);
  });

  it('U-tubes, 2 passes, min bend radius 20: 8 holes = 4 U-tubes with bends from the layout', () => {
    // Bend lane half width max(14.5, 20) = 20. Rows y = ±20, ±45.
    // y = 20: x² ≤ 2550.25 − 400 = 2150.25 → |x| ≤ 46.4 → x = 0, ±25 (3).
    // y = 45: x² ≤ 2550.25 − 2025 = 525.25 → |x| ≤ 22.9 → x = 0 (1).
    // 4 holes a side, legs paired (x, y) ↔ (x, −y): 4 U-tubes, bend radius = y.
    // Bend length Σ π·R = π(3·20 + 45) = 105π = 329.867 mm; mean R = 105/4 = 26.25.
    const l = layout({ passes: 2, uTube: true, minBendRadiusMm: 20 });
    expect(l.holeCount).toBe(8);
    expect(l.tubeCount).toBe(4);
    expect(l.uTube).toBeDefined();
    expect(l.uTube!.legHoles).toBe(4);
    expect(l.uTube!.minBendRadiusMm).toBe(20);
    expect(l.uTube!.maxBendRadiusMm).toBe(45);
    expect(l.uTube!.meanBendRadiusMm).toBeCloseTo(26.25, 9);
    expect(l.uTube!.bendLengthTotalMm).toBeCloseTo(329.867, 3);
  });

  it('U-tubes drop the leg whose partner the impingement plate removed', () => {
    // As above with the plate of the impingement case (cut y > 29.22): (0, 45) goes, so (0, −45) has no
    // partner and is dropped → 6 holes, 3 U-tubes of R 20, bends 3·π·20 = 188.496 mm.
    const l = layout({
      passes: 2,
      uTube: true,
      minBendRadiusMm: 20,
      impingement: { widthMm: 80, thicknessMm: 6 },
    });
    expect(l.holeCount).toBe(6);
    expect(l.tubeCount).toBe(3);
    expect(l.uTube!.bendLengthTotalMm).toBeCloseTo(188.496, 3);
  });

  it('rejects a pitch not larger than the tube OD, odd U-tube passes and a non-integer pass count', () => {
    const bad = (patch: Partial<TubeLayoutInput>) => {
      const r = tubeLayout({ ...base, ...patch });
      return r.ok ? undefined : r.diagnostic.code;
    };
    expect(bad({ pitchMm: 19 })).toBe('exchanger.pitch-too-small');
    expect(bad({ uTube: true, passes: 1 })).toBe('exchanger.u-tube-passes');
    expect(bad({ uTube: true, passes: 3 })).toBe('exchanger.u-tube-passes');
    expect(bad({ passes: 0 })).toBe('exchanger.passes-invalid');
    expect(bad({ otlMm: 15 })).toBe('exchanger.otl-too-small');
  });

  it('is deterministic', () => {
    expect(layout({ layoutDeg: 30, passes: 4 })).toEqual(layout({ layoutDeg: 30, passes: 4 }));
  });
});

describe('tubeCountFormula (test oracle and fallback)', () => {
  it('1 pass square: π/4·Dc²/p² = π·50.5²/625 = 12.818', () => {
    // π × 2550.25 = 8011.85; / 625 = 12.819.
    const f = tubeCountFormula(base);
    expect(f.holes).toBeCloseTo(12.819, 3);
    expect(f.tubeCount).toBe(12);
  });

  it('2 passes: lane strip = chord 101 × (2·14.5 − 25) = 404 mm²', () => {
    // (8011.85 − 404) / 625 = 12.173 → 12, a multiple of 2.
    const f = tubeCountFormula({ ...base, passes: 2 });
    expect(f.holes).toBeCloseTo(12.173, 3);
    expect(f.tubeCount).toBe(12);
  });

  it('4 passes: two strips less their crossing, rounded down to a multiple of 4', () => {
    // 8011.85 − 404 − 404 + 4·4 = 7219.85; / 625 = 11.552 → 8.
    const f = tubeCountFormula({ ...base, passes: 4 });
    expect(f.holes).toBeCloseTo(11.552, 3);
    expect(f.tubeCount).toBe(8);
  });

  it('30° triangular cell p²·√3/2, calibration factor applied', () => {
    // 8011.85 / (625 × 0.866025) = 8011.85 / 541.266 = 14.802; × 0.9 = 13.322.
    expect(tubeCountFormula({ ...base, layoutDeg: 30 }).holes).toBeCloseTo(14.802, 3);
    expect(tubeCountFormula({ ...base, layoutDeg: 30 }, 0.9).holes).toBeCloseTo(13.322, 3);
  });

  it('U-tubes: holes / 2 rounded down', () => {
    // Bend lane half width 20: strip 101 × (40 − 25) = 1515; (8011.85 − 1515)/625 = 10.395 → 5 U-tubes.
    const f = tubeCountFormula({ ...base, passes: 2, uTube: true, minBendRadiusMm: 20 });
    expect(f.holes).toBeCloseTo(10.395, 3);
    expect(f.tubeCount).toBe(5);
  });

  it('impingement removes the segment of the centre circle above the cut', () => {
    // Cut y = 29.221; segment of Rc 50.5: Rc²·acos(y/Rc) − y·√(Rc² − y²)
    // = 2550.25 × acos(0.57864) − 29.221 × √(2550.25 − 853.89) = 2550.25 × 0.95378 − 29.221 × 41.187
    // = 2432.4 − 1203.5 = 1228.9; (8011.85 − 1228.9)/625 = 10.853.
    const f = tubeCountFormula({ ...base, impingement: { widthMm: 80, thicknessMm: 6 } });
    expect(f.holes).toBeCloseTo(10.853, 2);
  });
});

describe('generator against the area oracle on full-size bundles', () => {
  // A real-size bundle: shell ID 1000, OTL 976, ¾″ tubes (19.05) on 23.81 (30°) or 25.4 (90°).
  const big: TubeLayoutInput = {
    otlMm: 976,
    tubeOdMm: 19.05,
    pitchMm: 23.81,
    layoutDeg: 30,
    passes: 2,
    uTube: false,
    laneWidthMm: 16,
  };
  const cases: Partial<TubeLayoutInput>[] = [
    { passes: 1 },
    { passes: 2 },
    { passes: 4 },
    { passes: 6 },
    { layoutDeg: 90, pitchMm: 25.4, passes: 2 },
    { layoutDeg: 45, pitchMm: 25.4, passes: 4 },
    { layoutDeg: 60, passes: 4 },
    { passes: 2, uTube: true },
    { layoutDeg: 90, pitchMm: 25.4, passes: 4, uTube: true },
    { passes: 2, impingement: { widthMm: 300, thicknessMm: 10 } },
  ];
  for (const c of cases) {
    it(`within 2 % of the oracle: ${JSON.stringify(c)}`, () => {
      const input = { ...big, ...c };
      const r = tubeLayout(input);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const f = tubeCountFormula(input);
      expect(Math.abs(r.value.holeCount - f.holes) / f.holes).toBeLessThan(0.02);
    });
  }
});
