// Default tank wind girder and curb angle sizes from IS 803:1976 (docs/KERNEL.md §7.3, ADR-0074): required
// section modulus Z = c·D²·H (rules.tank), the lightest angle girder of Table 7 (preset.wind-girder, details C
// and D) whose Z for the shell thickness meets it, and the top curb angle by diameter band (rules.tank). Every row
// below is a SYNTHETIC test fixture with round numbers chosen for hand arithmetic (designations `SA n`), not
// data from IS 803 or IS 808; only the coefficient 0.059 matches the shape of the real rule.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createDatasetResolver,
  createEvaluationContext,
  evaluateEquipment,
  tankDefaultCurbAngle,
  tankDefaultWindGirder,
  tankWindGirderRequiredZCm3,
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

const file = (name: string, columns: string[], rows: unknown[][]) => ({
  name,
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns,
  rows,
});

/** Synthetic sections: SA 1 = 5 kg/m, SA 2 = 8 kg/m, SA 3 = 3 kg/m; SA 9 has no row. */
const SECTIONS = file(
  'section.test',
  ['designation', 'kgPerM'],
  [
    ['SA 1', 5],
    ['SA 2', 8],
    ['SA 3', 3],
  ],
);

/**
 * Synthetic Table 7 (Z cm³ for a 5 mm and a 6 mm shell):
 *   C SA 1 single angle 30 / 33 → 5 kg/m      C SA 2 single angle 50 / 55 → 8 kg/m
 *   D SA 3 two angles   60 / 62 → 2 × 3 = 6 kg/m   C SA 9 single angle 40 / 41 → no section row
 *   B SA 1 (curb angle detail) and E B 250 (formed plate) are never default wind girders.
 */
const GIRDERS = file(
  'preset.wind-girder',
  ['key', 'detail', 'detailName', 'member', 'bMm', 'zCm3Shell5', 'zCm3Shell6'],
  [
    ['B SA 1', 'B', 'CURB ANGLE', 'SA 1', null, 100, 100],
    ['C SA 1', 'C', 'SINGLE ANGLE', 'SA 1', null, 30, 33],
    ['C SA 2', 'C', 'SINGLE ANGLE', 'SA 2', null, 50, 55],
    ['C SA 9', 'C', 'SINGLE ANGLE', 'SA 9', null, 40, 41],
    ['D SA 3', 'D', 'TWO ANGLES', 'SA 3', null, 60, 62],
    ['E B 250', 'E', 'FORMED PLATE', null, 250, null, 341],
  ],
);

/** Synthetic rules: curb angle SA 9 up to D 10 000, SA 2 above; Z coefficient 0.059 cm³/m³. */
const RULES = file(
  'rules.tank',
  ['key', 'dMaxMm', 'value', 'section', 'unit'],
  [
    ['TOP CURB ANGLE 1', 10000, null, 'SA 9', 'section'],
    ['TOP CURB ANGLE 2', null, null, 'SA 2', 'section'],
    ['WIND GIRDER Z COEFFICIENT', null, 0.059, null, 'cm3/m3'],
  ],
);

const INDEX = buildDatasetIndex([SECTIONS, GIRDERS, RULES]).index;
const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: INDEX,
};
const resolver = () => createDatasetResolver(INDEX);

const EQ = uid('e0');
const WG = (i: number) => `${EQ}:wind-girder:${i}`;

/** ID 10 000; courses 0–2000 t 10, 2000–4000 t 8, 4000–5500 t `top`; H = 5500. */
function body(top = 6, patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 10000,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 8 },
      { height: 1500, thickness: top },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8 },
    roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
    windGirders: [],
    ...patch,
  };
}

function run(b: TankBody) {
  const eq: Equipment = equipment({ id: EQ, type: 'tank', tag: 'T-101', body: b });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}

describe('tankWindGirderRequiredZCm3: Z = c·D²·H, D and H in m', () => {
  it('D 10 m, H 5.5 m, c 0.059: 0.059 × 100 × 5.5 = 32.45 cm³', () => {
    close(tankWindGirderRequiredZCm3(body(), 0.059), 32.45);
  });

  it('D 30 m, H 5.5 m: 0.059 × 900 × 5.5 = 292.05 cm³', () => {
    close(tankWindGirderRequiredZCm3(body(6, { diameter: 30000 }), 0.059), 292.05);
  });
});

describe('tankDefaultWindGirder: lightest Table 7 angle girder (C, D) meeting Z', () => {
  it('6 mm shell, Z ≥ 32.45: C SA 1 (33, 5 kg/m) beats D SA 3 (62, 6 kg/m) and C SA 2 (55, 8 kg/m)', () => {
    const d = tankDefaultWindGirder(body(), 5000, resolver());
    expect(d.choice).toMatchObject({ key: 'C SA 1', designation: 'SA 1', count: 1, zCm3: 33 });
    close(d.choice!.kgPerM, 5);
    close(d.choice!.requiredZCm3, 32.45);
    expect(d.choice!.shellColumn).toBe('zCm3Shell6');
    expect(d.diagnostics).toEqual([]);
  });

  it('5 mm shell: C SA 1 (30) fails; D SA 3 (60, 2 × 3 = 6 kg/m) beats C SA 2 (50, 8 kg/m)', () => {
    const d = tankDefaultWindGirder(body(5), 5000, resolver());
    expect(d.choice).toMatchObject({ key: 'D SA 3', designation: 'SA 3', count: 2, zCm3: 60 });
    close(d.choice!.kgPerM, 6);
    expect(d.choice!.shellColumn).toBe('zCm3Shell5');
  });

  it('5 mm shell: C SA 9 (Z 40 ≥ 32.45, smaller than the chosen 60) has no section row → warning naming it', () => {
    const d = tankDefaultWindGirder(body(5), 5000, resolver());
    const w = d.diagnostics.find((x) => x.code === 'tank.girder-default-section-missing')!;
    expect(w.severity).toBe('warning');
    expect(w.message).toContain('SA 9');
  });

  it('the shell column follows the course at the girder: at 1000 mm the 10 mm course reads the 6 mm column', () => {
    expect(tankDefaultWindGirder(body(5), 1000, resolver()).choice?.shellColumn).toBe('zCm3Shell6');
  });

  it('nothing meets Z = 292.05 cm³ (D 30 m): tank.girder-default-none, no choice', () => {
    const d = tankDefaultWindGirder(body(6, { diameter: 30000 }), 5000, resolver());
    expect(d.choice).toBeUndefined();
    expect(d.diagnostics.map((x) => x.code)).toEqual(['tank.girder-default-none']);
  });

  it('without rules.tank or preset.wind-girder: no choice, tank.girder-default-unavailable', () => {
    const r = createDatasetResolver(buildDatasetIndex([SECTIONS]).index);
    const d = tankDefaultWindGirder(body(), 5000, r);
    expect(d.choice).toBeUndefined();
    expect(d.diagnostics.map((x) => x.code)).toEqual(['tank.girder-default-unavailable']);
  });
});

describe('wind girder without a section or built-up parts gets the default through evaluateEquipment', () => {
  it('6 mm top course at 5000: SA 1 ring on OD 10 012 → 5 × 10.012π = 50.06π kg', () => {
    const r = run(body(6, { windGirders: [{ elevation: 5000 }] }));
    const l = r.lines.find((x) => x.id === WG(0))!;
    close(l.finishedKg, 50.06 * PI);
    expect(l.basis).toContain('default');
    expect(l.basis).toContain('IS 803');
    expect(l.basis).toContain('Z');
    expect(l.basis).toContain('32.45');
    expect(r.diagnostics.map((d) => d.code)).not.toContain('tank.girder-size-missing');
  });

  it('5 mm top course: two SA 3 rings on OD 10 010 → 2 × 3 × 10.01π = 60.06π kg, plus the missing-row warning', () => {
    const r = run(body(5, { windGirders: [{ elevation: 5000 }] }));
    const p = r.primitives!.filter((x) => x.lineId === WG(0));
    expect(p.map((x) => [x.id, x.qty])).toEqual([[`${WG(0)}:section`, 2]]);
    close(r.lines.find((x) => x.id === WG(0))!.finishedKg, 60.06 * PI);
    const w = r.diagnostics.find((d) => d.code === 'tank.girder-default-section-missing')!;
    expect(w).toMatchObject({ severity: 'warning', sourceId: EQ, path: 'body.windGirders.0' });
  });

  it('the line cites the rule and Table 7 rows as well as the section row', () => {
    const r = run(body(6, { windGirders: [{ elevation: 5000 }] }));
    const sources = r.lines.find((x) => x.id === WG(0))!.provenance.map((p) => `${p.source}|${p.rowId}`);
    expect(sources).toEqual(
      expect.arrayContaining([
        'section.test|SA 1',
        'preset.wind-girder|C SA 1',
        'rules.tank|WIND GIRDER Z COEFFICIENT',
      ]),
    );
  });

  it('an entered section still wins (no default rows cited)', () => {
    const r = run(body(6, { windGirders: [{ elevation: 5000, sectionId: 'SA 2' }] }));
    const l = r.lines.find((x) => x.id === WG(0))!;
    close(l.finishedKg, 8 * 10.012 * PI);
    expect(l.provenance.map((p) => p.source)).toEqual(['section.test']);
  });

  it('no default fits (D 30 m): warning, no line', () => {
    const r = run(body(6, { diameter: 30000, windGirders: [{ elevation: 5000 }] }));
    expect(r.lines.find((x) => x.id === WG(0))).toBeUndefined();
    const w = r.diagnostics.find((d) => d.code === 'tank.girder-default-none')!;
    expect(w).toMatchObject({ severity: 'warning', sourceId: EQ, path: 'body.windGirders.0' });
  });
});

describe('tankDefaultCurbAngle: IS 803 top curb angle by diameter band', () => {
  it('D 10 000 is in the first band (≤ 10 000, inclusive): SA 9, which has no section row → warning', () => {
    const d = tankDefaultCurbAngle(10000, resolver());
    expect(d.designation).toBe('SA 9');
    expect(d.sectionFound).toBe(false);
    expect(d.provenance?.rowId).toBe('TOP CURB ANGLE 1');
    expect(d.diagnostics.map((x) => x.code)).toEqual(['tank.curb-angle-default-missing']);
    expect(d.diagnostics[0]!.severity).toBe('warning');
  });

  it('D 10 001 falls in the open last band: SA 2, found', () => {
    const d = tankDefaultCurbAngle(10001, resolver());
    expect(d.designation).toBe('SA 2');
    expect(d.sectionFound).toBe(true);
    expect(d.diagnostics).toEqual([]);
  });

  it('without rules.tank: no designation, tank.curb-angle-default-unavailable', () => {
    const d = tankDefaultCurbAngle(10000, createDatasetResolver(buildDatasetIndex([SECTIONS]).index));
    expect(d.designation).toBeUndefined();
    expect(d.diagnostics.map((x) => x.code)).toEqual(['tank.curb-angle-default-unavailable']);
  });
});
