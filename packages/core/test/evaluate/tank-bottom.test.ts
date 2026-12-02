// Tank bottom, M6 item 2 (docs/KERNEL.md §7.2, PRD §10, ADR-0067): sketch plates, annular ring, lap allowance and
// the double bottom's upper floor. Expected values are derived by hand in the comments; carbon steel ρ 7850 kg/m³
// (SA-516 Gr.70, the plate form-default of the materials fixture).
//
// Common geometry: inside diameter D = 10 000, bottom course t1 = 10 → shell outside Do = D + 2·t1 = 10 020.
// The bottom's outside diameter Db = Do + 2·projection (default projection 50 → Db = 10 120).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TANK_BOTTOM_PROJECTION_MM,
  EquipmentResultSchema,
  createEvaluationContext,
  evaluateEquipment,
  tankBottom,
  type Equipment,
  type EvaluationEnvironment,
  type TankBody,
} from '../../src/index';
import { equipment, project, settings, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
};

const EQ = uid('e0');

function body(bottom: Partial<TankBody['bottom']> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 10000,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 8 },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8, ...bottom },
    roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
    windGirders: [],
  };
}

function tank(b: TankBody): Equipment {
  return equipment({
    id: EQ,
    type: 'tank',
    tag: 'T-101',
    body: b,
    hydrotest: { shopFill: 'none', siteFill: 'full' },
  });
}

function run(b: TankBody, lapSetting = 0) {
  const eq = tank(b);
  const s = { ...settings(), lapAllowancePct: { bottom: lapSetting, roof: 0 } };
  const ctx = createEvaluationContext(project([eq], { settings: s }), ENV);
  return evaluateEquipment(ctx, eq).result;
}

const line = (r: ReturnType<typeof run>, part: string) =>
  r.lines.find((l) => l.id === `${EQ}:bottom:${part}`);

describe('tankBottom: geometry for the bottom form and the BOM (KERNEL §7.2)', () => {
  it('default projection is 50 mm beyond the outside of the bottom course', () => {
    expect(DEFAULT_TANK_BOTTOM_PROJECTION_MM).toBe(50);
  });

  /**
   * Flat, sketch plates only, lap 0: Db = 10 020 + 2 × 50 = 10 120. Covered area π/4 × 10.12² = π/4 × 102.4144 =
   * 25.6036π m². Plate volume 25.6036π × 1.00 × 0.008 = 0.2048288π m³.
   */
  it('sketch plates only: Db 10 120, area 25.6036π m², volume 0.2048288π m³', () => {
    const g = tankBottom(body(), { lapPct: 0 });
    expect(g.shellOutsideDiameterMm).toBe(10020);
    expect(g.projectionMm).toBe(50);
    expect(g.outsideDiameterMm).toBe(10120);
    expect(g.lapPct).toBe(0);
    expect(g.annular).toBeUndefined();
    expect(g.upper).toBeUndefined();
    expect(g.sketch.diameterMm).toBe(10120);
    expect(g.sketch.thicknessMm).toBe(8);
    close(g.sketch.areaM2, 25.6036 * PI);
    close(g.sketch.plateAreaM2, 25.6036 * PI);
    close(g.sketch.volumeM3, 0.2048288 * PI);
    expect(g.diagnostics).toEqual([]);
  });

  /** Lap 5 % (project setting): plate area 25.6036π × 1.05 = 26.88378π m²; volume × 0.008 = 0.21507024π m³. */
  it('lap allowance multiplies the sketch plate area: 25.6036π × 1.05 = 26.88378π m²', () => {
    const g = tankBottom(body(), { lapPct: 0.05 });
    expect(g.lapPct).toBe(0.05);
    close(g.sketch.areaM2, 25.6036 * PI);
    close(g.sketch.plateAreaM2, 26.88378 * PI);
    close(g.sketch.volumeM3, 0.21507024 * PI);
  });

  /**
   * Annular ring w 600 × t 12, bottom.lapPct 5 % (wins over the setting 0):
   *   Db = 10 120; ring inside diameter 10 120 − 2 × 600 = 8920.
   *   Ring area π/4 × (10.12² − 8.92²) = π/4 × (102.4144 − 79.5664) = π/4 × 22.848 = 5.712π m²
   *     (check: π·w·(Db − w) = π × 0.6 × 9.52 = 5.712π). No lap (butt-welded): V = 5.712π × 0.012 = 0.068544π m³.
   *   Sketch disc 8920: π/4 × 8.92² = π/4 × 79.5664 = 19.8916π m²; × 1.05 = 20.88618π m²;
   *     V = 20.88618π × 0.008 = 0.16708944π m³.
   */
  it('annular ring 600 × 12 under a sketch disc of 8920: 5.712π m² and 19.8916π m²', () => {
    const g = tankBottom(body({ annularWidth: 600, annularThickness: 12, lapPct: 0.05 }), { lapPct: 0 });
    expect(g.lapPct).toBe(0.05);
    expect(g.outsideDiameterMm).toBe(10120);
    expect(g.annular).toBeDefined();
    const a = g.annular!;
    expect(a.widthMm).toBe(600);
    expect(a.thicknessMm).toBe(12);
    expect(a.outsideDiameterMm).toBe(10120);
    expect(a.insideDiameterMm).toBe(8920);
    close(a.areaM2, 5.712 * PI);
    close(a.volumeM3, 0.068544 * PI);
    expect(g.sketch.diameterMm).toBe(8920);
    close(g.sketch.areaM2, 19.8916 * PI);
    close(g.sketch.plateAreaM2, 20.88618 * PI);
    close(g.sketch.volumeM3, 0.16708944 * PI);
  });

  /**
   * Double bottom, lap 5 %: the upper floor is a disc of the inside diameter 10 000 in sketch-plate thickness:
   *   π/4 × 10² = 25π m²; × 1.05 = 26.25π m²; V = 26.25π × 0.008 = 0.21π m³. The lower bottom is unchanged.
   */
  it('double bottom adds an upper floor of the inside diameter: 25π m², 0.21π m³ with lap 5 %', () => {
    const g = tankBottom(body({ type: 'double' }), { lapPct: 0.05 });
    expect(g.upper).toBeDefined();
    expect(g.upper!.diameterMm).toBe(10000);
    expect(g.upper!.thicknessMm).toBe(8);
    close(g.upper!.areaM2, 25 * PI);
    close(g.upper!.plateAreaM2, 26.25 * PI);
    close(g.upper!.volumeM3, 0.21 * PI);
    close(g.sketch.areaM2, 25.6036 * PI);
  });

  /** The projection is measured from the bottom course's outside: t1 = 20 → Do 10 040, Db 10 140. */
  it('Db follows the bottom course thickness: t1 20 → Db = 10 000 + 40 + 100 = 10 140', () => {
    const b = body();
    b.courses[0] = { height: 2000, thickness: 20 };
    expect(tankBottom(b, { lapPct: 0 }).outsideDiameterMm).toBe(10140);
  });

  /**
   * Annular width without a thickness: the ring takes the sketch thickness 8 and says so. Db 10 120, w 600:
   *   π·w·(Db − w) = π × 0.6 × 9.52 = 5.712π m²; V = 5.712π × 0.008 = 0.045696π m³.
   */
  it('annular width without thickness → ring at the sketch thickness, warning tank.annular-thickness-missing', () => {
    const g = tankBottom(body({ annularWidth: 600 }), { lapPct: 0 });
    expect(g.annular!.thicknessMm).toBe(8);
    close(g.annular!.areaM2, 5.712 * PI);
    close(g.annular!.volumeM3, 0.045696 * PI);
    expect(g.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'tank.annular-thickness-missing',
        path: 'body.bottom.annularThickness',
      }),
    ]);
  });

  it('annular thickness without width → no ring, sketch over the whole bottom, warning tank.annular-width-missing', () => {
    const g = tankBottom(body({ annularThickness: 12 }), { lapPct: 0 });
    expect(g.annular).toBeUndefined();
    expect(g.sketch.diameterMm).toBe(10120);
    expect(g.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'tank.annular-width-missing',
        path: 'body.bottom.annularWidth',
      }),
    ]);
  });

  it('a ring as wide as the bottom radius (5060 of Db 10 120) → no ring, warning tank.annular-too-wide', () => {
    const g = tankBottom(body({ annularWidth: 5060, annularThickness: 12 }), { lapPct: 0 });
    expect(g.annular).toBeUndefined();
    expect(g.sketch.diameterMm).toBe(10120);
    expect(g.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'tank.annular-too-wide',
        path: 'body.bottom.annularWidth',
      }),
    ]);
  });
});

describe('tank bottom lines through evaluateEquipment', () => {
  /** Sketch only, lap 0: 0.2048288π m³ × 7850 = 1607.90608π kg. */
  it('flat bottom: one pressure line `:bottom:sketch` of 1607.90608π kg', () => {
    const r = run(body());
    const s = line(r, 'sketch')!;
    expect(s).toBeDefined();
    expect(s.category).toBe('pressure');
    expect(s.source).toBe('elements');
    expect(s.sourceId).toBe(EQ);
    expect(s.label).toBe('Bottom sketch plates');
    close(s.finishedKg, 1607.90608 * PI);
    close(s.volumeM3, 0.2048288 * PI);
    close(s.areaM2, 25.6036 * PI);
    expect(line(r, 'annular')).toBeUndefined();
    expect(line(r, 'upper')).toBeUndefined();
    const p = r.primitives!.find((x) => x.lineId === `${EQ}:bottom:sketch`)!;
    expect(p.material?.specId).toBe('sa-516-70');
    expect(p.material?.form).toBe('plate');
  });

  it('lines follow the shell courses: annular ring, sketch plates, upper floor', () => {
    const r = run(body({ type: 'double', annularWidth: 600, annularThickness: 12 }));
    expect(r.lines.map((l) => l.id)).toEqual([
      `${EQ}:course:0`,
      `${EQ}:course:1`,
      `${EQ}:bottom:annular`,
      `${EQ}:bottom:sketch`,
      `${EQ}:bottom:upper`,
      `${EQ}:test-water:site`,
    ]);
    expect(line(r, 'annular')!.label).toBe('Bottom annular ring');
    expect(line(r, 'upper')!.label).toBe('Double bottom upper floor');
  });

  /** Project lap 5 %: 0.21507024π m³ × 7850 = 1688.301384π kg. */
  it('project lap setting 5 %: sketch 1688.301384π kg', () => {
    close(line(run(body(), 0.05), 'sketch')!.finishedKg, 1688.301384 * PI);
  });

  it('bottom.lapPct 0 wins over the project setting 5 %: 1607.90608π kg', () => {
    close(line(run(body({ lapPct: 0 }), 0.05), 'sketch')!.finishedKg, 1607.90608 * PI);
  });

  /**
   * Annular 600 × 12, lap 5 % on the bottom:
   *   ring 0.068544π m³ × 7850 = 538.0704π kg; sketch 0.16708944π m³ × 7850 = 1311.652104π kg.
   */
  it('annular ring 538.0704π kg (no lap) and sketch 1311.652104π kg (lap 5 %)', () => {
    const r = run(body({ annularWidth: 600, annularThickness: 12, lapPct: 0.05 }));
    const a = line(r, 'annular')!;
    expect(a.category).toBe('pressure');
    close(a.finishedKg, 538.0704 * PI);
    close(a.areaM2, 5.712 * PI);
    close(line(r, 'sketch')!.finishedKg, 1311.652104 * PI);
  });

  /** Double bottom, lap 5 %: upper floor 0.21π m³ × 7850 = 1648.5π kg; lower sketch 1688.301384π kg. */
  it('double bottom upper floor 1648.5π kg', () => {
    const r = run(body({ type: 'double', lapPct: 0.05 }));
    close(line(r, 'upper')!.finishedKg, 1648.5 * PI);
    close(line(r, 'sketch')!.finishedKg, 1688.301384 * PI);
  });

  it('the basis lets a checker redo the numbers', () => {
    const r = run(body({ annularWidth: 600, annularThickness: 12, lapPct: 0.05 }));
    const s = line(r, 'sketch')!.basis;
    expect(s).toContain('Ø 8920');
    expect(s).toContain('t 8');
    expect(s).toContain('lap 5 %');
    expect(s).toContain('SA-516 Gr.70');
    const a = line(r, 'annular')!.basis;
    expect(a).toContain('Ø 10120');
    expect(a).toContain('8920');
    expect(a).toContain('w 600');
    expect(a).toContain('t 12');
    expect(a).toContain('projection 50');
  });

  it('bottom diagnostics carry the equipment id', () => {
    const r = run(body({ annularThickness: 12 }));
    expect(r.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'tank.annular-width-missing', sourceId: EQ, severity: 'warning' }),
    );
  });

  it('the bottom is no longer "not evaluated"; the stiffener grid still is when entered (M6 item 4)', () => {
    const plain = run(body());
    expect(plain.diagnostics.filter((d) => d.code === 'evaluate.builder-missing').map((d) => d.path)).toEqual(
      ['body.roof'],
    );
    const stiff = run(body({ stiffeners: { sectionId: 'ISMC 100', spacing: 1000 } }));
    expect(stiff.diagnostics.filter((d) => d.code === 'evaluate.builder-missing').map((d) => d.path)).toEqual(
      ['body.bottom.stiffeners', 'body.roof'],
    );
  });

  it('the result validates against EquipmentResultSchema', () => {
    expect(EquipmentResultSchema.safeParse(run(body({ type: 'double', annularWidth: 600 }))).success).toBe(
      true,
    );
  });
});
