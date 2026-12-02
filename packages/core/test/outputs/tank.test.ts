// Tank report sections (docs/KERNEL.md §19.5, ADR-0079): the course table, bottom, roof, structure, girders and
// access as the PDF prints them. Expected values are derived by hand in the comments; carbon steel ρ 7850 kg/m³.
import { describe, expect, it } from 'vitest';
import {
  createEvaluationContext,
  equipmentReport,
  evaluateEquipment,
  tankReport,
  type Equipment,
  type EvaluationEnvironment,
  type TankBody,
} from '../../src/index';
import { drumBody, equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
};
const EQ = uid('e0');
const LAP = { lapAllowancePct: { bottom: 0.05, roof: 0.05 } };
const OPTS = { appVersion: '0.1.0', generatedAt: '2026-12-02T10:00:00Z' };

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

/** ID 10 000, courses 2000 t10 / 2000 t8 / 1500 t6 (H = 5500), plate length 8000, cone 1:16 on Rr = 5006. */
function body(patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 10000,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 8 },
      { height: 1500, thickness: 6 },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8, annularWidth: 600, annularThickness: 10 },
    roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
    windGirders: [{ elevation: 3000 }, { elevation: 9000 }],
    stairs: { type: 'ladder', kgPerM: 20, height: 5500 },
    ...patch,
  };
}

function tank(patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: EQ,
    type: 'tank',
    tag: 'T-101',
    body: body(),
    hydrotest: { shopFill: 'none', siteFill: 'full' },
    liquids: [{ levelMm: 3000, density: 900 }],
    ...patch,
  });
}

function build(eq: Equipment) {
  const ctx = createEvaluationContext(project([eq]), ENV);
  const result = evaluateEquipment(ctx, eq).result;
  return { result, report: tankReport(eq, result, { settings: LAP })! };
}

describe('tankReport', () => {
  it('is absent for a vessel', () => {
    const eq = equipment({ id: EQ, tag: 'V-1', type: 'vessel-horizontal', body: drumBody() });
    const result = evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
    expect(tankReport(eq, result, { settings: LAP })).toBeUndefined();
  });

  it('prints the course table: elevations, plates and the course line masses', () => {
    const { result, report } = build(tank());
    // Elevations stack 0 / 2000 / 4000 → 5500. Dm = ID + t = 10010 / 10008 / 10006; π·Dm / 8000 = 3.93 → 4 plates
    // each, 12 in all. Mid area π·Dm·h: 10.010 × 2.000 π = 20.020π m² = 62.8935 m² for course 1.
    expect(report.courses.map((c) => [c.bottomMm, c.topMm, c.thicknessMm, c.plateCount])).toEqual([
      [0, 2000, 10, 4],
      [2000, 4000, 8, 4],
      [4000, 5500, 6, 4],
    ]);
    expect(report.plateCount).toBe(12);
    close(report.courses[0]!.areaM2, 20.02 * Math.PI);
    // The mass printed is the evaluated line's, not recomputed.
    const line = result.lines.find((l) => l.id === `${EQ}:course:0`)!;
    expect(report.courses[0]!.finishedKg).toBe(line.finishedKg);
    expect(report.courses[0]!.orderedKg).toBe(line.orderedKg);
    expect(report.courses[0]!.orderedKg!).toBeGreaterThan(report.courses[0]!.finishedKg!);
  });

  it('gives the capacity to the top of the shell and the overall height from the sketch', () => {
    const { report } = build(tank());
    // π/4 × 10² × 5.5 m = 137.5π m³ = 431.969 m³; rise = 0.0625 × 5006 = 312.875 mm.
    close(report.capacityM3, 137.5 * Math.PI);
    expect(report.shellHeightMm).toBe(5500);
    close(report.overallHeightMm, 5500 + 312.875);
    expect(report.sketch.courses).toHaveLength(3);
  });

  it('carries the bottom and roof geometry at the lap allowance in force', () => {
    const { report } = build(tank());
    // Db = 10000 + 2 × 10 + 2 × 50 = 10120 mm; annular 600 × 10 with the project's 5 % lap on the sketch plates only.
    expect(report.bottom.geometry.outsideDiameterMm).toBe(10120);
    expect(report.bottom.geometry.annular?.widthMm).toBe(600);
    expect(report.bottom.geometry.lapPct).toBe(0.05);
    // Roof: Rr = 5006, slant = √(5006² + 312.875²), area π·Rr·slant, plate area × 1.05.
    const slant = Math.hypot(5006, 312.875);
    close(report.roof.geometry.slantLengthMm, slant);
    close(report.roof.geometry.areaM2, Math.PI * 5.006 * (slant / 1000));
    close(report.roof.geometry.plateAreaM2, 1.05 * Math.PI * 5.006 * (slant / 1000));
    expect(report.bottom.lines.map((l) => l.id)).toContain(`${EQ}:bottom:annular`);
    expect(report.roof.lines.map((l) => l.id)).toEqual([`${EQ}:roof:plate`]);
  });

  it("the body's own lap overrides the project's", () => {
    const eq = tank({
      body: body({ roof: { type: 'cone-self', thickness: 6, slope: 0.0625, lapPct: 0.02 } }),
    });
    expect(build(eq).report.roof.geometry.lapPct).toBe(0.02);
  });

  it('lists wind girders in input order with their elevations, and access lines', () => {
    const { report } = build(tank());
    expect(report.girders.wind.map((g) => [g.index, g.elevationMm, g.builtUp])).toEqual([
      [0, 3000, false],
      [1, 9000, false],
    ]);
    expect(report.girders.curbAngle).toBeUndefined();
    expect(report.access.stairsType).toBe('ladder');
    expect(report.access.lines.map((l) => l.id)).toContain(`${EQ}:stairs`);
  });

  it('lists the supported-roof members only on a supported cone', () => {
    expect(build(tank()).report.structure.members).toEqual([]);
    const supported = tank({
      body: body({
        roof: {
          type: 'cone-supported',
          thickness: 6,
          slope: 0.0625,
          rafters: { sectionId: 'ISMC 150', count: 32 },
          girders: { sectionId: 'ISMB 300', count: 4, length: 3000 },
          columns: { sectionId: 'ISMB 200', count: 5 },
        },
      }),
    });
    const { report } = build(supported);
    // Rafter length not entered → the slant √(5006² + 312.875²) = 5015.768 mm (edge to apex); girders entered 3000;
    // columns have no single length (centre and ring columns differ) unless entered.
    const [rafters, girders, columns] = report.structure.members;
    expect([rafters!.part, rafters!.sectionId, rafters!.count]).toEqual(['rafters', 'ISMC 150', 32]);
    close(rafters!.lengthMm, Math.hypot(5006, 312.875));
    expect([girders!.part, girders!.count, girders!.lengthMm]).toEqual(['girders', 4, 3000]);
    expect([columns!.part, columns!.count, columns!.lengthMm]).toEqual(['columns', 5, undefined]);
    // The rafter line exists on main now (ADR-0073): its mass is the evaluated line's.
    expect(rafters!.finishedKg).toBe(
      report.structure.lines.find((l) => l.id === `${EQ}:roof:rafters`)?.finishedKg,
    );
  });

  it('is part of the equipment report for a tank, and left out for a vessel', () => {
    const eq = tank();
    const ev = evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq);
    const rep = equipmentReport(project([eq]), { equipment: eq, evaluation: ev }, OPTS);
    expect(rep.tank?.courses).toHaveLength(3);
    expect(rep.tank?.hydrotest).toEqual({ shopFill: 'none', siteFill: 'full' });
    const v = equipment({ id: uid('e1'), tag: 'V-1', type: 'vessel-horizontal', body: drumBody() });
    const vev = evaluateEquipment(createEvaluationContext(project([v]), ENV), v);
    expect(equipmentReport(project([v]), { equipment: v, evaluation: vev }, OPTS).tank).toBeUndefined();
  });
});
