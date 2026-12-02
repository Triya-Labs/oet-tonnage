// Tank section grids and section arrays, M6 item 3 (docs/KERNEL.md §7.2, ADR-0068): a square grid of one section
// over a circle (bottom stiffeners now, flat-roof stiffeners in M6 item 4) and `count` sections of one length
// (rafters, girders, columns in M6 items 4–5). Mass = Σ member length × kg/m from the `section.*` datasets.
// Expected values are derived by hand in the comments. Section rows are the synthetic test fixtures
// `AA 100` = 10 kg/m and `BB 200` = 20 kg/m, not shipped dataset values.
import { describe, expect, it } from 'vitest';
import {
  EquipmentResultSchema,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  sectionArrayPrimitive,
  sectionGridItem,
  sectionGridMembers,
  type Equipment,
  type EvaluationEnvironment,
  type TankBody,
} from '../../src/index';
import { SECTION_AA, SECTION_BB } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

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

describe('sectionGridMembers: a square grid centred on the axis, full chords both ways (KERNEL §7.2)', () => {
  /**
   * Ø 10 000 (R 5000), spacing 2000. Grid lines at x = 0, ±2000, ±4000 (±6000 is outside), the same in y.
   *   k = 0: chord 2·5000 = 10 000; 1 line each way → 2 members.
   *   k = 1: chord 2·√(5000² − 2000²) = 2·√21 000 000 = 2000·√21 = 9165.15 mm; ±, each way → 4 members.
   *   k = 2: chord 2·√(5000² − 4000²) = 2·3000 = 6000; 4 members.
   * 10 members; Σ = 2 × 10 000 + 4 × 2000√21 + 4 × 6000 = 44 000 + 8000√21 = 80 660.6 mm.
   */
  const g = sectionGridMembers(10000, 2000);

  it('three chord groups 10 000 × 2, 2000√21 × 4, 6000 × 4; 10 members, Σ 44 000 + 8000√21 mm', () => {
    expect(g.groups.map((x) => [x.offsetMm, x.count])).toEqual([
      [0, 2],
      [2000, 4],
      [4000, 4],
    ]);
    close(g.groups[0]!.lengthMm, 10000);
    close(g.groups[1]!.lengthMm, 2000 * SQRT21);
    close(g.groups[2]!.lengthMm, 6000);
    expect(g.memberCount).toBe(10);
    close(g.totalLengthMm, 44000 + 8000 * SQRT21);
  });

  it('a line tangent to the circle is no member: Ø 10 000 at 2500 → x = 0, ±2500 (±5000 touches) → 6 members', () => {
    // k = 1: 2·√(5000² − 2500²) = 2·√18 750 000 = 5000·√3 = 8660.25 mm. Σ = 2 × 10 000 + 4 × 5000√3.
    const t = sectionGridMembers(10000, 2500);
    expect(t.groups.map((x) => x.count)).toEqual([2, 4]);
    close(t.groups[1]!.lengthMm, 5000 * Math.sqrt(3));
    close(t.totalLengthMm, 20000 + 20000 * Math.sqrt(3));
  });

  it('a spacing at or above the radius leaves the centre cross: Ø 10 000 at 7000 → 2 × 10 000', () => {
    const t = sectionGridMembers(10000, 7000);
    expect(t.memberCount).toBe(2);
    close(t.totalLengthMm, 20000);
  });

  it('non-positive or non-finite inputs → no members', () => {
    for (const [d, s] of [
      [0, 1000],
      [10000, 0],
      [Number.NaN, 1000],
      [10000, Number.POSITIVE_INFINITY],
    ] as const) {
      const t = sectionGridMembers(d, s);
      expect(t.memberCount).toBe(0);
      expect(t.groups).toEqual([]);
      expect(t.totalLengthMm).toBe(0);
    }
  });
});

describe('sectionArrayPrimitive: count × length × kg/m (KERNEL §7.2)', () => {
  it('a given length wins over the geometry length: 12 × BB 200 × 4500 → section L 4500, qty 12', () => {
    const r = sectionArrayPrimitive({
      id: 'p',
      array: { sectionId: 'BB 200', count: 12, length: 4500 },
      geometryLengthMm: 5000,
      path: 'body.roof.rafters',
    });
    expect(r.diagnostics).toEqual([]);
    expect(r.primitive).toMatchObject({
      id: 'p',
      kind: 'section',
      params: { designation: 'BB 200', L: 4500 },
      qty: 12,
      form: 'section',
    });
    expect(r.primitive!.note).toContain('given');
  });

  it('no given length → the geometry length, named in the note', () => {
    const r = sectionArrayPrimitive({
      id: 'p',
      array: { sectionId: 'BB 200', count: 4 },
      geometryLengthMm: 5000,
      geometryNote: 'slant length',
      path: 'body.roof.columns',
    });
    expect(r.primitive?.params).toEqual({ designation: 'BB 200', L: 5000 });
    expect(r.primitive!.note).toContain('slant length');
  });

  it('neither a given nor a geometry length → no primitive, tank.section-length-missing on the array', () => {
    const r = sectionArrayPrimitive({
      id: 'p',
      array: { sectionId: 'BB 200', count: 4 },
      path: 'body.roof.columns',
    });
    expect(r.primitive).toBeUndefined();
    expect(r.diagnostics).toMatchObject([
      { severity: 'error', code: 'tank.section-length-missing', path: 'body.roof.columns.length' },
    ]);
  });

  it('count 0 → nothing, no diagnostic', () => {
    const r = sectionArrayPrimitive({ id: 'p', array: { sectionId: 'BB 200', count: 0 }, path: 'x' });
    expect(r).toEqual({ diagnostics: [] });
  });
});

describe('sectionGridItem: one line, one section primitive per chord group', () => {
  it('Ø 10 000 at 2000 in AA 100: primitives :0 (L 10 000 × 2), :1 (L 2000√21 × 4), :2 (L 6000 × 4)', () => {
    const r = sectionGridItem({
      id: 'L',
      label: 'Grid',
      sourceId: EQ,
      category: 'welded-internal',
      grid: { sectionId: 'AA 100', spacing: 2000 },
      diameterMm: 10000,
      extent: 'inside diameter',
      path: 'body.roof.stiffeners',
    });
    expect(r.diagnostics).toEqual([]);
    const line = r.item && 'line' in r.item ? r.item.line : undefined;
    expect(line).toMatchObject({ id: 'L', label: 'Grid', category: 'welded-internal', source: 'elements' });
    expect(line!.primitives.map((p) => [p.id, p.qty])).toEqual([
      ['L:0', 2],
      ['L:1', 4],
      ['L:2', 4],
    ]);
    close(line!.primitives[1]!.params['L'] as number, 2000 * SQRT21);
    expect(line!.primitives.every((p) => p.kind === 'section' && p.form === 'section')).toBe(true);
    expect(line!.primitives[1]!.note).toContain('±2000');
  });

  it('a grid denser than 1000 members is refused with tank.section-grid-too-dense on the spacing', () => {
    // Ø 10 000 at 10 mm: 999 lines each way (x = 0, ±10 … ±4990) → 1998 members > 1000.
    const r = sectionGridItem({
      id: 'L',
      label: 'Grid',
      sourceId: EQ,
      category: 'welded-external',
      grid: { sectionId: 'AA 100', spacing: 10 },
      diameterMm: 10000,
      extent: 'inside diameter',
      path: 'body.bottom.stiffeners',
    });
    expect(r.item).toBeUndefined();
    expect(r.diagnostics).toMatchObject([
      { severity: 'error', code: 'tank.section-grid-too-dense', path: 'body.bottom.stiffeners.spacing' },
    ]);
  });
});

function body(patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 10000,
    courses: [{ height: 2000, thickness: 10 }],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8, stiffeners: { sectionId: 'AA 100', spacing: 2000 } },
    roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
    windGirders: [],
    ...patch,
  };
}

function run(b: TankBody) {
  const eq: Equipment = equipment({ id: EQ, type: 'tank', tag: 'T-101', body: b });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}

describe('bottom stiffeners through evaluateEquipment', () => {
  /**
   * Grid of AA 100 (10 kg/m) at 2000 under the bottom, over the inside diameter 10 000:
   *   Σ length 44 000 + 8000√21 mm = 44 + 8√21 m → (44 + 8√21) × 10 = 440 + 80√21 kg = 806.606 kg.
   */
  const result = run(body());
  const line = result.lines.find((l) => l.id === `${EQ}:bottom-stiffeners`);

  it('one welded-external line `Bottom stiffeners`: (44 + 8√21) m × 10 kg/m = 440 + 80√21 kg', () => {
    expect(line).toBeDefined();
    expect(line!.label).toBe('Bottom stiffeners');
    expect(line!.category).toBe('welded-external');
    close(line!.finishedKg, 440 + 80 * SQRT21);
  });

  /**
   * With the bottom plates (ADR-0067): sketch t 8 over Db = 10 000 + 2 × 10 + 2 × 50 = 10 120, lap 0 (fixture):
   * π/4 × 10.12² × 0.008 = 0.2048288π m³ × 7850 = 1607.90608π kg.
   * With the roof (ADR-0071): cone 1:16, t 6 over Dr = 10 000 + 2 × 10 = 10 020, lap 0: π/4 × 10.02² ×
   * √(257/256) m² × 0.006 × 7850 = 25.1001 × 47.1 / 16 · √257 · π = 73.888419375·√257·π kg.
   */
  it('the stiffeners count in fabrication with the course, bottom and roof: course + 1607.90608π + roof + 440 + 80√21 kg', () => {
    const course = result.lines.find((l) => l.id === `${EQ}:course:0`)!;
    const roof = 73.888419375 * Math.sqrt(257) * Math.PI;
    close(
      result.weights.fabrication.modelled,
      course.finishedKg + 1607.90608 * Math.PI + roof + 440 + 80 * SQRT21,
    );
  });

  it('each primitive basis names the designation, the cut length and the kg/m', () => {
    const p = result.primitives!.find((x) => x.id === `${EQ}:bottom-stiffeners:1`)!;
    expect(p.basis).toContain('AA 100');
    expect(p.basis).toContain('9165.151');
    expect(p.basis).toContain('10 kg/m');
    expect(p.material?.form).toBe('section');
  });

  it('the bottom stiffeners are no longer reported as not evaluated', () => {
    const missing = result.diagnostics.filter((d) => d.code === 'evaluate.builder-missing');
    expect(missing.map((d) => d.path)).not.toContain('body.bottom.stiffeners');
  });

  it('a designation no section dataset lists → geometry.dataset-missing, the line weighs 0', () => {
    const r = run(
      body({
        bottom: { type: 'flat', sketchThickness: 8, stiffeners: { sectionId: 'ZZ 1', spacing: 2000 } },
      }),
    );
    expect(codes(r.diagnostics)).toContain('geometry.dataset-missing');
    expect(r.lines.find((l) => l.id === `${EQ}:bottom-stiffeners`)!.finishedKg).toBe(0);
  });

  it('no stiffeners entered → no line', () => {
    const r = run(body({ bottom: { type: 'flat', sketchThickness: 8 } }));
    expect(r.lines.some((l) => l.id === `${EQ}:bottom-stiffeners`)).toBe(false);
  });

  it('validates against EquipmentResultSchema and is deterministic', () => {
    expect(EquipmentResultSchema.safeParse(result).success).toBe(true);
    expect(run(body())).toEqual(result);
  });
});
