// Formula helpers behind the primitives (KERNEL §1). Expected values derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  coneSlantMm,
  helixLengthMm,
  pipeKgPerM,
  polygonAreaMm2,
  polygonPerimeterMm,
  revolveSolidVolumeMm3,
  revolveSurfaceAreaMm2,
  sphereChordHeightMm,
} from '../../src/index';

describe('pipeKgPerM', () => {
  it('equals the ASME B36.10M constant 0.0246615·(OD − t)·t at ρ 7850', () => {
    // π × 7850 × 10⁻⁶ = 0.02466150; B36.10M plain-end mass W = 0.0246615·(D − t)·t
    // (100 − 10) × 10 = 900 → 0.0246615 × 900 = 22.19535 kg/m
    expect(pipeKgPerM(100, 10, 7850)).toBeCloseTo(22.19535, 4);
    expect(Math.abs(pipeKgPerM(100, 10, 7850) / (0.0246615 * 900) - 1)).toBeLessThan(1e-6);
  });

  it('scales with ρ/7850', () => {
    // ρ 8000: 22.19535 × 8000/7850 = 22.61947 kg/m (= 7.2·π)
    expect(pipeKgPerM(100, 10, 8000)).toBeCloseTo(7.2 * Math.PI, 10);
  });

  it('wall = OD/2 is a solid bar: π/4·OD²·ρ', () => {
    // (50 − 25) × 25 = 625 → π × 7850 × 625 × 10⁻⁶ = 4.90625·π; solid π/4 × 0.05² × 7850 = 4.90625·π ✓
    expect(pipeKgPerM(50, 25, 7850)).toBeCloseTo(4.90625 * Math.PI, 10);
  });
});

describe('polygon helpers', () => {
  it('shoelace area is orientation-independent and ignores a repeated closing point', () => {
    const ccw: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 3],
    ];
    // ½ × 4 × 3 = 6
    expect(polygonAreaMm2(ccw)).toBe(6);
    expect(polygonAreaMm2([...ccw].reverse())).toBe(6);
    expect(polygonAreaMm2([...ccw, [0, 0]])).toBe(6);
  });

  it('perimeter closes the polygon', () => {
    // 3-4-5 triangle: 4 + 3 + 5 = 12
    expect(
      polygonPerimeterMm([
        [0, 0],
        [4, 0],
        [4, 3],
      ]),
    ).toBe(12);
    // repeating the first point adds a zero-length segment: still 12
    expect(
      polygonPerimeterMm([
        [0, 0],
        [4, 0],
        [4, 3],
        [0, 0],
      ]),
    ).toBe(12);
  });
});

describe('coneSlantMm', () => {
  it('3-4-5', () => {
    // Δr = (2000 − 1200)/2 = 400, h = 300 → √(300² + 400²) = 500
    expect(coneSlantMm(2000, 1200, 300)).toBe(500);
  });
  it('h = 0 is a flat ring of width Δr', () => {
    expect(coneSlantMm(1000, 600, 0)).toBe(200);
  });
});

describe('sphereChordHeightMm', () => {
  it('z = √(R² − (d/2)²)', () => {
    // R 5000, d 6000 → √(25e6 − 9e6) = 4000
    expect(sphereChordHeightMm(5000, 6000)).toBe(4000);
    expect(sphereChordHeightMm(5000, 0)).toBe(5000);
    expect(sphereChordHeightMm(5000, 10000)).toBe(0);
  });
});

describe('helixLengthMm', () => {
  it('zero pitch is n circumferences', () => {
    // 3 × π × 1000 = 3000·π mm
    expect(helixLengthMm(1000, 0, 3)).toBeCloseTo(3000 * Math.PI, 9);
  });
  it('one turn is the hypotenuse of circumference and pitch', () => {
    // Dm = 1000/π → circumference 1000; p = 750 → √(1000² + 750²) = 1250
    expect(helixLengthMm(1000 / Math.PI, 750, 1)).toBeCloseTo(1250, 9);
  });
});

describe('revolve helpers', () => {
  it('Pappus surface of a fine semicircle polyline approaches a sphere, 4πR²', () => {
    // R = 1000 mm → 4π × 10⁶ mm²; an inscribed 720-segment polyline is short by ≈ (π/720)²/6 ≈ 3·10⁻⁶
    const n = 720;
    const profile: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const a = (Math.PI * i) / n;
      profile.push([1000 * Math.sin(a), -1000 * Math.cos(a)]);
    }
    const a = revolveSurfaceAreaMm2(profile, 360);
    expect(Math.abs(a / (4e6 * Math.PI) - 1)).toBeLessThan(1e-5);
  });

  it('Pappus volume of a rectangle is the annulus volume', () => {
    // r 400…500, z 0…100: V = π × (500² − 400²) × 100 = π × 90 000 × 100 = 9·10⁶·π mm³
    const v = revolveSolidVolumeMm3(
      [
        [400, 0],
        [500, 0],
        [500, 100],
        [400, 100],
      ],
      360,
    );
    expect(v).toBeCloseTo(9e6 * Math.PI, 3);
  });

  it('sweep scales linearly', () => {
    // a 90° sweep of the line r 100, z 0 → 1000: ¼ × 2π × 100 × 1000 = 50 000·π mm²
    expect(
      revolveSurfaceAreaMm2(
        [
          [100, 0],
          [100, 1000],
        ],
        90,
      ),
    ).toBeCloseTo(5e4 * Math.PI, 6);
  });
});
