// Tank curb angle and wind girders, M6 item 6 (docs/KERNEL.md §7.3, ADR-0069): a ring of the entered section
// rolled round the shell outside diameter at its elevation, plus any built-up primitives. Expected values are
// derived by hand in the comments. The section rows are a SYNTHETIC test fixture (round kg/m chosen for easy
// hand arithmetic), not data from any catalogue; carbon steel plate ρ 7850 kg/m³ (materials fixture).
import { describe, expect, it } from 'vitest';
import {
  EquipmentResultSchema,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  tankRingAt,
  type Equipment,
  type EvaluationEnvironment,
  type TankBody,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

/** Synthetic section catalogue: TA 65 = 6 kg/m, TA 100 = 12 kg/m. */
const SECTIONS = {
  name: 'section.test',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['designation', 'kgPerM'],
  rows: [
    ['TA 65', 6],
    ['TA 100', 12],
  ],
};

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([SECTIONS]).index,
};

const EQ = uid('e0');
const CURB = `${EQ}:curb-angle`;
const WG = (i: number) => `${EQ}:wind-girder:${i}`;

/**
 * Tank 10 000 ID, three courses (bottom first): 0–2000 t 10, 2000–4000 t 8, 4000–5500 t 6. Shell outside
 * diameter OD = ID + 2t: course 1 10 020, course 2 10 016, course 3 10 012. Shell height H = 5500.
 */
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
    bottom: { type: 'flat', sketchThickness: 8 },
    roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
    windGirders: [],
    ...patch,
  };
}

function tank(patch: Partial<TankBody> = {}): Equipment {
  return equipment({ id: EQ, type: 'tank', tag: 'T-101', body: body(patch) });
}

function run(eq: Equipment, env: EvaluationEnvironment = ENV) {
  const ctx = createEvaluationContext(project([eq]), env);
  return evaluateEquipment(ctx, eq).result;
}

const line = (r: ReturnType<typeof run>, id: string) => r.lines.find((l) => l.id === id);
const missingPaths = (r: ReturnType<typeof run>) =>
  r.diagnostics.filter((d) => d.code === 'evaluate.builder-missing').map((d) => d.path);

describe('tankRingAt: the course and shell OD a ring at an elevation is rolled on', () => {
  const b = body();

  it('at 1000 mm: course 1 (0–2000, t 10), OD 10 000 + 2 × 10 = 10 020, L = 10 020π mm', () => {
    const r = tankRingAt(b, 1000);
    expect(r.courseIndex).toBe(0);
    expect(r.outsideDiameterMm).toBe(10020);
    close(r.lengthMm, 10020 * PI);
    expect(r.aboveShell).toBe(false);
  });

  it('on a seam (2000 mm) the upper course carries it: course 2, t 8, OD 10 016', () => {
    const r = tankRingAt(b, 2000);
    expect(r.courseIndex).toBe(1);
    expect(r.outsideDiameterMm).toBe(10016);
  });

  it('at the bottom (0) course 1; at the top of the shell (5500) course 3, OD 10 012', () => {
    expect(tankRingAt(b, 0).courseIndex).toBe(0);
    const top = tankRingAt(b, 5500);
    expect(top.courseIndex).toBe(2);
    expect(top.outsideDiameterMm).toBe(10012);
    expect(top.aboveShell).toBe(false);
  });

  it('above the shell (6000 > 5500): the top course, flagged aboveShell', () => {
    const r = tankRingAt(b, 6000);
    expect(r.courseIndex).toBe(2);
    expect(r.outsideDiameterMm).toBe(10012);
    expect(r.aboveShell).toBe(true);
  });
});

describe('curb angle: section kg/m × π × top-course OD', () => {
  const r = run(tank({ curbAngle: { sectionId: 'TA 65' } }));
  const l = line(r, CURB)!;

  it('one welded-external line from the tank body', () => {
    expect(l).toBeDefined();
    expect(l.label).toBe('Curb angle');
    expect(l.category).toBe('welded-external');
    expect(l.source).toBe('elements');
    expect(l.sourceId).toBe(EQ);
  });

  it('top course t 6: OD 10 012, L = 10.012π m × 6 kg/m = 60.072π kg', () => {
    close(l.finishedKg, 60.072 * PI);
    close(r.primitives!.find((x) => x.lineId === CURB)!.lengthM, 10.012 * PI);
  });

  it('the section primitive carries the designation, the section material and the dataset provenance', () => {
    const p = r.primitives!.find((x) => x.lineId === CURB)!;
    expect(p.id).toBe(`${CURB}:section`);
    expect(p.material?.form).toBe('section');
    expect(p.material?.specId).toBe('is-2062-section');
    expect(l.provenance.map((x) => x.source)).toEqual(['section.test']);
  });

  it('the basis gives the section, the OD it is rolled on and the length', () => {
    expect(l.basis).toContain('curb angle TA 65');
    expect(l.basis).toContain('OD 10012');
    expect(l.basis).toContain('t 6');
    expect(l.basis).toContain('6 kg/m');
  });

  it('is no longer reported as not evaluated', () => {
    expect(missingPaths(r)).not.toContain('body.curbAngle');
  });

  it('adds to the fabrication weight: courses + 60.072π kg', () => {
    const without = run(tank());
    close(r.weights.fabrication.modelled - without.weights.fabrication.modelled, 60.072 * PI);
  });
});

describe('wind girders: one line per girder at its own course OD', () => {
  const r = run(
    tank({
      windGirders: [
        { elevation: 5000, sectionId: 'TA 100' },
        { elevation: 1000, sectionId: 'TA 100' },
      ],
    }),
  );

  it('lines after the courses and the bottom (ADR-0067), in entered order, labelled Wind girder 1, 2, then the roof', () => {
    expect(r.lines.map((x) => x.id).filter((id) => !id.includes(':test-water:'))).toEqual([
      `${EQ}:course:0`,
      `${EQ}:course:1`,
      `${EQ}:course:2`,
      `${EQ}:bottom:sketch`,
      WG(0),
      WG(1),
      `${EQ}:roof:plate`,
    ]);
    expect(line(r, WG(0))!.label).toBe('Wind girder 1');
    expect(line(r, WG(1))!.label).toBe('Wind girder 2');
    expect(line(r, WG(0))!.category).toBe('welded-external');
  });

  it('girder 1 at 5000 (course 3, t 6): OD 10 012 → 12 kg/m × 10.012π m = 120.144π kg', () => {
    close(line(r, WG(0))!.finishedKg, 120.144 * PI);
  });

  it('girder 2 at 1000 (course 1, t 10): OD 10 020 → 12 × 10.02π = 120.24π kg', () => {
    close(line(r, WG(1))!.finishedKg, 120.24 * PI);
  });

  it('the basis names the elevation and the course', () => {
    const b = line(r, WG(0))!.basis;
    expect(b).toContain('wind girder 1 TA 100');
    expect(b).toContain('at 5000');
    expect(b).toContain('course 3');
    expect(b).toContain('OD 10012');
  });

  it('wind girders are no longer reported as not evaluated; no warnings for girders on the shell', () => {
    expect(missingPaths(r)).toEqual([]);
    expect(r.diagnostics.filter((d) => d.code.startsWith('tank.'))).toEqual([]);
  });

  it('the result validates against EquipmentResultSchema and is deterministic', () => {
    expect(EquipmentResultSchema.safeParse(r).success).toBe(true);
    expect(
      run(
        tank({
          windGirders: [
            { elevation: 5000, sectionId: 'TA 100' },
            { elevation: 1000, sectionId: 'TA 100' },
          ],
        }),
      ),
    ).toEqual(r);
  });
});

describe('built-up wind girder: entered primitives on the same line', () => {
  /**
   * Girder at 3000 (course 2, t 8, OD 10 016): TA 65 ring 6 kg/m × 10.016π m = 60.096π kg, plus a flat ring
   * plate (annulus od 10 416, id 10 016, t 8, CS plate ρ 7850): A = π/4 × (10 416² − 10 016²) mm²
   * = π/4 × (400 × 20 432) = 2 043 200π mm² = 2.0432π m²; m = 2.0432π × 0.008 × 7850 = 128.31296π kg.
   * Line = 60.096π + 128.31296π = 188.40896π kg.
   */
  const web = { id: 'web', kind: 'annulus' as const, params: { od: 10416, id: 10016, t: 8 }, qty: 1 };
  const r = run(tank({ windGirders: [{ elevation: 3000, sectionId: 'TA 65', builtUp: [web] }] }));

  it('section ring + ring plate = 188.40896π kg', () => {
    close(line(r, WG(0))!.finishedKg, 188.40896 * PI);
  });

  it('built-up primitives keep their kind and params, with ids under the line', () => {
    const ps = r.primitives!.filter((x) => x.lineId === WG(0));
    expect(ps.map((p) => p.id)).toEqual([`${WG(0)}:section`, `${WG(0)}:built-up:web`]);
    close(ps[1]!.finishedKg, 128.31296 * PI);
    expect(ps[1]!.material?.form).toBe('plate');
  });

  it('built-up only (no section): just the plate, 128.31296π kg', () => {
    const only = run(tank({ windGirders: [{ elevation: 3000, builtUp: [web] }] }));
    const ps = only.primitives!.filter((x) => x.lineId === WG(0));
    expect(ps.map((p) => p.id)).toEqual([`${WG(0)}:built-up:web`]);
    close(line(only, WG(0))!.finishedKg, 128.31296 * PI);
  });
});

describe('problems', () => {
  it('a girder with neither a section nor built-up parts: tank.girder-size-missing warning, no line', () => {
    const r = run(tank({ windGirders: [{ elevation: 3000 }] }));
    expect(line(r, WG(0))).toBeUndefined();
    const d = r.diagnostics.find((x) => x.code === 'tank.girder-size-missing')!;
    expect(d).toMatchObject({ severity: 'warning', sourceId: EQ, path: 'body.windGirders.0' });
  });

  it('an empty built-up list counts as none', () => {
    const r = run(tank({ windGirders: [{ elevation: 3000, builtUp: [] }] }));
    expect(line(r, WG(0))).toBeUndefined();
    expect(r.diagnostics.map((x) => x.code)).toContain('tank.girder-size-missing');
  });

  it('a girder above the top of the shell: tank.girder-above-shell warning, weighed on the top course', () => {
    // 6000 > H 5500 → top course OD 10 012: 12 × 10.012π = 120.144π kg.
    const r = run(tank({ windGirders: [{ elevation: 6000, sectionId: 'TA 100' }] }));
    close(line(r, WG(0))!.finishedKg, 120.144 * PI);
    const d = r.diagnostics.find((x) => x.code === 'tank.girder-above-shell')!;
    expect(d).toMatchObject({ severity: 'warning', sourceId: EQ, path: 'body.windGirders.0.elevation' });
  });

  it('a designation not in any section dataset: the geometry error, zero mass', () => {
    const r = run(tank({ curbAngle: { sectionId: 'ZZ 9' } }));
    expect(line(r, CURB)!.finishedKg).toBe(0);
    expect(r.diagnostics.map((x) => x.code)).toContain('geometry.dataset-missing');
  });

  it('no section datasets loaded at all: still a line, with the geometry error', () => {
    const r = run(tank({ curbAngle: { sectionId: 'TA 65' } }), { materials: ENV.materials });
    expect(line(r, CURB)!.finishedKg).toBe(0);
    expect(r.diagnostics.map((x) => x.code)).toContain('geometry.dataset-missing');
  });
});
