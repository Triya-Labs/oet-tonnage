// Quick-thickness helper (docs/KERNEL.md §20, PRD §15, ADR-0088). Every expected value is derived by hand in
// the comments from the published ASME VIII-1 forms (pressure MPa, stress MPa, mm). The code text is paywalled;
// a Review issue asks a human to check the forms and paragraph labels against the edition in force.
import { describe, expect, it } from 'vitest';
import {
  HELPER_MIN_THICKNESS_MM,
  ThicknessHelperRecordSchema,
  applyThicknessHelper,
  quickThickness,
  thicknessHelperGeometry,
  type Element,
  type ThicknessHelperInput,
} from '../../src/index';

/** PRD §15 default plate series. */
const SERIES = [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32, 36, 40, 45, 50];

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

function input(
  over: Partial<ThicknessHelperInput> & Pick<ThicknessHelperInput, 'geometry'>,
): ThicknessHelperInput {
  return {
    designPressureMPa: 1,
    designTempC: 100,
    stress: { mpa: 100 },
    jointEfficiency: 1,
    corrosionAllowance: 0,
    plateSeriesMm: SERIES,
    ...over,
  };
}

describe('quickThickness: cylinder (UG-27(c)(1), Appendix 1-1(a)(1))', () => {
  it('ID 2000, P 1.5, S 137.9, E 0.85, CA 3 → 12.935 + 3 = 15.935 → 16', () => {
    // R = 2000/2 + CA 3 = 1003 (inside, corroded); S·E = 137.9 × 0.85 = 117.215; 0.6·P = 0.9
    // t = P·R/(S·E − 0.6·P) = 1.5 × 1003 / (117.215 − 0.9) = 1504.5 / 116.315 = 12.934703…
    // + CA 3 = 15.934703 → next plate in the series 16
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 2000 },
        designPressureMPa: 1.5,
        designTempC: 250,
        stress: { mpa: 137.9 },
        jointEfficiency: 0.85,
        corrosionAllowance: 3,
      }),
    );
    expect(r.diagnostics).toEqual([]);
    close(r.formulaThicknessMm, 1504.5 / 116.315);
    close(r.record!.requiredThickness, 1504.5 / 116.315 + 3);
    expect(r.record!.selectedThickness).toBe(16);
    expect(r.record!.method).toBe('UG-27(c)(1)');
    expect(r.record!.component).toBe('cylinder');
    expect(r.record!.calcLine).toContain('R = 1000 + CA 3 = 1,003 mm');
    expect(r.record!.calcLine).toContain('t = P·R/(S·E − 0.6·P) = 1.5 × 1,003 / (117.215 − 0.9) = 12.935 mm');
    expect(r.record!.calcLine).toContain('+ CA 3 = 15.935 mm');
    expect(r.record!.calcLine).toContain('→ 16 mm (plate series)');
    expect(r.record!.calcLine).toContain('S 137.9 MPa (typed)');
    expect(r.record!.calcLine).toContain('Preliminary');
    expect(() => ThicknessHelperRecordSchema.parse(r.record)).not.toThrow();
  });

  it('OD 2000, P 1.5, S 138 → Appendix 1-1 outside form = the inside form at R = Ro − t', () => {
    // t = P·Ro/(S·E + 0.4·P) = 1.5 × 1000 / (138 + 0.6) = 1500 / 138.6 = 10.822511 → 12
    // check: inside form with R = 1000 − 10.822511 = 989.177489: 1.5 × 989.177489 / (138 − 0.9) = 10.822511 ✓
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'OD', diameter: 2000 },
        designPressureMPa: 1.5,
        stress: { mpa: 138 },
      }),
    );
    expect(r.diagnostics).toEqual([]);
    close(r.formulaThicknessMm, 1500 / 138.6);
    close(r.formulaThicknessMm, (1.5 * (1000 - r.formulaThicknessMm!)) / (138 - 0.9));
    expect(r.record!.selectedThickness).toBe(12);
    expect(r.record!.method).toBe('Appendix 1-1(a)(1)');
  });

  it('OD basis with CA: the outside radius does not corrode, CA is added after', () => {
    // t = 1 × 500 / (100 + 0.4) = 4.980080; + CA 2 = 6.980080 → 8
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'OD', diameter: 1000 },
        corrosionAllowance: 2,
      }),
    );
    close(r.formulaThicknessMm, 500 / 100.4);
    close(r.record!.requiredThickness, 500 / 100.4 + 2);
    expect(r.record!.selectedThickness).toBe(8);
  });

  it('pipe-made shell: mill tolerance 12.5 % divides t + CA', () => {
    // ID 200, P 2, S 118, CA 1.5: R = 100 + 1.5 = 101.5; t = 2 × 101.5 / (118 − 1.2) = 203 / 116.8 = 1.738014
    // + CA 1.5 = 3.238014; ÷ (1 − 0.125) = 3.238014 / 0.875 = 3.700587 → series [3, 4, 5, 6] → 4
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 200 },
        designPressureMPa: 2,
        stress: { mpa: 118 },
        corrosionAllowance: 1.5,
        millTolerance: 0.125,
        plateSeriesMm: [3, 4, 5, 6],
      }),
    );
    expect(r.diagnostics).toEqual([]);
    close(r.formulaThicknessMm, 203 / 116.8);
    close(r.record!.requiredThickness, (203 / 116.8 + 1.5) / 0.875);
    expect(r.record!.selectedThickness).toBe(4);
    expect(r.record!.calcLine).toContain('÷ (1 − 0.125) mill tolerance = 3.7006 mm');
  });

  it('UG-16(b) minimum 1.5 mm governs a low pressure', () => {
    // ID 1000, P 0.1, S 138: t = 0.1 × 500 / (138 − 0.06) = 50 / 137.94 = 0.362476 < 1.5 → 1.5; + CA 0 → 6
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 1000 },
        designPressureMPa: 0.1,
        stress: { mpa: 138 },
      }),
    );
    close(r.formulaThicknessMm, 50 / 137.94);
    expect(r.record!.requiredThickness).toBe(HELPER_MIN_THICKNESS_MM);
    expect(r.record!.selectedThickness).toBe(6);
    expect(r.record!.calcLine).toContain('UG-16(b) minimum 1.5 mm governs');
  });

  it('above the plate series: rounded up to 0.1 mm with a warning', () => {
    // ID 4000, P 5, S 100: t = 5 × 2000 / (100 − 3) = 10000 / 97 = 103.092784 → above 50 → 103.1
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 4000 },
        designPressureMPa: 5,
      }),
    );
    close(r.formulaThicknessMm, 10000 / 97);
    expect(r.record!.selectedThickness).toBe(103.1);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['helper.plate-series-exceeded']);
  });

  it('an exact series value is not bumped; an empty series rounds up to 0.1 mm', () => {
    // ID 1880, P 1, S 94.6: R 940; t = 940 / (94.6 − 0.6) = 940 / 94 = 10 exactly → 10
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 1880 },
        stress: { mpa: 94.6 },
      }),
    );
    close(r.formulaThicknessMm, 10);
    expect(r.record!.selectedThickness).toBe(10);
    // same with no series: 10 → 10; and ID 2000 S 100: t = 1000 / 99.4 = 10.060362 → 10.1
    expect(
      quickThickness(
        input({
          geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 1880 },
          stress: { mpa: 94.6 },
          plateSeriesMm: [],
        }),
      ).record!.selectedThickness,
    ).toBe(10);
    const r2 = quickThickness(
      input({ geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 2000 }, plateSeriesMm: [] }),
    );
    expect(r2.record!.selectedThickness).toBe(10.1);
    expect(r2.diagnostics).toEqual([]);
  });

  it('thick wall (P > 0.385·S·E) is a warning; S·E ≤ 0.6·P is an error', () => {
    // P 40, S 100: 0.385 × 100 = 38.5 < 40 → out of range; t = 40 × 500 / (100 − 24) = 263.16 (still returned)
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 1000 },
        designPressureMPa: 40,
      }),
    );
    expect(r.diagnostics.map((d) => d.code)).toContain('helper.out-of-range');
    close(r.formulaThicknessMm, 20000 / 76);
    // P 200: S·E − 0.6·P = 100 − 120 < 0
    const bad = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 1000 },
        designPressureMPa: 200,
      }),
    );
    expect(bad.record).toBeUndefined();
    expect(bad.diagnostics.map((d) => d.code)).toEqual(['helper.pressure-too-high']);
  });
});

describe('quickThickness: heads (UG-32, Appendix 1-4)', () => {
  it('hemispherical ID 2000, P 1.5, S 138 → UG-32(f) 5.4407 → 6', () => {
    // t = P·R/(2·S·E − 0.2·P) = 1.5 × 1000 / (276 − 0.3) = 1500 / 275.7 = 5.440696 → 6
    const r = quickThickness(
      input({
        geometry: { component: 'head-hemi', diameterBasis: 'ID', diameter: 2000 },
        designPressureMPa: 1.5,
        stress: { mpa: 138 },
      }),
    );
    expect(r.diagnostics).toEqual([]);
    close(r.formulaThicknessMm, 1500 / 275.7);
    expect(r.record!.selectedThickness).toBe(6);
    expect(r.record!.method).toBe('UG-32(f)');
  });

  it('a sphere shell uses the same formula labelled UG-27(d); OD → Appendix 1-1(a)(2)', () => {
    // OD 12 000, P 1, S 100: t = P·Ro/(2·S·E + 0.8·P) = 6000 / 200.8 = 29.880478 → 32
    // check inside form at R = 6000 − 29.880478: 5970.119522 / 199.8 = 29.880478 ✓
    const r = quickThickness(
      input({ geometry: { component: 'head-hemi', sphere: true, diameterBasis: 'OD', diameter: 12000 } }),
    );
    close(r.formulaThicknessMm, 6000 / 200.8);
    close(r.formulaThicknessMm, (6000 - r.formulaThicknessMm!) / 199.8);
    expect(r.record!.method).toBe('Appendix 1-1(a)(2)');
    expect(r.record!.selectedThickness).toBe(32);
    expect(r.record!.calcLine.startsWith('Sphere shell')).toBe(true);
    const id = quickThickness(
      input({ geometry: { component: 'head-hemi', sphere: true, diameterBasis: 'ID', diameter: 12000 } }),
    );
    expect(id.record!.method).toBe('UG-27(d)');
    // 6000 / 199.8 = 30.03003 → 32
    close(id.formulaThicknessMm, 6000 / 199.8);
  });

  it('2:1 ellipsoidal ID 2000, P 1, S 100 → UG-32(d) 10.01 → 12 (just over 10)', () => {
    // t = P·D/(2·S·E − 0.2·P) = 2000 / 199.8 = 10.010010 → 12
    const r = quickThickness(
      input({ geometry: { component: 'head-ellip', diameterBasis: 'ID', diameter: 2000 } }),
    );
    close(r.formulaThicknessMm, 2000 / 199.8);
    expect(r.record!.selectedThickness).toBe(12);
    expect(r.record!.method).toBe('UG-32(d)');
  });

  it('2:1 ellipsoidal with CA corrodes the diameter: ID 2000 + 2 × 3', () => {
    // D = 2006; t = 2006 / 199.8 = 10.040040; + 3 = 13.040040 → 14
    const r = quickThickness(
      input({
        geometry: { component: 'head-ellip', diameterBasis: 'ID', diameter: 2000 },
        corrosionAllowance: 3,
      }),
    );
    close(r.formulaThicknessMm, 2006 / 199.8);
    expect(r.record!.selectedThickness).toBe(14);
  });

  it('2:1 ellipsoidal OD 2000 → Appendix 1-4(c) with K = 1', () => {
    // t = P·Do·K/(2·S·E + 2·P·(K − 0.1)) = 2000 / (200 + 1.8) = 9.910803 → 10
    // check inside form at D = 2000 − 2t = 1980.178394: 1980.178394 / 199.8 = 9.910803 ✓
    const r = quickThickness(
      input({ geometry: { component: 'head-ellip', diameterBasis: 'OD', diameter: 2000 } }),
    );
    close(r.formulaThicknessMm, 2000 / 201.8);
    close(r.formulaThicknessMm, (2000 - 2 * r.formulaThicknessMm!) / 199.8);
    expect(r.record!.selectedThickness).toBe(10);
    expect(r.record!.method).toBe('Appendix 1-4(c)');
  });

  it('torispherical ID 2000 with the default L = D, r = 0.06·D → Appendix 1-4(d)', () => {
    // L = 2000, r = 120, L/r = 16.6667, √ = 4.082483, M = (3 + 4.082483)/4 = 1.770621
    // t = P·L·M/(2·S·E − 0.2·P) = 2000 × 1.770621 / 199.8 = 17.723931 → 18
    // (the UG-32(e) shortcut 0.885·P·L/(S·E − 0.1·P) = 1770 / 99.9 = 17.71772 differs by 0.035 %)
    const M = (3 + Math.sqrt(2000 / 120)) / 4;
    const r = quickThickness(
      input({ geometry: { component: 'head-tori', diameterBasis: 'ID', diameter: 2000 } }),
    );
    expect(r.diagnostics).toEqual([]);
    close(r.formulaThicknessMm, (2000 * M) / 199.8);
    expect(r.record!.selectedThickness).toBe(18);
    expect(r.record!.method).toBe('Appendix 1-4(d)');
    expect(r.record!.calcLine).toContain('M = (3 + √(L/r))/4 = (3 + √16.667)/4 = 1.7706');
  });

  it('torispherical with entered radii and CA: L and r grow by CA', () => {
    // Rc 1600, rk 100, CA 2: L = 1602, r = 102, L/r = 15.705882, √ = 3.963065, M = 1.740766
    // t = 1602 × 1.740766 / 199.8 = 13.957510; + 2 = 15.957510 → 16
    const L = 1602;
    const rr = 102;
    const M = (3 + Math.sqrt(L / rr)) / 4;
    const r = quickThickness(
      input({
        geometry: {
          component: 'head-tori',
          diameterBasis: 'ID',
          diameter: 2000,
          crownRadius: 1600,
          knuckleRadius: 100,
        },
        corrosionAllowance: 2,
      }),
    );
    expect(r.diagnostics).toEqual([]);
    close(r.formulaThicknessMm, (L * M) / 199.8);
    expect(r.record!.selectedThickness).toBe(16);
  });

  it('torispherical OD 2000, default radii, CA 0: fixed point = closed form P·Do·M/(2SE + P(2M − 0.2))', () => {
    // inside D = Do − 2t, L = D, r = 0.06·D → L/r = 16.6667 fixed, M = 1.770621
    // t = P·(Do − 2t)·M/(2SE − 0.2P) → t·(2SE − 0.2P + 2PM) = P·Do·M
    // t = 2000 × 1.770621 / (200 − 0.2 + 3.541241) = 3541.241452 / 203.341241 = 17.415264 → 18
    const M = (3 + Math.sqrt(2000 / 120)) / 4;
    const r = quickThickness(
      input({ geometry: { component: 'head-tori', diameterBasis: 'OD', diameter: 2000 } }),
    );
    close(r.formulaThicknessMm, (2000 * M) / (199.8 + 2 * M), 1e-10);
    expect(r.record!.selectedThickness).toBe(18);
  });

  it('torispherical OD with CA: the solution satisfies the inside form at the corroded radii', () => {
    // inside D = Do − 2(t + CA); L = D + CA; r = 0.06·D + CA; t = P·L·M/(2SE − 0.2P) at the fixed point
    const r = quickThickness(
      input({
        geometry: { component: 'head-tori', diameterBasis: 'OD', diameter: 2000 },
        corrosionAllowance: 3,
      }),
    );
    const t = r.formulaThicknessMm!;
    const D = 2000 - 2 * (t + 3);
    const L = D + 3;
    const rr = 0.06 * D + 3;
    close(t, (L * ((3 + Math.sqrt(L / rr)) / 4)) / 199.8, 1e-10);
  });

  it('torispherical proportions outside UG-32(j) and the M table are warnings', () => {
    // Rc 2500 > Do (2000 + 2t), rk 50: L/r = 50 > 16.67; r 50 < 3t
    const r = quickThickness(
      input({
        geometry: {
          component: 'head-tori',
          diameterBasis: 'ID',
          diameter: 2000,
          crownRadius: 2500,
          knuckleRadius: 50,
        },
      }),
    );
    expect(r.diagnostics.filter((d) => d.code === 'helper.out-of-range')).toHaveLength(3);
    expect(r.record).toBeDefined();
  });
});

describe('quickThickness: cone (UG-32(g), Appendix 1-4(e))', () => {
  it('ID 2000, α 30°, P 1, S 100 → 11.617 → 12', () => {
    // cos 30° = 0.866025; t = P·D/(2·cos α·(S·E − 0.6·P)) = 2000 / (2 × 0.866025 × 99.4) = 2000 / 172.165850
    //   = 11.616706 → 12
    const r = quickThickness(
      input({ geometry: { component: 'cone', diameterBasis: 'ID', diameter: 2000, halfAngleDeg: 30 } }),
    );
    expect(r.diagnostics).toEqual([]);
    close(r.formulaThicknessMm, 2000 / (2 * Math.cos(Math.PI / 6) * 99.4));
    expect(r.record!.selectedThickness).toBe(12);
    expect(r.record!.method).toBe('UG-32(g)');
    expect(r.record!.calcLine).toContain('Appendix 1-5) not checked');
  });

  it('OD 2000, α 30° → Appendix 1-4(e) outside form', () => {
    // t = P·Do/(2·cos α·(S·E + 0.4·P)) = 2000 / (2 × 0.866025 × 100.4) = 2000 / 173.897901 = 11.501001 → 12
    const r = quickThickness(
      input({ geometry: { component: 'cone', diameterBasis: 'OD', diameter: 2000, halfAngleDeg: 30 } }),
    );
    close(r.formulaThicknessMm, 2000 / (2 * Math.cos(Math.PI / 6) * 100.4));
    expect(r.record!.method).toBe('Appendix 1-4(e)');
  });

  it('α above 30° is a warning; a missing angle is an error', () => {
    // α 45°: cos = 0.707107; t = 2000 / (2 × 0.707107 × 99.4) = 14.227 (indicative)
    const r = quickThickness(
      input({ geometry: { component: 'cone', diameterBasis: 'ID', diameter: 2000, halfAngleDeg: 45 } }),
    );
    expect(r.diagnostics.map((d) => d.code)).toEqual(['helper.cone-angle']);
    close(r.formulaThicknessMm, 2000 / (2 * Math.SQRT1_2 * 99.4));
    const bad = quickThickness(
      input({ geometry: { component: 'cone', diameterBasis: 'ID', diameter: 2000 } }),
    );
    expect(bad.record).toBeUndefined();
    expect(bad.diagnostics.map((d) => d.code)).toEqual(['helper.cone-angle-missing']);
  });
});

describe('quickThickness: input errors', () => {
  it('every bad input is reported, none throws, no record', () => {
    const r = quickThickness({
      geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 0 },
      designPressureMPa: 0,
      designTempC: Number.NaN,
      stress: { mpa: -1 },
      jointEfficiency: 1.2,
      corrosionAllowance: -1,
      millTolerance: 1,
      plateSeriesMm: SERIES,
    });
    expect(r.record).toBeUndefined();
    expect(r.diagnostics.map((d) => d.path).sort()).toEqual(
      [
        'corrosionAllowance',
        'designPressureMPa',
        'designTempC',
        'geometry.diameter',
        'jointEfficiency',
        'millTolerance',
        'stress',
      ].sort(),
    );
    expect(r.diagnostics.every((d) => d.severity === 'error')).toBe(true);
  });

  it('a spec S without a dataset resolver is an error; sourceId lands on diagnostics', () => {
    const r = quickThickness(
      input({
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 1000 },
        stress: { spec: 'SA-516 Gr.70' },
      }),
      { sourceId: 'el-1' },
    );
    expect(r.diagnostics).toEqual([
      expect.objectContaining({ code: 'helper.stress-table-missing', sourceId: 'el-1', severity: 'error' }),
    ]);
  });

  it('is deterministic', () => {
    const i = input({
      geometry: { component: 'head-tori', diameterBasis: 'OD', diameter: 3000 },
      corrosionAllowance: 3,
    });
    expect(quickThickness(i)).toEqual(quickThickness(i));
  });
});

describe('thicknessHelperGeometry and applyThicknessHelper', () => {
  const el = (over: Partial<Element>): Element => ({
    id: 'e1',
    type: 'shell',
    diameterBasis: 'ID',
    diameter: 2000,
    thickness: 10,
    ...over,
  });

  it('maps shell, sphere shell, heads and cone', () => {
    expect(thicknessHelperGeometry(el({}))).toEqual({
      ok: true,
      geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 2000 },
    });
    expect(thicknessHelperGeometry(el({ type: 'sphere-shell', diameterBasis: 'OD' }))).toEqual({
      ok: true,
      geometry: { component: 'head-hemi', sphere: true, diameterBasis: 'OD', diameter: 2000 },
    });
    expect(thicknessHelperGeometry(el({ type: 'head-ellip' }))).toMatchObject({
      ok: true,
      geometry: { component: 'head-ellip' },
    });
    expect(thicknessHelperGeometry(el({ type: 'head-tori', crownRadius: 1800, knuckleRadius: 150 }))).toEqual(
      {
        ok: true,
        geometry: {
          component: 'head-tori',
          diameterBasis: 'ID',
          diameter: 2000,
          crownRadius: 1800,
          knuckleRadius: 150,
        },
      },
    );
  });

  it('cone: α = atan((D1 − D2)/2 / h), the larger diameter governs', () => {
    // D 1000 → 2000 over h = 500·√3 = 866.025: tan α = 500 / 866.025 = 0.57735 → α = 30°
    const g = thicknessHelperGeometry(
      el({ type: 'cone', diameter: 1000, diameter2: 2000, length: 500 * Math.sqrt(3) }),
    );
    expect(g.ok).toBe(true);
    if (g.ok) {
      expect(g.geometry.diameter).toBe(2000);
      close(g.geometry.halfAngleDeg, 30);
    }
    expect(thicknessHelperGeometry(el({ type: 'cone', diameter2: 1000 }))).toMatchObject({
      ok: false,
      diagnostic: { code: 'helper.cone-angle-missing' },
    });
  });

  it('flat heads, skirts and the rest are unsupported', () => {
    for (const type of ['head-flat', 'skirt', 'girth-flange', 'spool'] as const)
      expect(thicknessHelperGeometry(el({ type }))).toMatchObject({
        ok: false,
        diagnostic: { code: 'helper.element-unsupported', sourceId: 'e1' },
      });
  });

  it('applyThicknessHelper writes the selected thickness and keeps the record', () => {
    const r = quickThickness(
      input({ geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 2000 } }),
    );
    const e = applyThicknessHelper(el({}), r.record!);
    // t = 1000 / 99.4 = 10.060 → 12
    expect(e.thickness).toBe(12);
    expect(e.thicknessFromHelper).toBe(r.record);
    expect(e.id).toBe('e1');
  });
});
