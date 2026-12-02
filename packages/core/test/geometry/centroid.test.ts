// Centroid formulas (docs/KERNEL.md §16.14, ADR-0111). Expected values are derived by hand in the comments (mm).
import { describe, expect, it } from 'vitest';
import {
  circleSegmentBelow,
  integrateGL,
  levelAxisCentroidMm,
  solidOfRevolutionCentroid,
  surfaceOfRevolutionCentroid,
  vesselCompartment,
  type StackSegment,
} from '../../src/index';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, abs = 1e-6): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected)).toBeLessThan(abs);
}

describe('surfaceOfRevolutionCentroid (thin shell)', () => {
  it('cylinder r 500 from 0 to 2000: A = π·1000·2000 = 2π·10⁶ mm², z̄ = 1000', () => {
    const c = surfaceOfRevolutionCentroid([
      { z: 0, r: 500 },
      { z: 2000, r: 500 },
    ]);
    close(c?.areaMm2, 2e6 * PI, 1e-3);
    close(c?.zMm, 1000);
  });

  it('cone r 1000 → 500 over 1000: s = √(1000² + 500²) = 1118.034, A = π·1500·s; z̄ = 1000·(1000 + 2·500)/(3·1500) = 444.444', () => {
    const c = surfaceOfRevolutionCentroid([
      { z: 0, r: 1000 },
      { z: 1000, r: 500 },
    ]);
    close(c?.areaMm2, PI * 1500 * Math.hypot(1000, 500), 1e-3);
    close(c?.zMm, 2000000 / 4500);
  });

  it('a flat disc r 500 at z = −10: A = π·500² (a segment from r 0 to r 500), z̄ = −10', () => {
    const c = surfaceOfRevolutionCentroid([
      { z: -10, r: 0 },
      { z: -10, r: 500 },
    ]);
    close(c?.areaMm2, PI * 250000, 1e-3);
    close(c?.zMm, -10);
  });

  it('hemispherical surface R 1000, apex at −1000: centroid R/2 below the flat face (Archimedes), z̄ ≈ −500', () => {
    // 64 chords: the polyline's centroid is within 0.1 % of R of the exact −500.
    const pts = Array.from({ length: 65 }, (_, i) => {
      const b = ((PI / 2) * i) / 64;
      return { z: -1000 * Math.cos(b), r: 1000 * Math.sin(b) };
    });
    close(surfaceOfRevolutionCentroid(pts)?.zMm, -500, 1);
  });

  it('no area → undefined', () => {
    expect(surfaceOfRevolutionCentroid([{ z: 0, r: 0 }])).toBeUndefined();
    expect(
      surfaceOfRevolutionCentroid([
        { z: 0, r: 0 },
        { z: 100, r: 0 },
      ]),
    ).toBeUndefined();
  });
});

describe('solidOfRevolutionCentroid', () => {
  it('cone from the apex (r 0) to r 300 over 900: V = π·900·300²/3 = 27·10⁶π mm³, z̄ = ¾·900 = 675', () => {
    const c = solidOfRevolutionCentroid([
      { z: 0, r: 0 },
      { z: 900, r: 300 },
    ]);
    close(c?.volumeMm3, 27e6 * PI, 1e-2);
    close(c?.zMm, 675);
  });

  it('cylinder r 1000 from −500 to 1500: z̄ = 500; frustum + cylinder combine by volume', () => {
    close(
      solidOfRevolutionCentroid([
        { z: -500, r: 1000 },
        { z: 1500, r: 1000 },
      ])?.zMm,
      500,
    );
    // Cone apex 0 … 900 (27e6π at 675) then cylinder r 300 from 900 to 1900 (π·300²·1000 = 90e6π at 1400):
    // z̄ = (27·675 + 90·1400) / 117 = (18225 + 126000) / 117 = 1232.6923.
    close(
      solidOfRevolutionCentroid([
        { z: 0, r: 0 },
        { z: 900, r: 300 },
        { z: 1900, r: 300 },
      ])?.zMm,
      144225 / 117,
    );
  });
});

describe('integrateGL and levelAxisCentroidMm', () => {
  it('integrates a cubic exactly: ∫₀² x³ dx = 4', () => {
    close(
      integrateGL((x) => x ** 3, 0, 2, 1),
      4,
      1e-12,
    );
  });

  it('a prism (V = h): h̄ = 2000 − (2000²/2)/2000 = 1000, the middle', () => {
    close(
      levelAxisCentroidMm((h) => h, 0, 2000),
      1000,
    );
  });

  it('a hemispherical bowl R 1000 filled to its rim: V = πh²(3R − h)/3; ∫₀ᴿ V dh = πR⁴/4, V(R) = 2πR³/3 → h̄ = R − 3R/8 = 625', () => {
    const R = 1000;
    close(
      levelAxisCentroidMm((h) => (PI * h * h * (3 * R - h)) / 3, 0, R),
      625,
      1e-6,
    );
  });

  it('a full sphere D 2000 from its lowest point: the centre, 1000; nothing below the level → undefined', () => {
    const vol = (y: number) => (PI * y * y * (3000 - y)) / 3;
    close(levelAxisCentroidMm(vol, 0, 2000), 1000, 1e-6);
    expect(levelAxisCentroidMm(vol, 0, 0)).toBeUndefined();
  });
});

describe('circleSegmentBelow', () => {
  it('half circle r 1000 (s = 0): A = π·10⁶/2, moment −(2/3)·10⁹ → centroid −4r/3π = −424.413', () => {
    const c = circleSegmentBelow(1000, 0);
    close(c.areaMm2, (PI * 1e6) / 2, 1e-3);
    close(c.momentMm3 / c.areaMm2, (-4 * 1000) / (3 * PI), 1e-9);
  });

  it('whole and empty circles', () => {
    expect(circleSegmentBelow(1000, 1000)).toEqual({ areaMm2: PI * 1e6, momentMm3: 0 });
    expect(circleSegmentBelow(1000, -1000)).toEqual({ areaMm2: 0, momentMm3: 0 });
  });

  it('s = 500 (three quarters of the height): A = r²·acos(−0.5) + 500·√750000 = 10⁶·2π/3 + 433012.7', () => {
    // moment = −(2/3)·(750000)^{3/2} = −(2/3)·6.4952e8 = −4.33013e8.
    const c = circleSegmentBelow(1000, 500);
    close(c.areaMm2, (1e6 * 2 * PI) / 3 + 500 * Math.sqrt(750000), 1e-3);
    close(c.momentMm3, (-2 / 3) * 750000 ** 1.5, 1e-3);
  });
});

describe('vesselCompartment centroidAtLevelMm (stack coordinates)', () => {
  const ellip: StackSegment = {
    kind: 'head',
    head: { type: 'head-ellip', diameter: 2000, basis: 'ID', thickness: 10, straightFlange: 0 },
  };
  const hemi: StackSegment = {
    kind: 'head',
    head: { type: 'head-hemi', diameter: 2000, basis: 'ID', thickness: 10, straightFlange: 0 },
  };
  const cyl = (L: number): StackSegment => ({
    kind: 'cylinder',
    diameter: 2000,
    basis: 'ID',
    thickness: 10,
    length: L,
  });

  it('vertical 2:1 drum ID 2000, shell 3000, full: symmetric about the middle, 1500 from the bottom TL', () => {
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [ellip, cyl(3000), ellip],
    }).compartment!;
    const g = c.centroidAtLevelMm(c.levelRangeMm.max);
    close(g?.axialMm, 1500, 0.01);
    close(g?.upMm, 0);
  });

  it('vertical, level 1500: bottom dish π/3·10⁹ mm³ at −3b/8 = −187.5 (b = 500) + shell 1.5π·10⁹ at 750 → 579.545', () => {
    // (π/3·(−187.5) + 1.5π·750) / (π/3 + 1.5π) = (−62.5 + 1125) / 1.833333 = 579.5455.
    const c = vesselCompartment({
      orientation: 'vertical',
      segments: [ellip, cyl(3000), ellip],
    }).compartment!;
    close(c.centroidAtLevelMm(1500)?.axialMm, 1062.5 / (1 / 3 + 1.5), 0.01);
  });

  it('horizontal cylinder ID 2000 × 3000 half full (level 1000): axial 1500, 4r/3π = 424.413 below the axis', () => {
    const c = vesselCompartment({ orientation: 'horizontal', segments: [cyl(3000)] }).compartment!;
    const g = c.centroidAtLevelMm(1000);
    close(g?.axialMm, 1500, 1e-6);
    close(g?.upMm, -4000 / (3 * PI), 1e-6);
  });

  it('horizontal hemi head + shell 2000, full: (2π/3·10⁹ at −3R/8 = −375, 2π·10⁹ at 1000) → 656.25 on the axis', () => {
    // (2/3·(−375) + 2·1000) / (2/3 + 2) = 1750 / (8/3) = 656.25.
    const c = vesselCompartment({ orientation: 'horizontal', segments: [hemi, cyl(2000)] }).compartment!;
    const g = c.centroidAtLevelMm(2000);
    close(g?.axialMm, 656.25, 0.05);
    close(g?.upMm, 0, 1e-6);
  });

  it('same, half full: axial unchanged; up (2/3·(−375) + 2·(−424.413)) / (8/3) = −412.06', () => {
    // Lower quarter-sphere centroid 3R/8 below the axis, half cylinder 4R/3π below it; volumes halve alike.
    const c = vesselCompartment({ orientation: 'horizontal', segments: [hemi, cyl(2000)] }).compartment!;
    const g = c.centroidAtLevelMm(1000);
    close(g?.axialMm, 656.25, 0.05);
    close(g?.upMm, ((2 / 3) * -375 + 2 * (-4000 / (3 * PI))) / (8 / 3), 0.05);
  });

  it('nothing below the level → undefined', () => {
    const c = vesselCompartment({ orientation: 'vertical', segments: [cyl(3000)] }).compartment!;
    expect(c.centroidAtLevelMm(0)).toBeUndefined();
  });
});
