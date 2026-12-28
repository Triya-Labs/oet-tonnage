// Thickness for full vacuum (docs/KERNEL.md §20.4, ADR-0143). Expected values by hand in the comments; two published
// cases check the formulas against a test and against a code calculation.
import { describe, expect, it } from 'vitest';
import { cylinderCollapseMPa, vacuumCylinderMm, vacuumHeadMm } from '../../src/helper/vacuum';

/** 1 psi in MPa and 1 in in mm, to state the published cases as printed. */
const PSI = 0.006894757;
const IN = 25.4;

describe('cylinderCollapseMPa', () => {
  it('by hand: D 2000, t 10, L 6000, E 200 000', () => {
    // s = 0.005; s^2.5 = 0.005² × √0.005 = 2.5e-5 × 0.0707107 = 1.767767e-6; (0.91)^0.75 = 0.931713
    // 2.42 × 200000 / 0.931713 = 519473.3; × s^2.5 = 0.918308
    // L/D − 0.45 × 0.0707107 = 3 − 0.0318198 = 2.9681802 → 0.918308 / 2.9681802 = 0.309384 MPa
    expect(
      cylinderCollapseMPa({ outsideDiameterMm: 2000, lengthMm: 6000, thicknessMm: 10, modulusMPa: 200000 }),
    ).toBeCloseTo(0.309384, 5);
  });

  it('a very long cylinder keeps the value of one without end', () => {
    // 2 × 200000 / 0.91 × 0.005³ = 439560.44 × 1.25e-7 = 0.0549451 MPa
    expect(
      cylinderCollapseMPa({ outsideDiameterMm: 2000, lengthMm: 1e6, thicknessMm: 10, modulusMPa: 200000 }),
    ).toBeCloseTo(0.0549451, 6);
  });

  it('is near the published test: 16 in, t 0.051, L 6 in collapsed at 107 psi', () => {
    // PVP2022-78354, model 32 of Windenburg and Trilling, E 28 000 ksi. The formula gives about 119 psi, 12 % above
    // the test; the factor of 3 covers imperfections of this size.
    const psi =
      cylinderCollapseMPa({
        outsideDiameterMm: 16 * IN,
        lengthMm: 6 * IN,
        thicknessMm: 0.051 * IN,
        modulusMPa: 28e6 * PSI,
      }) / PSI;
    expect(psi).toBeGreaterThan(107);
    expect(psi).toBeLessThan(107 * 1.15);
  });
});

describe('vacuumCylinderMm', () => {
  it('agrees with a published code calculation: 48 in outside, 119.259 in long, 15 psi → 0.225 in', () => {
    // Chart of the code with E about 29 × 10⁶ psi. Inside diameter 48 − 2 × 0.225 = 47.55.
    const t =
      vacuumCylinderMm({
        insideDiameterMm: 47.55 * IN,
        lengthMm: 119.259 * IN,
        corrosionAllowanceMm: 0,
        pressureMPa: 15 * PSI,
        modulusMPa: 29e6 * PSI,
      }) / IN;
    expect(Math.abs(t / 0.225 - 1)).toBeLessThan(0.02);
  });

  it('gives the thickness at which the collapse pressure is three atmospheres, allowance added', () => {
    const t = vacuumCylinderMm({ insideDiameterMm: 2400, lengthMm: 7700, corrosionAllowanceMm: 3 });
    const collapse = cylinderCollapseMPa({
      outsideDiameterMm: 2400 + 2 * t,
      lengthMm: 7700,
      thicknessMm: t - 3,
      modulusMPa: 174000,
    });
    expect(collapse).toBeCloseTo(3 * 0.101325, 8);
    // By hand, D ≈ 2432, L/D 3.166: s^2.5 = 0.303975 × 0.931713 × (3.166 − 0.033) / (2.42 × 174000) = 2.1072e-6
    // → s = 0.005364 → t = 13.05, with 3 mm allowance 16.05 mm.
    expect(t).toBeCloseTo(16.05, 1);
  });
});

describe('vacuumHeadMm', () => {
  it('agrees with a published code calculation: 48 in 2:1 head, R 42.973 in, 15 psi → 0.127 in', () => {
    // 42.973 × √(15 / (0.0625 × 29e6)) = 42.973 × 0.0028768 = 0.12362 in, 3 % below the chart
    const t =
      vacuumHeadMm({
        outsideRadiusMm: 42.973 * IN,
        corrosionAllowanceMm: 0,
        pressureMPa: 15 * PSI,
        modulusMPa: 29e6 * PSI,
      }) / IN;
    expect(t).toBeCloseTo(0.12362, 4);
    expect(Math.abs(t / 0.127 - 1)).toBeLessThan(0.03);
  });

  it('by hand: R 2160, allowance 3', () => {
    // √(0.101325 / (0.0625 × 174000)) = √(9.31724e-6) = 0.00305241; × 2160 = 6.5932; + 3 = 9.5932
    expect(vacuumHeadMm({ outsideRadiusMm: 2160, corrosionAllowanceMm: 3 })).toBeCloseTo(9.5932, 3);
  });
});
