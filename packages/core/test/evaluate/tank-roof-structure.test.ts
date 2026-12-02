// Supported cone roof structure, M6 item 5 (docs/KERNEL.md §7.7, ADR-0073): rafters (edge to apex along the
// slant), girders (polygon sides on the column ring at half the roof radius), columns (one centre column to the
// apex, the others on the ring up to the roof surface there), the IS 803 rafter spacing check, the default
// counts helper and the roof-plan geometry for the sketch. Expected values are derived by hand in the comments.
// Section rows are the synthetic test fixtures `AA 100` = 10 kg/m and `BB 200` = 20 kg/m; every `rules.tank`
// row below is a SYNTHETIC fixture with round numbers chosen for hand arithmetic, not data from IS 803.
import { describe, expect, it } from 'vitest';
import {
  EquipmentResultSchema,
  buildDatasetIndex,
  createDatasetResolver,
  createEvaluationContext,
  evaluateEquipment,
  roofStructureItems,
  tankDefaultRoofStructure,
  tankRoofLineId,
  tankRoofPlan,
  tankRoofStructure,
  tankSketch,
  type Equipment,
  type EvaluationEnvironment,
  type TankBody,
} from '../../src/index';
import { SECTION_AA, SECTION_BB } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const SQRT2 = Math.SQRT2;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

/** Synthetic rules: outer rafter spacing 3000, centre column only up to D 12 000, girder 5000, rafter span 6000. */
const RULES = {
  name: 'rules.tank',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { length: 'mm' },
  columns: ['key', 'dMaxMm', 'value', 'unit'],
  rows: [
    ['ROOF RAFTER OUTER SPACING', null, 3000, 'mm'],
    ['ROOF CENTRE COLUMN ONLY', 12000, 1, 'mm'],
    ['ROOF GIRDER LENGTH', null, 5000, 'mm'],
    ['ROOF RAFTER SPAN', null, 6000, 'mm'],
  ],
};

const MATERIALS = { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' };
const INDEX = buildDatasetIndex([SECTION_AA, SECTION_BB, RULES]).index;
const NO_RULES = buildDatasetIndex([SECTION_AA, SECTION_BB]).index;
const ENV: EvaluationEnvironment = { materials: MATERIALS, datasets: INDEX };

const EQ = uid('e0');
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);
const R = (part: 'rafters' | 'girders' | 'columns') => tankRoofLineId(EQ, part);

/**
 * ID 9988, courses 2000 t 10 + 2000 t 6 → H 4000; roof edge Dr = 9988 + 2 × 6 = 10 000, Rr 5000.
 * Slope 0.75 → rise 3750, slant √(5000² + 3750²) = 6250 (3-4-5 triangle). Column ring r_g = Rr/2 = 2500.
 */
type Roof = TankBody['roof'];
function body(roof: Partial<Roof> = {}, patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 9988,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 6 },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 8 },
    roof: { type: 'cone-supported', thickness: 5, slope: 0.75, ...roof },
    windGirders: [],
    ...patch,
  };
}

const FULL: Partial<Roof> = {
  rafters: { sectionId: 'AA 100', count: 8 },
  girders: { sectionId: 'AA 100', count: 6 },
  columns: { sectionId: 'BB 200', count: 7 },
};

function run(b: TankBody, env: EvaluationEnvironment = ENV) {
  const eq: Equipment = equipment({ id: EQ, type: 'tank', tag: 'T-101', body: b });
  return evaluateEquipment(createEvaluationContext(project([eq]), env), eq);
}

describe('tankRoofStructure: member lengths from the roof geometry (KERNEL §7.7)', () => {
  it('rafter = slant 6250; ring r 2500; 6 girders: 2 × 2500 × sin 30° = 2500; columns 4000 + 3750 = 7750 and 4000 + 1875 = 5875', () => {
    const g = tankRoofStructure(body(FULL));
    expect(g.edgeRadiusMm).toBe(5000);
    expect(g.shellHeightMm).toBe(4000);
    close(g.riseMm, 3750);
    close(g.rafterLengthMm, 6250);
    expect(g.ringRadiusMm).toBe(2500);
    close(g.girderLengthMm, 2500);
    close(g.centreColumnHeightMm, 7750);
    // Ring columns stand at r 2500 where the cone is rise × (1 − 2500/5000) = 1875 over the edge.
    close(g.ringColumnHeightMm, 5875);
    expect(g.ringColumnCount).toBe(6);
  });

  it('4 girders: 2 × 2500 × sin 45° = 2500√2 = 3535.53 mm', () => {
    close(
      tankRoofStructure(body({ ...FULL, girders: { sectionId: 'AA 100', count: 4 } })).girderLengthMm,
      2500 * SQRT2,
    );
  });

  it('fewer than 3 girders make no polygon: no geometry length', () => {
    expect(
      tankRoofStructure(body({ ...FULL, girders: { sectionId: 'AA 100', count: 2 } })).girderLengthMm,
    ).toBeUndefined();
  });

  it('no slope: no rafter length or column heights (the roof reports the slope), girders still from the ring', () => {
    const g = tankRoofStructure(body({ ...FULL, slope: undefined }));
    expect(g.rafterLengthMm).toBeUndefined();
    expect(g.centreColumnHeightMm).toBeUndefined();
    expect(g.ringColumnHeightMm).toBeUndefined();
    close(g.girderLengthMm, 2500);
  });
});

describe('supported cone structure lines through evaluateEquipment', () => {
  const { result } = run(body(FULL));
  const line = (part: 'rafters' | 'girders' | 'columns') => result.lines.find((l) => l.id === R(part));

  it('rafters: 8 × AA 100 × 6250 mm = 50 m × 10 kg/m = 500 kg', () => {
    const l = line('rafters')!;
    expect(l.label).toBe('Roof rafters');
    expect(l.category).toBe('welded-internal');
    close(l.finishedKg, 500);
    expect(l.flags.installedDuringTest).toBeUndefined();
  });

  it('girders: 6 × AA 100 × 2500 mm = 15 m × 10 kg/m = 150 kg', () => {
    const l = line('girders')!;
    expect(l.label).toBe('Roof girders');
    close(l.finishedKg, 150);
  });

  it('columns: 1 × 7750 + 6 × 5875 = 43 000 mm of BB 200 × 20 kg/m = 860 kg, installed during the test', () => {
    const l = line('columns')!;
    expect(l.label).toBe('Roof columns');
    close(l.finishedKg, 860);
    expect(l.flags.installedDuringTest).toBe(true);
    expect(l.primitives.map((p) => [p.id, p.qty])).toEqual([
      [`${R('columns')}:centre`, 1],
      [`${R('columns')}:ring`, 6],
    ]);
  });

  it('the bases name the geometry so each length is recomputable', () => {
    const basis = (id: string) => result.primitives!.find((p) => p.id === id)!.basis;
    expect(basis(`${R('rafters')}:section`)).toContain('6250');
    expect(basis(`${R('rafters')}:section`)).toContain('3750');
    expect(basis(`${R('girders')}:section`)).toContain('2500');
    expect(basis(`${R('girders')}:section`)).toContain('sin(180°/6)');
    expect(basis(`${R('columns')}:centre`)).toContain('7750');
    expect(basis(`${R('columns')}:ring`)).toContain('5875');
  });

  it('no builder-missing, no structure warnings for a consistent layout', () => {
    expect(codes(result.diagnostics)).not.toContain('evaluate.builder-missing');
    expect(codes(result.diagnostics)).not.toContain('tank.roof-structure-mismatch');
    expect(codes(result.diagnostics)).not.toContain('tank.roof-structure-missing');
  });

  it('given lengths win: 8 rafters × 6000, columns 3 × 7000 in one primitive', () => {
    const { result: r } = run(
      body({
        rafters: { sectionId: 'AA 100', count: 8, length: 6000 },
        columns: { sectionId: 'BB 200', count: 3, length: 7000 },
      }),
    );
    // 8 × 6 m × 10 = 480 kg; 3 × 7 m × 20 = 420 kg.
    close(r.lines.find((l) => l.id === R('rafters'))!.finishedKg, 480);
    const cols = r.lines.find((l) => l.id === R('columns'))!;
    close(cols.finishedKg, 420);
    expect(cols.primitives.map((p) => p.id)).toEqual([`${R('columns')}:section`]);
  });

  it('a single centre column: 1 × 7750 mm × 20 = 155 kg, no ring primitive', () => {
    const { result: r } = run(body({ rafters: FULL.rafters, columns: { sectionId: 'BB 200', count: 1 } }));
    const cols = r.lines.find((l) => l.id === R('columns'))!;
    close(cols.finishedKg, 155);
    expect(cols.primitives.map((p) => p.id)).toEqual([`${R('columns')}:centre`]);
  });

  it('the columns line spans the liquid from 0 to its tallest column (for displacement)', () => {
    const items = (b: TankBody) =>
      roofStructureItems({
        equipment: equipment({ id: EQ, type: 'tank', tag: 'T-101', body: b }),
        datasets: createDatasetResolver(INDEX),
      }).items;
    const cols = items(body(FULL)).find((i) => 'line' in i && i.line.id === R('columns'));
    expect(cols?.levelRangeMm).toEqual({ from: 0, to: 7750 });
    const given = items(body({ ...FULL, columns: { sectionId: 'BB 200', count: 3, length: 7000 } }));
    expect(given.find((i) => 'line' in i && i.line.id === R('columns'))?.levelRangeMm).toEqual({
      from: 0,
      to: 7000,
    });
  });

  it('girders that do not match the ring columns (g ≠ columns − 1) → info tank.roof-structure-mismatch, still weighed', () => {
    const { result: r } = run(body({ ...FULL, girders: { sectionId: 'AA 100', count: 4 } }));
    const d = r.diagnostics.find((x) => x.code === 'tank.roof-structure-mismatch')!;
    expect(d.severity).toBe('info');
    expect(d.path).toBe('body.roof.girders.count');
    expect(d.sourceId).toBe(EQ);
    close(r.lines.find((l) => l.id === R('girders'))!.finishedKg, 4 * 2.5 * SQRT2 * 10);
  });

  it('no rafters on a supported cone → warning tank.roof-structure-missing on body.roof.rafters', () => {
    const { result: r } = run(body());
    const d = r.diagnostics.find((x) => x.code === 'tank.roof-structure-missing')!;
    expect(d.severity).toBe('warning');
    expect(d.path).toBe('body.roof.rafters');
    expect(r.lines.some((l) => l.id === R('rafters'))).toBe(false);
  });

  it('no slope and no given length → tank.section-length-missing on rafters and columns (girders still weighed)', () => {
    const { result: r } = run(body({ ...FULL, slope: undefined }));
    const paths = r.diagnostics.filter((d) => d.code === 'tank.section-length-missing').map((d) => d.path);
    expect(paths).toEqual(['body.roof.rafters.length', 'body.roof.columns.length']);
    close(r.lines.find((l) => l.id === R('girders'))!.finishedKg, 150);
  });

  it('2 girders and no length → tank.section-length-missing on the girders', () => {
    const { result: r } = run(body({ ...FULL, girders: { sectionId: 'AA 100', count: 2 } }));
    expect(r.diagnostics.find((d) => d.code === 'tank.section-length-missing')?.path).toBe(
      'body.roof.girders.length',
    );
  });

  it('rafter spacing over the rule: π × 9988 / 8 = 3922.3 mm > 3000 → warning tank.roof-rafter-spacing', () => {
    const d = result.diagnostics.find((x) => x.code === 'tank.roof-rafter-spacing')!;
    expect(d.severity).toBe('warning');
    expect(d.path).toBe('body.roof.rafters.count');
    expect(d.message).toContain('3922');
    // 11 rafters: π × 9988 / 11 = 2852.6 ≤ 3000, no warning.
    const ok = run(body({ ...FULL, rafters: { sectionId: 'AA 100', count: 11 } })).result;
    expect(codes(ok.diagnostics)).not.toContain('tank.roof-rafter-spacing');
  });

  it('without the rules row the spacing is not checked', () => {
    const r = run(body(FULL), { materials: MATERIALS, datasets: NO_RULES }).result;
    expect(codes(r.diagnostics)).not.toContain('tank.roof-rafter-spacing');
    close(r.lines.find((l) => l.id === R('rafters'))!.finishedKg, 500);
  });

  it('the structure of a roof that is not a supported cone is ignored (roof info), no lines', () => {
    const r = run(body({ ...FULL, type: 'cone-self' })).result;
    expect(r.lines.some((l) => l.id === R('rafters') || l.id === R('columns'))).toBe(false);
    expect(codes(r.diagnostics)).toContain('tank.roof-field-ignored');
  });

  it('validates against EquipmentResultSchema and is deterministic', () => {
    expect(EquipmentResultSchema.safeParse(result).success).toBe(true);
    expect(run(body(FULL)).result).toEqual(result);
  });
});

describe('tankDefaultRoofStructure: default counts from the rules.tank roof rows (ADR-0073)', () => {
  const datasets = createDatasetResolver(INDEX);

  it('D 9988 ≤ 12 000: one centre column, no girders, rafters ceil(π × 9988 / 3000) = ceil(10.459) = 11', () => {
    const d = tankDefaultRoofStructure(body(), datasets);
    expect(d.diagnostics).toEqual([]);
    expect(d.counts).toEqual({ rafters: 11, girders: 0, columns: 1 });
    expect(d.provenance).toHaveLength(4);
  });

  it('D 19 988 (Rr 10 000, ring 5000): girders sin(π/g) ≤ 5000/10 000 → g 6 (chord exactly 5000), columns 7, rafters ceil(20.931) = 21', () => {
    const d = tankDefaultRoofStructure(body({}, { diameter: 19988 }), datasets);
    expect(d.diagnostics).toEqual([]);
    expect(d.counts).toEqual({ rafters: 21, girders: 6, columns: 7 });
    close(d.girderLengthMm, 5000);
  });

  it('D 29 988 (Rr 15 000, ring 7500): sin(π/g) ≤ 1/3 → g ≥ 9.24 → 10, chord 15 000 sin 18° = 4635.25; span D/4 7497 > 6000 → warning', () => {
    const d = tankDefaultRoofStructure(body({}, { diameter: 29988 }), datasets);
    expect(d.counts).toEqual({ rafters: 32, girders: 10, columns: 11 });
    close(d.girderLengthMm, 15000 * Math.sin(Math.PI / 10));
    expect(codes(d.diagnostics)).toEqual(['tank.roof-structure-default-large']);
  });

  it('rules not loaded → tank.roof-structure-default-unavailable, no counts', () => {
    const d = tankDefaultRoofStructure(body(), createDatasetResolver(NO_RULES));
    expect(d.counts).toBeUndefined();
    expect(codes(d.diagnostics)).toEqual(['tank.roof-structure-default-unavailable']);
  });
});

describe('tankRoofPlan: roof-plan geometry for the sketch', () => {
  it('8 rafters every 45° from the edge 5000 to the centre, 6 girders on r 2500, centre + 6 ring columns', () => {
    const p = tankRoofPlan(body(FULL))!;
    expect(p.edgeRadiusMm).toBe(5000);
    expect(p.rafterAnglesDeg).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(p.ring?.radiusMm).toBe(2500);
    expect(p.ring?.girderCount).toBe(6);
    expect(p.columns).toHaveLength(7);
    expect(p.columns[0]).toEqual({ xMm: 0, yMm: 0, role: 'centre' });
    close(p.columns[1]!.xMm, 2500);
    close(p.columns[2]!.xMm, 1250); // 2500 cos 60°
    close(p.columns[2]!.yMm, 1250 * Math.sqrt(3));
  });

  it('only for a supported cone; a single centre column has no ring', () => {
    expect(tankRoofPlan(body({ ...FULL, type: 'cone-self' }))).toBeUndefined();
    const p = tankRoofPlan(body({ rafters: FULL.rafters, columns: { sectionId: 'BB 200', count: 1 } }))!;
    expect(p.ring).toBeUndefined();
    expect(p.columns).toEqual([{ xMm: 0, yMm: 0, role: 'centre' }]);
  });

  it('tankSketch carries the roof plan', () => {
    expect(tankSketch(body(FULL)).roofPlan?.rafterAnglesDeg).toHaveLength(8);
    expect(tankSketch(body({ ...FULL, type: 'dome', domeRadius: 6000 })).roofPlan).toBeUndefined();
  });
});
