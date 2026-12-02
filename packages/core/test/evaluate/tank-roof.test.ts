// Tank roofs, M6 item 4 (docs/KERNEL.md §7.6, ADR-0071): self-supported and supported cone, dome and flat roof
// plates (developed area × (1 + lap) × t × ρ) over the outside of the top shell course, and the flat-roof stiffener
// grid. Expected values are derived by hand in the comments; carbon steel ρ 7850 kg/m³ (the plate form-default of
// the materials fixture). Section rows are the synthetic test fixtures `AA 100` = 10 kg/m and `BB 200` = 20 kg/m,
// not shipped dataset values.
import { describe, expect, it } from 'vitest';
import {
  EquipmentResultSchema,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  tankRoof,
  tankRoofLineId,
  type Equipment,
  type EvaluationEnvironment,
  type ProjectSettings,
  type TankBody,
} from '../../src/index';
import { SECTION_AA, SECTION_BB } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;
const SQRT21 = Math.sqrt(21);

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([SECTION_AA, SECTION_BB]).index,
};

const EQ = uid('e0');
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

/**
 * Tank ID 9988, two courses, top course t 6 → roof edge Dr = 9988 + 2 × 6 = 10 000 mm, Rr = 5000 mm.
 * (The bottom course thickness 10 does not enter the roof.)
 */
function body(roof: TankBody['roof'], patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 9988,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 6 },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8 },
    roof,
    windGirders: [],
    ...patch,
  };
}

describe('tankRoof: developed roof plate geometry (KERNEL §7.6)', () => {
  it('cone 3:4 (slope 0.75) over Rr 5000: rise 3750, slant √(5000² + 3750²) = 6250, area π × 5 × 6.25 = 31.25π m²', () => {
    // Lap 5 %: plate area 31.25π × 1.05 = 32.8125π m²; × t 0.006 = 0.196875π m³.
    const g = tankRoof(body({ type: 'cone-self', thickness: 6, slope: 0.75 }), { lapPct: 0.05 });
    expect(g.diagnostics).toEqual([]);
    expect(g.edgeDiameterMm).toBe(10000);
    expect(g.radiusMm).toBe(5000);
    close(g.riseMm, 3750);
    close(g.slantLengthMm, 6250);
    close(g.areaM2!, 31.25 * PI);
    close(g.plateAreaM2!, 32.8125 * PI);
    close(g.volumeM3!, 0.196875 * PI);
    expect(g.lapPct).toBe(0.05);
  });

  it('supported cone 1:16 (slope 0.0625): rise 312.5, area π·5²·√(1 + 1/256) = 25π·√257/16 m²', () => {
    // √(5² + 0.3125²) = √(25 + 0.09765625) = √25.09765625 = 5·√(257/256) = 5·√257/16.
    // Area = π × 5 × 5√257/16 = 25π√257/16 = 78.69 m² (≈ 1.00195 × the flat 25π).
    const g = tankRoof(body({ type: 'cone-supported', thickness: 5, slope: 0.0625 }), { lapPct: 0 });
    close(g.riseMm, 312.5);
    close(g.slantLengthMm, (5000 * Math.sqrt(257)) / 16);
    close(g.areaM2!, (25 * PI * Math.sqrt(257)) / 16);
    close(g.volumeM3!, ((25 * PI * Math.sqrt(257)) / 16) * 0.005);
  });

  it('dome Rd 13 000 over Rr 5000: rise 13 000 − √(13 000² − 5000²) = 13 000 − 12 000 = 1000, area 2π × 13 × 1 = 26π m²', () => {
    // Lap 0: plate 26π m² × t 0.008 = 0.208π m³.
    const g = tankRoof(body({ type: 'dome', thickness: 8, domeRadius: 13000 }), { lapPct: 0 });
    expect(g.diagnostics).toEqual([]);
    close(g.riseMm, 1000);
    close(g.areaM2!, 26 * PI);
    close(g.volumeM3!, 0.208 * PI);
    expect(g.slantLengthMm).toBeUndefined();
  });

  it('a hemisphere (Rd = Rr = 5000): rise 5000, area 2π × 5 × 5 = 50π m² (twice the flat disc)', () => {
    const g = tankRoof(body({ type: 'dome', thickness: 8, domeRadius: 5000 }), { lapPct: 0 });
    expect(g.diagnostics).toEqual([]);
    close(g.riseMm, 5000);
    close(g.areaM2!, 50 * PI);
  });

  it('flat: π/4 × 10² = 25π m²; roof.lapPct 0.1 wins over the project 0.05 → 27.5π m² × t 0.01 = 0.275π m³', () => {
    const g = tankRoof(body({ type: 'flat', thickness: 10, lapPct: 0.1 }), { lapPct: 0.05 });
    expect(g.riseMm).toBe(0);
    close(g.areaM2!, 25 * PI);
    close(g.plateAreaM2!, 27.5 * PI);
    close(g.volumeM3!, 0.275 * PI);
    expect(g.lapPct).toBe(0.1);
  });

  it('a cone without a slope → tank.roof-slope-missing (error) on body.roof.slope, no area', () => {
    const g = tankRoof(body({ type: 'cone-self', thickness: 6 }), { lapPct: 0 });
    expect(g.areaM2).toBeUndefined();
    expect(g.diagnostics).toMatchObject([
      { severity: 'error', code: 'tank.roof-slope-missing', path: 'body.roof.slope' },
    ]);
  });

  it('a dome without a radius → tank.roof-dome-radius-missing (error) on body.roof.domeRadius, no area', () => {
    const g = tankRoof(body({ type: 'dome', thickness: 6 }), { lapPct: 0 });
    expect(g.areaM2).toBeUndefined();
    expect(g.diagnostics).toMatchObject([
      { severity: 'error', code: 'tank.roof-dome-radius-missing', path: 'body.roof.domeRadius' },
    ]);
  });

  it('a dome radius below the roof radius (4999 < 5000) → tank.roof-dome-radius-too-small (error), no area', () => {
    const g = tankRoof(body({ type: 'dome', thickness: 6, domeRadius: 4999 }), { lapPct: 0 });
    expect(g.areaM2).toBeUndefined();
    expect(g.diagnostics).toMatchObject([
      { severity: 'error', code: 'tank.roof-dome-radius-too-small', path: 'body.roof.domeRadius' },
    ]);
  });

  it('fields another roof type uses are ignored with an info each', () => {
    const flat = tankRoof(
      body({
        type: 'flat',
        thickness: 6,
        slope: 0.1,
        domeRadius: 9000,
        rafters: { sectionId: 'AA 100', count: 8 },
      }),
      { lapPct: 0 },
    );
    expect(flat.diagnostics.map((d) => [d.severity, d.code, d.path])).toEqual([
      ['info', 'tank.roof-field-ignored', 'body.roof.slope'],
      ['info', 'tank.roof-field-ignored', 'body.roof.domeRadius'],
      ['info', 'tank.roof-field-ignored', 'body.roof.rafters'],
    ]);
    const cone = tankRoof(
      body({
        type: 'cone-self',
        thickness: 6,
        slope: 0.2,
        stiffeners: { sectionId: 'AA 100', spacing: 1000 },
        columns: { sectionId: 'BB 200', count: 1 },
      }),
      { lapPct: 0 },
    );
    expect(cone.diagnostics.map((d) => d.path)).toEqual(['body.roof.stiffeners', 'body.roof.columns']);
    // The supported cone's rafters, girders and columns are its own structure (M6 item 5), never ignored.
    const supported = tankRoof(
      body({
        type: 'cone-supported',
        thickness: 5,
        slope: 0.0625,
        rafters: { sectionId: 'AA 100', count: 8 },
        girders: { sectionId: 'AA 100', count: 4 },
        columns: { sectionId: 'BB 200', count: 1 },
      }),
      { lapPct: 0 },
    );
    expect(supported.diagnostics).toEqual([]);
  });
});

function run(b: TankBody, settingsPatch: Partial<ProjectSettings> = {}) {
  const eq: Equipment = equipment({ id: EQ, type: 'tank', tag: 'T-101', body: b });
  const p = project([eq]);
  const proj = { ...p, settings: { ...p.settings, ...settingsPatch } };
  return evaluateEquipment(createEvaluationContext(proj, ENV), eq).result;
}

describe('roof lines through evaluateEquipment', () => {
  /**
   * Cone 3:4 over Dr 10 000, t 6, project roof lap 0.05 (the fixture's 0 overridden): plate 0.196875π m³ ×
   * 7850 = 1545.46875π kg = 4855.2 kg.
   */
  const coneBody = body({ type: 'cone-self', thickness: 6, slope: 0.75 });
  const result = run(coneBody, {
    lapAllowancePct: { bottom: 0, roof: 0.05 },
  });
  const line = result.lines.find((l) => l.id === tankRoofLineId(EQ, 'plate'));

  it('one pressure line `Roof plates` `<eq>:roof:plate`: 0.196875π m³ × 7850 = 1545.46875π kg', () => {
    expect(line).toBeDefined();
    expect(line!.id).toBe(`${EQ}:roof:plate`);
    expect(line!.label).toBe('Roof plates');
    expect(line!.category).toBe('pressure');
    close(line!.finishedKg, 1545.46875 * PI);
  });

  it('the basis names the edge diameter, the slope, the rise, the area formula, the lap and t', () => {
    const p = result.primitives!.find((x) => x.id === `${EQ}:roof:plate:plate`)!;
    expect(p.basis).toContain('cone');
    expect(p.basis).toContain('Ø 10000');
    expect(p.basis).toContain('0.75');
    expect(p.basis).toContain('3750');
    expect(p.basis).toContain('5 %');
    expect(p.basis).toContain('t 6 mm');
    expect(p.material?.form).toBe('plate');
  });

  it('body.roof is no longer reported as not evaluated', () => {
    const missing = result.diagnostics.filter((d) => d.code === 'evaluate.builder-missing');
    expect(missing.map((d) => d.path)).not.toContain('body.roof');
    expect(missing.map((d) => d.path)).not.toContain('body.roof.rafters');
  });

  it('a supported cone weighs its plates; without rafters it warns tank.roof-structure-missing (M6.5, ADR-0073)', () => {
    const r = run(body({ type: 'cone-supported', thickness: 5, slope: 0.0625 }));
    // 25π√257/16 m² × 0.005 × 7850 = 25π√257/16 × 39.25 kg = 61.328125π√257 kg ≈ 3088.8 kg.
    close(r.lines.find((l) => l.id === `${EQ}:roof:plate`)!.finishedKg, 61.328125 * PI * Math.sqrt(257));
    expect(codes(r.diagnostics)).not.toContain('evaluate.builder-missing');
    const d = r.diagnostics.find((x) => x.code === 'tank.roof-structure-missing')!;
    expect([d.path, d.severity]).toEqual(['body.roof.rafters', 'warning']);
  });

  it('a dome: 26π m² × 0.008 × 7850 = 1632.8π kg', () => {
    const r = run(body({ type: 'dome', thickness: 8, domeRadius: 13000 }));
    close(r.lines.find((l) => l.id === `${EQ}:roof:plate`)!.finishedKg, 1632.8 * PI);
  });

  it('a cone without a slope: no roof line, the error carries the equipment id', () => {
    const r = run(body({ type: 'cone-self', thickness: 6 }));
    expect(r.lines.some((l) => l.id.startsWith(`${EQ}:roof`))).toBe(false);
    const d = r.diagnostics.find((x) => x.code === 'tank.roof-slope-missing')!;
    expect(d.sourceId).toBe(EQ);
  });

  it('validates against EquipmentResultSchema and is deterministic', () => {
    expect(EquipmentResultSchema.safeParse(result).success).toBe(true);
    expect(run(coneBody, { lapAllowancePct: { bottom: 0, roof: 0.05 } })).toEqual(result);
  });
});

describe('flat roof with stiffeners', () => {
  /**
   * ID 10 000, one course t 10 → Dr 10 020: plate π/4 × 10.02² = 25.1001π m² × t 0.006 × 7850 = 1182.21471π kg.
   * Stiffeners AA 100 (10 kg/m) at 2000 under the roof, over the inside diameter 10 000 (as the bottom grid,
   * KERNEL §7.2): Σ (44 + 8√21) m × 10 = 440 + 80√21 kg = 806.606 kg.
   */
  const flat = (stiffeners?: TankBody['roof']['stiffeners']): TankBody => ({
    ...body({ type: 'flat', thickness: 6, ...(stiffeners ? { stiffeners } : {}) }),
    diameter: 10000,
    courses: [{ height: 2000, thickness: 10 }],
  });
  const result = run(flat({ sectionId: 'AA 100', spacing: 2000 }));

  it('roof plates π/4 × 10.02² × 0.006 × 7850 = 1182.21471π kg', () => {
    close(result.lines.find((l) => l.id === `${EQ}:roof:plate`)!.finishedKg, 1182.21471 * PI);
  });

  it('one welded-internal line `Roof stiffeners`: (44 + 8√21) m × 10 kg/m = 440 + 80√21 kg', () => {
    const l = result.lines.find((x) => x.id === tankRoofLineId(EQ, 'stiffeners'))!;
    expect(l.id).toBe(`${EQ}:roof:stiffeners`);
    expect(l.label).toBe('Roof stiffeners');
    expect(l.category).toBe('welded-internal');
    close(l.finishedKg, 440 + 80 * SQRT21);
    const p = result.primitives!.find((x) => x.id === `${EQ}:roof:stiffeners:1`)!;
    expect(p.basis).toContain('AA 100');
    expect(p.basis).toContain('9165.151');
  });

  it('no stiffeners entered → plates only', () => {
    const r = run(flat());
    expect(r.lines.some((l) => l.id === `${EQ}:roof:stiffeners`)).toBe(false);
    expect(r.lines.some((l) => l.id === `${EQ}:roof:plate`)).toBe(true);
  });

  it('a spacing typed in m (2 → 2 mm) → tank.section-grid-too-dense on body.roof.stiffeners.spacing, no line', () => {
    const r = run(flat({ sectionId: 'AA 100', spacing: 2 }));
    const d = r.diagnostics.find((x) => x.code === 'tank.section-grid-too-dense')!;
    expect(d.path).toBe('body.roof.stiffeners.spacing');
    expect(r.lines.some((l) => l.id === `${EQ}:roof:stiffeners`)).toBe(false);
  });

  it('a designation no section dataset lists → geometry.dataset-missing, the stiffener line weighs 0', () => {
    const r = run(flat({ sectionId: 'ZZ 1', spacing: 2000 }));
    expect(codes(r.diagnostics)).toContain('geometry.dataset-missing');
    expect(r.lines.find((l) => l.id === `${EQ}:roof:stiffeners`)!.finishedKg).toBe(0);
  });
});
