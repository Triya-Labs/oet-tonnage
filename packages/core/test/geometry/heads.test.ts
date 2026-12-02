// Heads (KERNEL §2): finished geometry, inside volume, blank, partial volumes, vessel compartments.
// Expected values are derived by hand in the comments (mm in, m² / m³ out; 1 m² = 10⁶ mm², 1 m³ = 10⁹ mm³).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HEAD_BLANK,
  circleSegmentAreaMm2,
  headGeometry,
  headHorizontalVolumeM3,
  headVolumeFromApexM3,
  horizontalConcentricFrustumVolumeM3,
  horizontalFrustumVolumeM3,
  vesselCompartment,
  type HeadInput,
} from '../../src/index';
import { headOffsetAreaMm2 } from '../../src/geometry/heads';

const PI = Math.PI;
const SERIES = [6, 8, 10, 12, 14, 16, 18, 20, 25, 30, 40, 50];

/** Relative closeness (most values here are π × a hand number). */
function rel(actual: number, expected: number, tol = 1e-9): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(expected)));
}

const HEMI: HeadInput = { type: 'head-hemi', diameter: 2000, thickness: 10 };
const ELLIP: HeadInput = { type: 'head-ellip', diameter: 2000, thickness: 12, straightFlange: 50 };
// Rc 1600, rk 100 on D 2000 chosen so the angles are a 3-4-5 triangle:
// c = R − rk = 900; sin α = c / (Rc − rk) = 900/1500 = 0.6, cos α = 0.8.
const TORI: HeadInput = {
  type: 'head-tori',
  diameter: 2000,
  thickness: 10,
  straightFlange: 40,
  crownRadius: 1600,
  knuckleRadius: 100,
};
const FLAT: HeadInput = { type: 'head-flat', diameter: 1000, thickness: 50 };

describe('headGeometry: hemispherical', () => {
  const g = headGeometry(HEMI, { plateSeriesMm: SERIES });

  it('depth, areas and inside volume', () => {
    expect(g.diagnostics).toEqual([]);
    // h = D/2 = 1000 mm
    expect(g.depthMm).toBe(1000);
    expect(g.outsideDepthMm).toBe(1010);
    // inside 2πR² = 2π × 1.0² = 2π m² (= π·D²/2); outside 2π × 1.01² = 2.0402π; mid 2π × 1.005² = 2.02005π
    rel(g.dish.areaInsideM2, 2 * PI);
    rel(g.dish.areaOutsideM2, 2.0402 * PI);
    rel(g.dish.areaMidM2, 2.02005 * PI);
    // V = π·D³/12 = π × 8/12 = (2/3)π m³
    rel(g.dish.volumeM3, (2 / 3) * PI);
  });

  it('finished solid volume is the exact shell between R and R + t', () => {
    // (2/3)π × (1.01³ − 1.0³) = (2/3)π × 0.030301 = 0.0202006667π m³ (× 7850 = 498.2 kg)
    rel(g.dish.solidVolumeM3, (2 / 3) * PI * 0.030301);
    rel(g.solidVolumeM3, g.dish.solidVolumeM3); // no straight flange
  });

  it('blank: area = mid area × (1 + thinning); ordered t = t / 0.9 rounded up to the plate series', () => {
    // A_blank = 2.02005π × 1.1 m² → Db = √(4·A/π) = √(8 × 1.005² × 1.1) = 1.005 × √8.8 = 2.981311 m
    rel(g.blankDiameterMm, 1005 * Math.sqrt(8.8));
    // 10 / 0.9 = 11.11 → 12 from the series
    expect(g.orderedThicknessMm).toBe(12);
    // π/4 × 2.981311² × 0.012 = π/4 × 8.888216 × 0.012 = 0.02666465π m³
    rel(g.blankSolidVolumeM3, (PI / 4) * (1.005 ** 2 * 8.8) * 0.012);
  });
});

describe('headGeometry: 2:1 ellipsoidal', () => {
  const g = headGeometry(ELLIP, { plateSeriesMm: SERIES });

  it('depth, areas and inside volume', () => {
    expect(g.diagnostics).toEqual([]);
    // h = D/4 = 500
    expect(g.depthMm).toBe(500);
    // Half oblate spheroid a = 1, b = 0.5 m: A = π·a² + π·b²/(2e)·ln((1 + e)/(1 − e)), e = √(1 − b²/a²) = √0.75
    // = π × (1 + 0.25/(2 × 0.8660254) × ln(1.8660254/0.1339746)) = π × (1 + 0.1443376 × 2.6339158)
    // = 1.3801730π = 4.335941 m² (= 1.08399·D², KERNEL's 1.084·D²)
    rel(g.dish.areaInsideM2, 1.380173 * PI, 1e-6);
    expect(g.dish.areaInsideM2 / 4).toBeCloseTo(1.084, 3);
    // V = π·D³/24 = π × 8/24 = π/3 m³
    rel(g.dish.volumeM3, PI / 3);
  });

  it('straight flange is a cylinder of length sf at the head diameter', () => {
    // inside π × 2.0 × 0.05 = 0.1π m²; outside π × 2.024 × 0.05 = 0.1012π; volume π × 1.0² × 0.05 = 0.05π m³
    rel(g.straightFlange.areaInsideM2, 0.1 * PI);
    rel(g.straightFlange.areaOutsideM2, 0.1012 * PI);
    rel(g.straightFlange.volumeM3, 0.05 * PI);
    // solid π × Dm × L × t = π × 2.012 × 0.05 × 0.012 = 0.0012072π m³
    rel(g.straightFlange.solidVolumeM3, 0.0012072 * PI);
    rel(g.volumeM3, PI / 3 + 0.05 * PI);
    rel(g.solidVolumeM3, g.dish.solidVolumeM3 + 0.0012072 * PI);
  });

  it('finished solid lies between inside-area × t and outside-area × t', () => {
    const lo = g.dish.areaInsideM2 * 0.012;
    const hi = g.dish.areaOutsideM2 * 0.012;
    expect(g.dish.solidVolumeM3).toBeGreaterThan(lo);
    expect(g.dish.solidVolumeM3).toBeLessThan(hi);
    // Mid-surface area × t equals the exact solid within t³ terms: |Δ| = π·t³/6 = π × 0.012³/6 = 9.0e-7 m³
    expect(Math.abs(g.dish.areaMidM2 * 0.012 - g.dish.solidVolumeM3)).toBeLessThan(1e-6);
  });

  it('blank Db = 1.24·D + 2·sf; ordered t = 12/0.9 → 14', () => {
    // 1.24 × 2000 + 2 × 50 = 2480 + 100 = 2580 mm
    rel(g.blankDiameterMm, 2580);
    // 12 / 0.9 = 13.33 → 14
    expect(g.orderedThicknessMm).toBe(14);
    // π/4 × 2.58² × 0.014 = π/4 × 6.6564 × 0.014 = 0.0232974π m³
    rel(g.blankSolidVolumeM3, (PI / 4) * 6.6564 * 0.014);
    expect(g.basis).toContain('approx.');
  });

  it('OD basis takes ID = OD − 2t', () => {
    const od = headGeometry({ ...ELLIP, diameter: 2024, basis: 'OD' });
    // 2024 − 2 × 12 = 2000
    expect(od.insideDiameterMm).toBe(2000);
    rel(od.dish.volumeM3, PI / 3);
  });
});

describe('headGeometry: torispherical', () => {
  const g = headGeometry(TORI, { plateSeriesMm: SERIES });

  it('depth from crown and knuckle radii', () => {
    expect(g.diagnostics).toEqual([]);
    // h = Rc − (Rc − rk)·cos α = 1600 − 1500 × 0.8 = 400; crown height Rc(1 − cos α) = 320, knuckle 80
    rel(g.depthMm, 400);
  });

  it('inside area: crown cap + knuckle torus band', () => {
    // crown 2π·Rc²·(1 − cos α) = 2π × 1600² × 0.2 = 1,024,000π mm²
    // knuckle 2π·rk·(c·(π/2 − α) + rk·cos α), π/2 − α = acos 0.6 = 0.9272952
    //   = 200π × (900 × 0.9272952 + 80) = 200π × 914.5657 = 182,913.14π mm²
    // total 1,206,913.14π mm² = 1.2069131π m² = 3.791629 m²
    rel(g.dish.areaInsideM2, 1.20691314 * PI, 1e-8);
  });

  it('inside volume: crown segment + knuckle by exact integration', () => {
    // crown: π·z²(3Rc − z)/3 at z = 320 → π × 102,400 × 4,480 / 3 = 152,917,333.3π mm³
    // knuckle (w = z − h from −80 to 0, r = c + √(rk² − w²)):
    //   π·[(c² + rk²)·80 − 80³/3 + 2c·(F(0) − F(−80))], F(w) = (w·√(rk² − w²) + rk²·asin(w/rk))/2
    //   F(−80) = (−80 × 60 − 10⁴ × 0.9272952)/2 = −7,036.476
    //   = π × (820,000 × 80 − 170,666.7 + 1,800 × 7,036.476) = π × (65,600,000 − 170,666.7 + 12,665,656.97)
    //   = 78,094,990.3π mm³
    // total 231,012,323.6π mm³ = 0.2310123236π m³ = 0.725747 m³
    rel(g.dish.volumeM3, 0.2310123236 * PI, 1e-9);
  });

  it('finished solid: offset surfaces (Rc + u, rk + u), area quadratic in u, Simpson exact', () => {
    // A(u) = 2π(Rc + u)²·0.2 + 2π(rk + u)·(900 × 0.9272952 + (rk + u) × 0.8), mm²
    // A(0) = 1,206,913.14π; A(5) = 1,223,308.80π; A(10) = 1,239,804.45π
    // solid = t·(A0 + 4·A5 + A10)/6 = 10 × 7,339,952.77π/6 = 12,233,254.6π mm³ = 0.0384319 m³ (× 7850 = 301.7 kg)
    rel(g.dish.solidVolumeM3, 0.038431902871, 1e-9);
  });

  it('blank Db = D + D/42 + 2·sf + 2/3·rk', () => {
    // 2000 + 47.619 + 80 + 66.667 = 2194.286 mm
    rel(g.blankDiameterMm, 2000 + 2000 / 42 + 80 + 200 / 3);
    // 10 / 0.9 = 11.1 → 12
    expect(g.orderedThicknessMm).toBe(12);
  });

  it('defaults Rc = D and rk = 0.06·D', () => {
    const d = headGeometry({ type: 'head-tori', diameter: 2000, thickness: 10 });
    expect(d.crownRadiusMm).toBe(2000);
    expect(d.knuckleRadiusMm).toBe(120);
    // sin α = (1000 − 120)/(2000 − 120) = 880/1880 = 0.4680851; cos α = √(1 − 0.2191036) = 0.8836834
    // h = 2000 − 1880 × 0.8836834 = 2000 − 1661.325 = 338.675 mm
    rel(d.depthMm, 338.675227416, 1e-9);
  });

  it('Rc = D/2 degenerates to a hemisphere', () => {
    const t = headGeometry({ ...HEMI, type: 'head-tori', crownRadius: 1000, knuckleRadius: 100 });
    const h = headGeometry(HEMI);
    expect(t.diagnostics).toEqual([]);
    rel(t.depthMm, 1000);
    rel(t.dish.areaInsideM2, h.dish.areaInsideM2);
    rel(t.dish.volumeM3, h.dish.volumeM3);
    rel(t.dish.solidVolumeM3, h.dish.solidVolumeM3);
  });
});

describe('headGeometry: flat', () => {
  it('a plate of π/4·D², no depth, no forming thinning', () => {
    const g = headGeometry(FLAT, { plateSeriesMm: SERIES });
    expect(g.diagnostics).toEqual([]);
    expect(g.depthMm).toBe(0);
    // π/4 × 1.0² = 0.25π m²; solid 0.25π × 0.05 = 0.0125π m³; volume 0
    rel(g.dish.areaInsideM2, 0.25 * PI);
    rel(g.dish.solidVolumeM3, 0.0125 * PI);
    expect(g.dish.volumeM3).toBe(0);
    // blank D + 2·sf = 1000; ordered t = 50 (no thinning, already in the series)
    expect(g.blankDiameterMm).toBe(1000);
    expect(g.orderedThicknessMm).toBe(50);
  });
});

describe('offset area is quadratic with leading coefficient 2π (Gauss–Bonnet)', () => {
  // For a dished head meeting the shell tangentially, A(u) = A0 + 2·M·u + 2π·u², so the second difference
  // A(2u) − 2·A(u) + A(0) = 2π·(2u)² − 2·2π·u² = 4π·u². At u = 10 mm: 400π mm².
  for (const input of [HEMI, ELLIP, TORI]) {
    it(input.type, () => {
      const g = headGeometry(input);
      const d2 = headOffsetAreaMm2(g, 20) - 2 * headOffsetAreaMm2(g, 10) + headOffsetAreaMm2(g, 0);
      rel(d2, 400 * PI, 1e-6);
    });
  }

  it('ellipse with b = a is the sphere: A(u) = 2π(R + u)²', () => {
    // a = b = 1000 handled as an ellipsoid with depth D/2 via the hemisphere
    const g = headGeometry(HEMI);
    // 2π × 1010² = 2,040,200π mm²
    rel(headOffsetAreaMm2(g, 10), 2_040_200 * PI);
  });
});

describe('headGeometry: diagnostics', () => {
  it('reports every bad input, weighs nothing and does not throw', () => {
    const g = headGeometry(
      { type: 'head-ellip', diameter: Number.NaN, thickness: -2, straightFlange: -1 },
      { sourceId: 'el1' },
    );
    const codes = g.diagnostics.map((d) => `${d.code}@${d.path}`);
    expect(codes).toEqual([
      'geometry.param-invalid@diameter',
      'geometry.param-negative@thickness',
      'geometry.param-negative@straightFlange',
    ]);
    expect(g.diagnostics.every((d) => d.sourceId === 'el1' && d.severity === 'error')).toBe(true);
    expect(g.solidVolumeM3).toBe(0);
    expect(g.volumeM3).toBe(0);
  });

  it('zero thickness and OD ≤ 2t are invalid', () => {
    expect(headGeometry({ ...HEMI, thickness: 0 }).diagnostics[0]?.code).toBe('geometry.invalid');
    const od = headGeometry({ ...HEMI, diameter: 20, basis: 'OD' });
    expect(od.diagnostics[0]?.code).toBe('geometry.invalid');
    expect(od.diagnostics[0]?.path).toBe('diameter');
  });

  it('torispherical radii out of range', () => {
    // rk > D/2
    const a = headGeometry({ ...TORI, knuckleRadius: 1200 });
    expect(a.diagnostics.map((d) => d.path)).toEqual(['knuckleRadius']);
    // Rc < D/2
    const b = headGeometry({ ...TORI, crownRadius: 900 });
    expect(b.diagnostics.map((d) => d.path)).toEqual(['crownRadius']);
    expect(b.diagnostics[0]?.code).toBe('geometry.invalid');
  });

  it('thinned thickness above the plate series is kept unrounded with a warning', () => {
    const g = headGeometry({ ...ELLIP, thickness: 48 }, { plateSeriesMm: SERIES });
    // 48 / 0.9 = 53.33 > 50 (largest)
    rel(g.orderedThicknessMm, 48 / 0.9);
    expect(g.diagnostics).toMatchObject([{ severity: 'warning', code: 'geometry.plate-series-exceeded' }]);
  });

  it('without a plate series the thinned thickness is not rounded', () => {
    rel(headGeometry(ELLIP).orderedThicknessMm, 12 / 0.9);
  });

  it('blank factors are options', () => {
    // thinning 0, factor 1.2, extra 30: Db = 1.2 × 2000 + 100 + 30 = 2530; t = 12
    const g = headGeometry(ELLIP, {
      blank: { thinningPct: 0, ellipFactor: 1.2, extraMm: 30 },
      plateSeriesMm: SERIES,
    });
    rel(g.blankDiameterMm, 2530);
    expect(g.orderedThicknessMm).toBe(12);
    expect(DEFAULT_HEAD_BLANK.thinningPct).toBe(0.1);
  });
});

describe('headVolumeFromApexM3 (vertical, from the apex)', () => {
  it('hemisphere cap π·z²(3R − z)/3', () => {
    // z = 500: π × 500² × 2500 / 3 = 208,333,333π mm³ = 0.2083333π m³
    rel(headVolumeFromApexM3(headGeometry(HEMI), 500), 0.208333333333 * PI);
  });

  it('ellipsoid segment π·a²·z²(3b − z)/(3b²)', () => {
    // a 1000, b 500, z 250: π × 10⁶ × 62,500 × 1,250 / 750,000 = 104,166,667π mm³ = 0.1041667π m³
    rel(headVolumeFromApexM3(headGeometry(ELLIP), 250), 0.104166666667 * PI);
  });

  it('torispherical in the crown and in the knuckle', () => {
    const g = headGeometry(TORI);
    // crown, z = 200: π × 200² × (4800 − 200)/3 = 61,333,333π mm³
    rel(headVolumeFromApexM3(g, 200), 0.061333333333 * PI);
    // knuckle, z = 360 (w = −40): crown 152,917,333.3π + π·[(820,000 × 40) − ((−40)³ − (−80)³)/3
    //   + 1800·(F(−40) − F(−80))], F(−40) = (−40 × 91.6515 − 10⁴ × 0.4115168)/2 = −3,890.614
    //   = π × (32,800,000 − 149,333.3 + 1800 × 3,145.862) = 38,313,217.5π → total 191,230,550.8π mm³
    rel(headVolumeFromApexM3(g, 360), 0.1912305508 * PI, 1e-9);
  });

  it('empty, full and clamped', () => {
    const g = headGeometry(TORI);
    expect(headVolumeFromApexM3(g, 0)).toBe(0);
    rel(headVolumeFromApexM3(g, 400), g.dish.volumeM3);
    rel(headVolumeFromApexM3(g, 900), g.dish.volumeM3);
    expect(headVolumeFromApexM3(g, -5)).toBe(0);
    expect(headVolumeFromApexM3(headGeometry(FLAT), 10)).toBe(0);
  });
});

describe('circleSegmentAreaMm2', () => {
  it('R 1000, level 500 from the bottom', () => {
    // s = y − R = −500; A = R²·acos(−s/R) + s·√(R² − s²) = 10⁶ × π/3 − 500 × 866.0254 = 614,184.85 mm²
    rel(circleSegmentAreaMm2(1000, 500), 1e6 * (PI / 3) - 500 * Math.sqrt(750000));
    expect(circleSegmentAreaMm2(1000, 0)).toBe(0);
    rel(circleSegmentAreaMm2(1000, 1000), 0.5e6 * PI);
    rel(circleSegmentAreaMm2(1000, 2000), 1e6 * PI);
  });
});

describe('headHorizontalVolumeM3 (horizontal, level from the bottom of the inside diameter)', () => {
  it('hemisphere: half a sphere cap, π·y²(3R − y)/6', () => {
    // y = 500: π × 250,000 × 2,500 / 6 = 104,166,667π mm³
    rel(headHorizontalVolumeM3(headGeometry(HEMI), 500), 0.104166666667 * PI);
  });

  it('ellipsoid: the hemisphere scaled by h/R', () => {
    // 0.1041667π × 500/1000 = 0.0520833π m³
    rel(headHorizontalVolumeM3(headGeometry(ELLIP), 500), 0.052083333333 * PI);
  });

  for (const input of [HEMI, ELLIP, TORI, FLAT]) {
    it(`${input.type}: empty, half and full`, () => {
      const g = headGeometry(input);
      expect(headHorizontalVolumeM3(g, 0)).toBe(0);
      rel(headHorizontalVolumeM3(g, g.insideDiameterMm), g.dish.volumeM3);
      rel(headHorizontalVolumeM3(g, g.insideDiameterMm / 2), g.dish.volumeM3 / 2, 1e-9);
    });
  }

  it('torispherical numerical integration matches the hemisphere closed form when Rc = D/2', () => {
    const t = headGeometry({ ...HEMI, type: 'head-tori', crownRadius: 1000, knuckleRadius: 100 });
    const h = headGeometry(HEMI);
    for (const y of [100, 300, 700, 1650])
      rel(headHorizontalVolumeM3(t, y), headHorizontalVolumeM3(h, y), 1e-9);
  });

  it('torispherical is within 0.1 % of an independent brute-force sum (KERNEL §2)', () => {
    const g = headGeometry(TORI);
    // Independent check: Σ over 2000 axial slices × 2000 vertical strips of the inside cross-sections.
    const R = 1000;
    const rAt = (z: number): number =>
      z <= 320 ? Math.sqrt(2 * 1600 * z - z * z) : 900 + Math.sqrt(100 * 100 - (z - 400) ** 2);
    const brute = (y: number): number => {
      const nz = 2000;
      const ny = 2000;
      let v = 0;
      for (let i = 0; i < nz; i++) {
        const z = ((i + 0.5) / nz) * 400;
        const r = rAt(z);
        let a = 0;
        for (let j = 0; j < ny; j++) {
          const yy = ((j + 0.5) / ny) * y - R; // height relative to the axis
          if (Math.abs(yy) < r) a += 2 * Math.sqrt(r * r - yy * yy);
        }
        v += a * (y / ny) * (400 / nz);
      }
      return v * 1e-9;
    };
    for (const y of [150, 300, 1500]) {
      const got = headHorizontalVolumeM3(g, y);
      expect(Math.abs(got / brute(y) - 1)).toBeLessThan(1e-3);
    }
  });
});

describe('horizontalFrustumVolumeM3 (axis horizontal, bottom line level: an eccentric flat-bottom cone)', () => {
  // V = L/(r2 − r1) × [G(r2) − G(r1)], G(r) = πr³/3 for r ≤ y/2 (circle under the level), else
  // F(r) = (r³/3)·acos(1 − y/r) − w^{5/2}/(12y²) + (2/9)·w^{3/2} + y²·w^{1/2}/12 with w = 2yr − y².
  it('r 500 → 1000 over 1000, level 1000 (small end just full)', () => {
    // G(500) = π × 500³/3 = 4.1666667e7·π (r = y/2). F(1000): w = 2e6 − 1e6 = 1e6, acos(0) = π/2,
    //   F = (1e9/3)(π/2) − 1e15/(12e6) + (2/9)·1e9 + 1e6 × 1e3/12 = π·1e9/6 + (2/9)·1e9.
    // V = 1000/500 × (π·1e9/6 + 2e9/9 − π·1.25e8/3) = 1e9 × (0.25π + 4/9) mm³ = 1.2298426 m³
    rel(horizontalFrustumVolumeM3(500, 1000, 1000, 1000), 0.25 * PI + 4 / 9, 1e-12);
  });

  it('r 500 → 1000 over 1000, level 600 (both ends partial)', () => {
    // y = 600. F(1000): w = 1.2e6 − 3.6e5 = 8.4e5, acos(1 − 0.6) = 1.1592795,
    //   333333333.3 × 1.1592795 − 8.4e5^2.5/(12 × 3.6e5) + (2/9) × 8.4e5^1.5 + 3.6e5 × 916.515/12
    //   = 386426493.6 − 149697472.7 + 171082825.9 + 27495454.2 = 435307301.0
    // F(500): w = 6e5 − 3.6e5 = 2.4e5, acos(1 − 1.2) = 1.7721542,
    //   41666666.7 × 1.7721542 − 6531972.6 + 26127890.6 + 14696938.5 = 108132616.7
    // V = 2 × (435307301.0 − 108132616.7) = 654349368.5 mm³ = 0.65434937 m³
    rel(horizontalFrustumVolumeM3(500, 1000, 1000, 600), 0.6543493685473, 1e-11);
  });

  it('full above the large end; empty at or below 0; the ends may be given either way round', () => {
    // full: π·L·(r1² + r1·r2 + r2²)/3 = π × 1 × (0.25 + 0.5 + 1)/3 = 0.5833333π m³
    rel(horizontalFrustumVolumeM3(500, 1000, 1000, 2000), 0.583333333333 * PI, 1e-12);
    rel(horizontalFrustumVolumeM3(500, 1000, 1000, 2500), 0.583333333333 * PI, 1e-12);
    expect(horizontalFrustumVolumeM3(500, 1000, 1000, 0)).toBe(0);
    expect(horizontalFrustumVolumeM3(500, 1000, 1000, -5)).toBe(0);
    rel(horizontalFrustumVolumeM3(1000, 500, 1000, 600), 0.6543493685473, 1e-11);
  });

  it('equal radii is a horizontal cylinder: segment area × L', () => {
    // r 1000, level 500: segment 0.614184849 m² (see the drum case below) × 2 m
    rel(horizontalFrustumVolumeM3(1000, 1000, 2000, 500), 0.614184849 * 2, 1e-8);
  });
});

describe('horizontalConcentricFrustumVolumeM3 (axis horizontal, concentric: a reducer in a horizontal vessel)', () => {
  // Level y from the bottom of the larger end; the axis is at R = max(r1, r2), s = y − R. Cross-sections are circles
  // of radius r(x), linear in x, centred on the axis, so V = L/(r2 − r1)·∫ A(r, s) dr, A = r²·acos(−s/r) + s·√(r² − s²).
  // Antiderivative (by parts on r²·acos(−s/r), then ∫ r²/√w and ∫ √w, w = r² − s²):
  //   H(r) = (r³/3)·acos(−s/r) + (2s/3)·r·√w − (s³/3)·ln((r + √w)/|s|)   for r > |s|,
  //   G(r) = πr³/3 (s > 0) or 0 (s < 0) for r ≤ |s| (circle wholly below / above the level); continuous at r = |s|.
  // Worked in metres below (r 0.5 → 1, L 1, so L/(r2 − r1) = 2).
  it('r 500 → 1000 over 1000, level at the axis (1000): half the frustum', () => {
    // s = 0: H(r) = (r³/3)(π/2) → V = 2 × (π/6)(1 − 0.125) = 0.2916667π m³ (= ½ × 0.5833333π)
    rel(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, 1000), (7 / 24) * PI, 1e-12);
  });

  it('level 500 (s = −0.5: the small end just dry)', () => {
    // G(0.5) = 0 (r = |s|). H(1): acos(0.5) = π/3, √w = √0.75 = 0.8660254, ln((1 + 0.8660254)/0.5) = ln(2 + √3)
    //   = (1/3)(π/3) + (−1/3)(0.8660254) + (0.125/3)·ln(2 + √3) = π/9 − √3/6 + ln(2 + √3)/24
    // V = 2·H(1) = 2π/9 − √3/3 + ln(2 + √3)/12 = 0.6981317 − 0.5773503 + 0.1097465 = 0.2305279 m³
    const v = (2 * PI) / 9 - Math.sqrt(3) / 3 + Math.log(2 + Math.sqrt(3)) / 12;
    rel(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, 500), v, 1e-12);
    rel(v, 0.230527923019, 1e-10);
  });

  it('level 400 (below the small end: s = −0.6)', () => {
    // H(1): acos(0.6) = 0.9272952, √w = 0.8, ln((1 + 0.8)/0.6) = ln 3 = 1.0986123
    //   = 0.3090984 − 0.4 × 0.8 + 0.072 × 1.0986123 = 0.3090984 − 0.32 + 0.0791001 = 0.0681985; V = 2 × that
    rel(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, 400), 0.136396981569, 1e-10);
  });

  it('level 1500 (s = +0.5) is the full frustum less the level-500 volume (symmetry about the axis)', () => {
    // G(0.5) = π/24. H(1): acos(−0.5) = 2π/3 → 2π/9 + √3/6 − ln(2 + √3)/24
    // V = 2 × (2π/9 + √3/6 − ln(2 + √3)/24 − π/24) = 13π/36 + √3/3 − ln(2 + √3)/12 = 1.6020678 m³
    //   and 0.5833333π − 0.2305279 = 1.8325957 − 0.2305279 = 1.6020678 ✓
    const v = (13 * PI) / 36 + Math.sqrt(3) / 3 - Math.log(2 + Math.sqrt(3)) / 12;
    rel(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, 1500), v, 1e-12);
    rel(v + 0.230527923019, 0.583333333333 * PI, 1e-10);
  });

  it("full at or above the large end's top, empty at or below 0, either way round; equal radii is a cylinder", () => {
    // full: π·L·(r1² + r1·r2 + r2²)/3 = 0.5833333π m³
    rel(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, 2000), 0.583333333333 * PI, 1e-12);
    rel(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, 2600), 0.583333333333 * PI, 1e-12);
    expect(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, 0)).toBe(0);
    expect(horizontalConcentricFrustumVolumeM3(500, 1000, 1000, -5)).toBe(0);
    rel(horizontalConcentricFrustumVolumeM3(1000, 500, 1000, 500), 0.230527923019, 1e-10);
    // r 1000, level 500: segment 0.614184849 m² × 2 m
    rel(horizontalConcentricFrustumVolumeM3(1000, 1000, 2000, 500), 0.614184849 * 2, 1e-8);
  });
});

describe('vesselCompartment', () => {
  it('horizontal drum: 2:1 heads (sf 50) + shell 4000', () => {
    const c = vesselCompartment({
      orientation: 'horizontal',
      segments: [
        { kind: 'head', head: ELLIP },
        { kind: 'cylinder', diameter: 2024, basis: 'OD', thickness: 12, length: 4000 },
        { kind: 'head', head: ELLIP },
      ],
    });
    expect(c.diagnostics).toEqual([]);
    const comp = c.compartment!;
    expect(comp.levelRangeMm).toEqual({ min: 0, max: 2000 });
    // full = 2 × π/3 + π × 1.0² × (4.0 + 2 × 0.05) = (0.666667 + 4.1)π = 4.7666667π m³
    rel(comp.fullVolumeM3, (2 / 3 + 4.1) * PI);
    rel(comp.volumeAtLevelM3(2000), (2 / 3 + 4.1) * PI);
    rel(comp.volumeAtLevelM3(1000), ((2 / 3 + 4.1) * PI) / 2, 1e-9);
    expect(comp.volumeAtLevelM3(0)).toBe(0);
    // y = 500: heads 2 × 0.0520833π = 0.1041667π; shell 0.61418485 m² × 4.1 m = 2.5181579 m³
    rel(comp.volumeAtLevelM3(500), 0.104166666667 * PI + 0.614184849 * 4.1, 1e-8);
  });

  it('vertical: 2:1 bottom head, shell 3000, 2:1 top head; level from the bottom tangent line', () => {
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [
        { kind: 'head', head: ELLIP },
        { kind: 'cylinder', diameter: 2000, thickness: 12, length: 3000 },
        { kind: 'head', head: ELLIP },
      ],
    });
    const comp = c.compartment!;
    // min = −h = −500; max = sf 50 + 3000 + sf 50 + h 500 = 3600
    expect(comp.levelRangeMm).toEqual({ min: -500, max: 3600 });
    expect(comp.volumeAtLevelM3(-500)).toBe(0);
    // level −250 → bottom head from apex z = 250: 0.1041667π
    rel(comp.volumeAtLevelM3(-250), 0.104166666667 * PI);
    // level 0 → full bottom dish π/3; level 1000 → π/3 + π × 1.0² × 1.0 = 4π/3
    rel(comp.volumeAtLevelM3(0), PI / 3);
    rel(comp.volumeAtLevelM3(1000), (4 / 3) * PI);
    // level 3300: 200 above the top TL (3100) → top dish below = π/3 − cap(500 − 200 = 300)
    //   cap(300) = π × 1 × 0.09 × (1.5 − 0.3)/(3 × 0.25) = 0.144π m³
    //   total = π × (1/3 + 3.1 + 1/3 − 0.144) = 3.6226667π m³
    rel(comp.volumeAtLevelM3(3300), 3.622666666667 * PI);
    rel(comp.fullVolumeM3, (2 / 3 + 3.1) * PI);
  });

  it('vertical with a cone: frustum partial volume', () => {
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [
        { kind: 'cylinder', diameter: 2000, thickness: 10, length: 1000 },
        { kind: 'cone', diameter: 2000, diameter2: 1000, thickness: 10, length: 1000 },
      ],
    });
    const comp = c.compartment!;
    expect(comp.levelRangeMm).toEqual({ min: 0, max: 2000 });
    // level 1500: cylinder π × 1.0² × 1.0 = π; cone to 500: r = 750,
    //   π·h·(r1² + r1·r2 + r2²)/3 = π × 0.5 × (1 + 0.75 + 0.5625)/3 = 0.3854167π m³
    rel(comp.volumeAtLevelM3(1500), PI + 0.385416666667 * PI);
    // full cone: π × 1.0 × (1 + 0.5 + 0.25)/3 = 0.5833333π
    rel(comp.fullVolumeM3, PI + 0.583333333333 * PI);
  });

  // Silo / hopper (M7 item 2, ADR-0084): a 60° hopper cone first in the stack, widening upwards from the outlet.
  // Outlet ID 400, top ID 4000, wall 60° from horizontal → h = (4000 − 400)/2 × tan 60° = 1800√3 = 3117.6914536 mm.
  const HOPPER_H = 1800 * Math.sqrt(3);
  it('silo: 60° hopper cone first (outlet at the datum), shell 2000, flat roof; levels inside the cone', () => {
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [
        { kind: 'cone', diameter: 400, diameter2: 4000, thickness: 10, length: HOPPER_H },
        { kind: 'cylinder', diameter: 4000, thickness: 8, length: 2000 },
        { kind: 'head', head: { type: 'head-flat', diameter: 4000, thickness: 8 } },
      ],
    });
    expect(c.diagnostics).toEqual([]);
    const comp = c.compartment!;
    // datum = the outlet (start of the first element); flat roof adds no depth → max = 3117.6914536 + 2000
    expect(comp.levelRangeMm.min).toBe(0);
    rel(comp.levelRangeMm.max, HOPPER_H + 2000);
    expect(comp.volumeAtLevelM3(0)).toBe(0);
    // level 1000 (inside the cone): r = 200 + 1000/tan 60° = 200 + 577.3502692 = 777.3502692 mm
    //   frustum π·h·(r1² + r1·r + r²)/3 = π × 1.0 × (0.04 + 0.1554701 + 0.6042734)/3 = 0.2665812π m³
    //   cross-check, apex cone below the outlet at a = 200·tan 60° = 346.41016 mm (r = z/√3):
    //   π/9 × ((a + 1000)³ − a³) × 1e-9 = π/9 × (2.4392013 − 0.0415692) = 0.2665812π m³
    rel(comp.volumeAtLevelM3(1000), 0.266581164949 * PI);
    // cone full: π × 3.1176915 × (0.04 + 0.4 + 4.0)/3 = 4.6141834π m³ (= π/9 × ((a + h)³ − a³), a + h = 3464.1016)
    rel(comp.volumeAtLevelM3(HOPPER_H), 4.614183351363 * PI);
    // level h + 1000: cone + π × 2.0² × 1.0 = (4.6141834 + 4)π m³
    rel(comp.volumeAtLevelM3(HOPPER_H + 1000), (4.614183351363 + 4) * PI);
    // full: cone + π × 2.0² × 2.0 = (4.6141834 + 8)π = 12.6141834π m³ (a flat head holds nothing)
    rel(comp.fullVolumeM3, (4.614183351363 + 8) * PI);
  });

  it('silo: an OD-basis hopper cone uses ID = OD − 2t at both ends', () => {
    // OD 420 → 4020, t 10 → ID 400 → 4000: the same frustum as above, 4.6141834π m³ full
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [
        { kind: 'cone', diameter: 420, diameter2: 4020, basis: 'OD', thickness: 10, length: HOPPER_H },
      ],
    });
    rel(c.compartment!.fullVolumeM3, 4.614183351363 * PI);
    // half the height, 1558.8457 mm: r = 200 + 900 = 1100 mm →
    //   π × 1.5588457 × (0.04 + 0.22 + 1.21)/3 = π × 1.5588457 × 0.49 = 0.7638344π m³
    rel(c.compartment!.volumeAtLevelM3(HOPPER_H / 2), 1.558845726812 * 0.49 * PI);
  });

  it('silo: flat bottom, shell 3000, flat roof (a flat-bottom bin)', () => {
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [
        { kind: 'head', head: { type: 'head-flat', diameter: 4000, thickness: 10 } },
        { kind: 'cylinder', diameter: 4000, thickness: 8, length: 3000 },
        { kind: 'head', head: { type: 'head-flat', diameter: 4000, thickness: 8 } },
      ],
    });
    const comp = c.compartment!;
    // levels 0 … 3000 from the bottom plate; π × 2² × 3 = 12π m³; at 750: 3π m³
    expect(comp.levelRangeMm).toEqual({ min: 0, max: 3000 });
    rel(comp.fullVolumeM3, 12 * PI);
    rel(comp.volumeAtLevelM3(750), 3 * PI);
  });

  it('horizontal, flat bottom (kettle): shell 1000 Ø1000, cone Ø1000 → Ø2000 over 1000, shell 2000 Ø2000, 2:1 head', () => {
    const c = vesselCompartment({
      orientation: 'horizontal',
      bottom: 'flat',
      segments: [
        { kind: 'cylinder', diameter: 1000, thickness: 10, length: 1000 },
        { kind: 'cone', diameter: 1000, diameter2: 2000, thickness: 10, length: 1000 },
        { kind: 'cylinder', diameter: 2000, thickness: 12, length: 2000 },
        { kind: 'head', head: ELLIP },
      ],
    });
    expect(c.diagnostics).toEqual([]);
    const comp = c.compartment!;
    // Range 0 … the largest ID 2000, every element standing on the bottom line.
    expect(comp.levelRangeMm).toEqual({ min: 0, max: 2000 });
    // full = π·0.25·1 + 0.5833333π + π·1·2 + (straight flange π·1·0.05 + dish π/3)
    //      = π × (0.25 + 0.5833333 + 2 + 0.05 + 0.3333333) = 3.2166667π m³ (the upright stack's volume)
    rel(comp.fullVolumeM3, 3.216666666667 * PI);
    // level 1000: port shell full 0.25π; cone 0.25π + 4/9 (case above); kettle shell + flange half of
    //   π × 2.05 = 1.025π; dish half π/6 → 0.25π + 0.25π + 4/9 + 1.025π + 0.1666667π = 1.6916667π + 0.4444444
    rel(comp.volumeAtLevelM3(1000), 1.691666666667 * PI + 4 / 9);
    // level 500: port shell half π·0.25/2 = 0.125π; cone (all partial) as horizontalFrustumVolumeM3;
    //   kettle shell + flange: segment of r 1000 at 500 = 0.614184849 m² × 2.05 m; one 2:1 dish at 500 =
    //   0.0520833π (half the drum case's two dishes).
    const y = 500;
    const parts =
      0.125 * PI + horizontalFrustumVolumeM3(500, 1000, 1000, y) + 0.614184849 * 2.05 + 0.0520833333333 * PI;
    rel(comp.volumeAtLevelM3(y), parts, 1e-8);
    expect(comp.volumeAtLevelM3(0)).toBe(0);
  });

  it('a flat bottom changes nothing for one diameter', () => {
    const segs = [
      { kind: 'head' as const, head: ELLIP },
      { kind: 'cylinder' as const, diameter: 2024, basis: 'OD' as const, thickness: 12, length: 4000 },
      { kind: 'head' as const, head: ELLIP },
    ];
    const a = vesselCompartment({ orientation: 'horizontal', segments: segs }).compartment!;
    const b = vesselCompartment({ orientation: 'horizontal', bottom: 'flat', segments: segs }).compartment!;
    for (const y of [0, 333, 1000, 1700, 2000]) rel(b.volumeAtLevelM3(y), a.volumeAtLevelM3(y), 1e-12);
  });

  // Horizontal concentric reducer (issue #168, ADR-0099): hemi Ø2000 – shell Ø2000 × 2000 – cone Ø2000 → Ø1000 over
  // 1000 – shell Ø1000 × 1000 – hemi Ø1000, all ID basis, one axis; levels 0 … 2000 from the bottom of the largest ID.
  // A smaller element's own level is y − (1000 − its R).
  const REDUCER = [
    { kind: 'head' as const, head: HEMI },
    { kind: 'cylinder' as const, diameter: 2000, thickness: 10, length: 2000 },
    { kind: 'cone' as const, diameter: 2000, diameter2: 1000, thickness: 10, length: 1000 },
    { kind: 'cylinder' as const, diameter: 1000, thickness: 10, length: 1000 },
    { kind: 'head' as const, head: { type: 'head-hemi' as const, diameter: 1000, thickness: 10 } },
  ];
  it('horizontal with a concentric cone: elements on one axis, levels from the bottom of the largest ID', () => {
    const c = vesselCompartment({ orientation: 'horizontal', segments: REDUCER });
    expect(c.diagnostics).toEqual([]);
    const comp = c.compartment!;
    expect(comp.levelRangeMm).toEqual({ min: 0, max: 2000 });
    // full = hemi 2π/3 + π·1²·2 + cone 0.5833333π + π·0.5²·1 + hemi (2π/3)·0.125
    //      = π × (0.6666667 + 2 + 0.5833333 + 0.25 + 0.0833333) = 3.5833333π m³
    rel(comp.fullVolumeM3, 3.583333333333 * PI);
    // level 1000 (the common axis): every element half full → 1.7916667π
    rel(comp.volumeAtLevelM3(1000), 1.791666666667 * PI, 1e-12);
    // level 500: big hemi πy²(3R − y)/6 = π × 0.25 × 2.5/6 = 0.1041667π; big shell segment 0.614184849 m² × 2 m;
    //   cone 0.2305279 (concentric case above, ends reversed); small shell and hemi at their own level 0 → 0
    const v500 = 0.104166666667 * PI + 0.614184849 * 2 + 0.230527923019;
    rel(comp.volumeAtLevelM3(500), v500, 1e-8);
    // level 1500 = full − level 500 (symmetry about the axis); the small shell (own level 1000) and hemi are full
    rel(comp.volumeAtLevelM3(1500), 3.583333333333 * PI - v500, 1e-8);
    expect(comp.volumeAtLevelM3(0)).toBe(0);
  });

  it('a horizontal cone alone: levels 0 … its larger ID', () => {
    const c = vesselCompartment({
      orientation: 'horizontal',
      segments: [{ kind: 'cone', diameter: 2000, diameter2: 1000, thickness: 10, length: 1000 }],
    }).compartment!;
    expect(c.levelRangeMm).toEqual({ min: 0, max: 2000 });
    rel(c.fullVolumeM3, 0.583333333333 * PI, 1e-12);
    rel(c.volumeAtLevelM3(500), 0.230527923019, 1e-10);
  });

  it('a flat bottom keeps a horizontal cone eccentric (kettle), unlike the concentric default', () => {
    // Same full volume (Cavalieri); at level 1000 the eccentric cone (r 500 → 1000 on one bottom line) holds
    // 0.25π + 4/9 (case above), the concentric one half its volume, 0.2916667π.
    const segs = [{ kind: 'cone' as const, diameter: 1000, diameter2: 2000, thickness: 10, length: 1000 }];
    const a = vesselCompartment({ orientation: 'horizontal', segments: segs }).compartment!;
    const b = vesselCompartment({ orientation: 'horizontal', bottom: 'flat', segments: segs }).compartment!;
    rel(a.volumeAtLevelM3(1000), (7 / 24) * PI, 1e-12);
    rel(b.volumeAtLevelM3(1000), 0.25 * PI + 4 / 9, 1e-12);
  });

  // Mid-stack heads (issue #168, ADR-0099): a head between other segments divides the stack. It faces +z like a top
  // head (straight flange, then dish, KERNEL §16.8): its dish closes the compartment before it; the next segment
  // starts at its outside apex (depth + t), and the head's metal holds nothing.
  it('vertical: a 2:1 head in mid-stack divides two compartments; the next shell starts at its outside apex', () => {
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [
        { kind: 'cylinder', diameter: 2000, thickness: 12, length: 1000 },
        { kind: 'head', head: ELLIP },
        { kind: 'cylinder', diameter: 2000, thickness: 12, length: 1000 },
      ],
    });
    expect(c.diagnostics).toEqual([
      expect.objectContaining({ severity: 'info', code: 'geometry.stack-divider', path: 'segments.1' }),
    ]);
    const comp = c.compartment!;
    // shell 0 … 1000; straight flange 1000 … 1050; dish 1050 … 1550 inside apex, 1562 outside (t 12); shell 1562 … 2562
    expect(comp.levelRangeMm).toEqual({ min: 0, max: 2562 });
    // full = π·1²·(1.0 + 0.05) + π/3 + π·1²·1.0 = 2.3833333π m³
    rel(comp.fullVolumeM3, 2.383333333333 * PI);
    // level 1300, 250 above the head's tangent line: π × 1.05 + (π/3 − cap(250)),
    //   cap(z) = π·a²·z²(3b − z)/(3b²) = π × 0.0625 × 1.25/0.75 = 0.1041667π → 1.05π + 0.2291667π = 1.2791667π
    rel(comp.volumeAtLevelM3(1300), 1.279166666667 * PI);
    // level 1556 (in the head's metal): the lower compartment full, 1.3833333π; the upper one empty
    rel(comp.volumeAtLevelM3(1556), 1.383333333333 * PI);
    // level 2000: + π·1²·(2.000 − 1.562) = 0.438π → 1.8213333π
    rel(comp.volumeAtLevelM3(2000), 1.821333333333 * PI);
  });

  it('vertical: a flat head in mid-stack is a partition plate t thick', () => {
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [
        { kind: 'cylinder', diameter: 2000, thickness: 10, length: 1000 },
        { kind: 'head', head: { type: 'head-flat', diameter: 2000, thickness: 20 } },
        { kind: 'cylinder', diameter: 2000, thickness: 10, length: 1000 },
      ],
    });
    const comp = c.compartment!;
    // 0 … 1000 liquid, 1000 … 1020 plate, 1020 … 2020 liquid: full 2π; level 1010 → π; 1520 → 1.5π
    expect(comp.levelRangeMm).toEqual({ min: 0, max: 2020 });
    rel(comp.fullVolumeM3, 2 * PI);
    rel(comp.volumeAtLevelM3(1010), PI);
    rel(comp.volumeAtLevelM3(1520), 1.5 * PI);
  });

  it('horizontal: a mid-stack dished partition adds its dish and straight flange at every level', () => {
    const c = vesselCompartment({
      orientation: 'horizontal',
      segments: [
        { kind: 'head', head: ELLIP },
        { kind: 'cylinder', diameter: 2000, thickness: 12, length: 1000 },
        { kind: 'head', head: ELLIP },
        { kind: 'cylinder', diameter: 2000, thickness: 12, length: 1000 },
        { kind: 'head', head: ELLIP },
      ],
    });
    expect(c.diagnostics.map((d) => d.code)).toEqual(['geometry.stack-divider']);
    const comp = c.compartment!;
    // full = 3 dishes π/3 + π·1²·(2 × 1.0 + 3 × 0.05) = (1 + 2.15)π = 3.15π m³
    rel(comp.fullVolumeM3, 3.15 * PI);
    // level 500: 3 × 0.0520833π (one 2:1 dish at 500, drum case) + 0.614184849 m² × 2.15 m
    rel(comp.volumeAtLevelM3(500), 3 * 0.0520833333333 * PI + 0.614184849 * 2.15, 1e-8);
  });

  it('refuses stacks it cannot model', () => {
    // A horizontal stack must meet at each joint: a change of diameter needs a cone.
    const mismatch = vesselCompartment({
      orientation: 'horizontal',
      segments: [
        { kind: 'head', head: ELLIP },
        { kind: 'cylinder', diameter: 2100, thickness: 10, length: 1000 },
      ],
    });
    expect(mismatch.compartment).toBeUndefined();
    expect(mismatch.diagnostics[0]).toMatchObject({ code: 'geometry.stack-invalid', path: 'segments.1' });
    const jump = vesselCompartment({
      orientation: 'horizontal',
      segments: [
        { kind: 'cone', diameter: 2000, diameter2: 1000, thickness: 10, length: 1000 },
        { kind: 'cylinder', diameter: 1200, thickness: 10, length: 1000 },
      ],
    });
    expect(jump.diagnostics[0]).toMatchObject({ code: 'geometry.stack-invalid', path: 'segments.1' });

    const empty = vesselCompartment({ orientation: 'vertical', segments: [] });
    expect(empty.compartment).toBeUndefined();

    const bad = vesselCompartment({
      orientation: 'vertical',
      segments: [{ kind: 'cylinder', diameter: 2000, thickness: 10, length: -1 }],
    });
    expect(bad.diagnostics[0]).toMatchObject({ code: 'geometry.param-negative', path: 'segments.0.length' });
  });

  it('is deterministic', () => {
    const stack = {
      orientation: 'horizontal' as const,
      segments: [
        { kind: 'head' as const, head: TORI },
        { kind: 'cylinder' as const, diameter: 2000, thickness: 10, length: 3000 },
        { kind: 'head' as const, head: TORI },
      ],
    };
    const a = vesselCompartment(stack).compartment!;
    const b = vesselCompartment(stack).compartment!;
    expect(a.volumeAtLevelM3(733)).toBe(b.volumeAtLevelM3(733));
  });
});
