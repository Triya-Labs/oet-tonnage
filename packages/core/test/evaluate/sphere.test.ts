// Storage sphere, M7 item 1 (docs/KERNEL.md §2.2, §4.1, ADR-0082, ADR-0083): the sphere shell's liquid compartment
// (full, to a level, displacement), columns and X-bracing from the section datasets, the template defaults and the
// diagnostics. Expected values are derived by hand in the comments. Carbon steel ρ 7850 kg/m³ (materials fixture);
// section rows are the synthetic fixtures `AA 100` = 10 kg/m and `BB 200` = 20 kg/m.
import { describe, expect, it } from 'vitest';
import {
  EquipmentSchema,
  bodyCompartment,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  sphereDefaultSupports,
  sphereLineId,
  sphereSupportGeometry,
  type Builder,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type SphereSupports,
  type VesselBody,
} from '../../src/index';
import { SECTION_AA, SECTION_BB } from '../datasets/fixtures';
import { equipment, project, settings, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const MATERIALS = { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' };
const ENV: EvaluationEnvironment = {
  materials: MATERIALS,
  datasets: buildDatasetIndex([SECTION_AA, SECTION_BB]).index,
};

const EQ = uid('e0');
const SPH = uid('a1');
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

/** Sphere ID 2000 × t 10 (OD 2020): inside levels 10 … 2010 in the body-layout datum (outside bottom = 0). */
const SMALL: Element = { id: SPH, type: 'sphere-shell', diameterBasis: 'ID', diameter: 2000, thickness: 10 };

/** Sphere OD 10 000 × t 20 (R_o = 5000), 6 columns AA 100, equator 8000, bracing BB 200. */
const BIG: Element = { id: SPH, type: 'sphere-shell', diameterBasis: 'OD', diameter: 10000, thickness: 20 };
const SUPPORTS: SphereSupports = {
  equatorHeight: 8000,
  columns: { sectionId: 'AA 100', count: 6 },
  bracing: { sectionId: 'BB 200' },
};

function vessel(elements: Element[], patch: Partial<VesselBody> = {}): VesselBody {
  return { kind: 'vessel', orientation: 'vertical', elements, ...patch };
}

function sphere(patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: EQ,
    type: 'sphere',
    tag: 'TK-501',
    body: vessel([SMALL]),
    hydrotest: { shopFill: 'none', siteFill: 'full' },
    liquids: [{ levelMm: 1010, density: 1000 }],
    ...patch,
  });
}

function run(eq: Equipment, env: Partial<EvaluationEnvironment> = {}) {
  const ctx = createEvaluationContext(project([eq]), { ...ENV, ...env });
  return evaluateEquipment(ctx, eq).result;
}
const line = (r: ReturnType<typeof run>, id: string) => r.lines.find((l) => l.id === id);

describe('sphere shell liquid compartment (KERNEL §2.2, ADR-0082)', () => {
  it('vertical: levels t … t + ID = 10 … 2010, full π·D³/6 = 4π/3 m³', () => {
    const c = bodyCompartment(sphere(), settings())!;
    expect(c.levelRangeMm).toEqual({ min: 10, max: 2010 });
    close(c.fullVolumeM3, (4 * PI) / 3);
    expect(c.label).toBe('whole vessel');
  });

  it('horizontal: levels 0 … ID from the bottom of the inside diameter, as any horizontal vessel', () => {
    const c = bodyCompartment(sphere({ body: vessel([SMALL], { orientation: 'horizontal' }) }), settings())!;
    expect(c.levelRangeMm).toEqual({ min: 0, max: 2000 });
  });

  it('a leading skirt hangs below the datum: the sphere still starts at 0, levels 10 … 2010', () => {
    const skirt: Element = {
      id: uid('a2'),
      type: 'skirt',
      diameterBasis: 'OD',
      diameter: 1000,
      thickness: 8,
      length: 500,
    };
    const c = bodyCompartment(sphere({ body: vessel([skirt, SMALL]) }), settings())!;
    expect(c.levelRangeMm).toEqual({ min: 10, max: 2010 });
  });

  it('per-element query on the sphere: the same space, levels from its own outside bottom', () => {
    const c = bodyCompartment(sphere(), settings(), { elementId: SPH })!;
    expect(c.levelRangeMm).toEqual({ min: 10, max: 2010 });
    close(c.fullVolumeM3, (4 * PI) / 3);
  });

  it('operating liquid to the equator (1010 = 10 + r): half the sphere 2π/3 m³ × 1000 = 2094.395 kg', () => {
    const r = run(sphere());
    close(line(r, `${EQ}:liquid:0`)!.finishedKg, ((2 * PI) / 3) * 1000);
    expect(codes(r.diagnostics)).not.toContain('evaluate.volume-missing');
    expect(codes(r.diagnostics)).not.toContain('element.volume-unsupported');
  });

  it('level 510 (500 above the inside bottom): cap π × 500² × 2500/3 = 0.2083333π m³ × 850 kg/m³', () => {
    const r = run(sphere({ liquids: [{ levelMm: 510, density: 850 }] }));
    close(line(r, `${EQ}:liquid:0`)!.finishedKg, ((250000 * 2500) / 3) * PI * 1e-9 * 850);
  });

  it('level 75 % of the range (10 + 0.75 × 2000 = 1510): 1.125π m³ × 1000', () => {
    const r = run(sphere({ liquids: [{ levelPct: 0.75, density: 1000 }] }));
    close(line(r, `${EQ}:liquid:0`)!.finishedKg, 1.125 * PI * 1000);
  });

  it('site hydrotest full: 4π/3 m³ × 1000 = 4188.790 kg; no shop water (shopFill none)', () => {
    const r = run(sphere());
    close(line(r, `${EQ}:test-water:site`)!.finishedKg, ((4 * PI) / 3) * 1000);
    expect(line(r, `${EQ}:test-water:shop`)).toBeUndefined();
  });

  it('a sphere with another element inside the envelope keeps no volume model (info + volume-missing)', () => {
    const shell: Element = {
      id: uid('a3'),
      type: 'shell',
      diameterBasis: 'ID',
      diameter: 2000,
      thickness: 10,
      length: 1000,
    };
    const eq = sphere({ body: vessel([SMALL, shell]) });
    expect(bodyCompartment(eq, settings())).toBeUndefined();
    const r = run(eq);
    expect(codes(r.diagnostics)).toContain('element.volume-unsupported');
    expect(codes(r.diagnostics)).toContain('evaluate.volume-missing');
  });

  /**
   * One internal in the sphere, from a stand-in internals builder: a solid carbon-steel volume 0.1 m³ spanning
   * levels 10 … 1010, installed during test. At 510 half of it is under: 0.05 m³; at the full test all of it.
   */
  const ITEM = uid('c1');
  const internals: Builder = () => ({
    diagnostics: [],
    items: [
      {
        line: {
          id: `${ITEM}:internal`,
          source: 'internals',
          sourceId: ITEM,
          label: 'Internal',
          category: 'welded-internal',
          primitives: [{ id: `${ITEM}:v`, kind: 'volume', params: { volumeM3: 0.1 }, qty: 1, form: 'plate' }],
          flags: { installedDuringTest: true },
        },
        levelRangeMm: { from: 10, to: 1010 },
      },
    ],
  });

  it('displacement at 510: (0.2083333π − 0.05) m³ × 850; full test: (4π/3 − 0.1) × 1000', () => {
    const r = run(sphere({ liquids: [{ levelMm: 510, density: 850 }] }), { builders: { internals } });
    const cap = ((250000 * 2500) / 3) * PI * 1e-9;
    close(line(r, `${EQ}:liquid:0`)!.finishedKg, (cap - 0.05) * 850);
    close(line(r, `${EQ}:test-water:site`)!.finishedKg, ((4 * PI) / 3 - 0.1) * 1000);
  });
});

describe('sphereSupportGeometry (KERNEL §4.1, ADR-0083)', () => {
  /**
   * OD 10 000 → R_o 5000; 6 columns → chord c = 2 × 5000 × sin 30° = 5000; H_e 8000 → clearance 3000;
   * bracing h = 8000 − 2500 = 5500, diagonal √(5000² + 5500²) = √55 250 000 = 7433.0344 mm; 6 bays.
   */
  const g = sphereSupportGeometry(10000, SUPPORTS);

  it('R_o 5000, clearance 3000, columns base → equator 8000, chord 5000', () => {
    expect(g.outsideRadiusMm).toBe(5000);
    expect(g.clearanceMm).toBe(3000);
    expect(g.columnLengthMm).toBe(8000);
    close(g.bayChordMm, 5000);
  });

  it('bracing h = H_e − c/2 = 5500, diagonal √(5000² + 5500²) = 7433.0344, 6 bays', () => {
    close(g.bracingHeightMm, 5500);
    close(g.diagonalLengthMm, Math.sqrt(55250000));
    close(g.diagonalLengthMm, 7433.0344, 1e-8);
    expect(g.bracedBays).toBe(6);
  });

  it('8 columns: c = 2 × 5000 × sin 22.5° = 3826.834 mm', () => {
    const g8 = sphereSupportGeometry(10000, { ...SUPPORTS, columns: { sectionId: 'AA 100', count: 8 } });
    close(g8.bayChordMm, 10000 * Math.sin(PI / 8));
    close(g8.bayChordMm, 3826.834, 1e-6);
  });

  it('entered column length, bracing height and diagonal length win', () => {
    const e = sphereSupportGeometry(10000, {
      equatorHeight: 8000,
      columns: { sectionId: 'AA 100', count: 6, length: 8500 },
      bracing: { sectionId: 'BB 200', height: 4000, bays: 3 },
    });
    expect(e.columnLengthMm).toBe(8500);
    expect(e.bracingHeightMm).toBe(4000);
    close(e.diagonalLengthMm, Math.hypot(5000, 4000)); // √(25 + 16) × 10⁶ = 6403.124
    expect(e.bracedBays).toBe(3);
    expect(
      sphereSupportGeometry(10000, { ...SUPPORTS, bracing: { sectionId: 'BB 200', length: 7000 } })
        .diagonalLengthMm,
    ).toBe(7000);
  });
});

describe('sphereDefaultSupports: template defaults (ADR-0083, Review issue)', () => {
  it('OD 12 048: π × 12 048 / 5000 = 7.570 → 2 × ⌈3.785⌉ = 8 columns; equator 6024 + 2500 = 8524', () => {
    const d = sphereDefaultSupports(12048)!;
    expect(d.columnCount).toBe(8);
    expect(d.equatorHeightMm).toBe(8524);
    expect(d.basis).toContain('8 columns');
  });

  it('OD 20 000: π × 20 000 / 5000 = 12.566 → 2 × ⌈6.283⌉ = 14; OD 4000: 2.513 → 4; OD 1000: 0.628 → 2 → min 4', () => {
    expect(sphereDefaultSupports(20000)!.columnCount).toBe(14);
    expect(sphereDefaultSupports(4000)!.columnCount).toBe(4);
    expect(sphereDefaultSupports(1000)!.columnCount).toBe(4);
  });

  it('no default without a positive OD', () => {
    expect(sphereDefaultSupports(0)).toBeUndefined();
  });
});

describe('sphere columns and bracing lines (KERNEL §4.1)', () => {
  const big = (s: SphereSupports | undefined, elements: Element[] = [BIG]) =>
    sphere({ body: vessel(elements, s ? { sphere: s } : {}), liquids: [] });

  /**
   * Columns: 6 × AA 100 (10 kg/m) × 8.000 m = 480 kg. Bracing: 6 bays × 2 = 12 diagonals × BB 200 (20 kg/m)
   * × 7.4330344 m = 1783.928 kg. Both category support.
   */
  it('columns 6 × 10 kg/m × 8 m = 480 kg; bracing 12 × 20 kg/m × 7.4330344 m = 1783.928 kg', () => {
    const r = run(big(SUPPORTS));
    const cols = line(r, sphereLineId(EQ, 'columns'))!;
    const brace = line(r, sphereLineId(EQ, 'bracing'))!;
    close(cols.finishedKg, 480);
    close(brace.finishedKg, 12 * 20 * (Math.sqrt(55250000) / 1000));
    close(brace.finishedKg, 1783.928, 1e-6);
    expect(cols.category).toBe('support');
    expect(brace.category).toBe('support');
    expect(cols.primitives[0]!.note).toContain('base to equator H_e = 8000');
    expect(brace.primitives[0]!.note).toContain('h = H_e − c/2');
    expect(r.diagnostics.filter((d) => d.code.startsWith('sphere.'))).toEqual([]);
  });

  it('columns and bracing are in fabrication and every bucket (the support row of the rule matrix)', () => {
    const r = run(big(SUPPORTS));
    const steel = r.lines
      .filter((l) => l.category === 'pressure' || l.category === 'support')
      .reduce((s, l) => s + l.finishedKg, 0);
    // shell 4π × 4990² mm² × 20 mm × 7850 kg/m³ + 480 + 1783.928 (the site test water is not in either bucket)
    close(r.weights.fabrication.modelled, steel);
    close(r.weights.empty.modelled, steel);
  });

  it('no sphere block → no support lines; supports with no sphere shell → sphere.shell-missing (error)', () => {
    expect(line(run(big(undefined)), sphereLineId(EQ, 'columns'))).toBeUndefined();
    const shell: Element = { ...BIG, type: 'shell', length: 1000 };
    const r = run(big(SUPPORTS, [shell]));
    expect(codes(r.diagnostics)).toContain('sphere.shell-missing');
    expect(line(r, sphereLineId(EQ, 'columns'))).toBeUndefined();
  });

  it('equator below the outside radius → sphere.equator-low (warning), weighed as entered', () => {
    const r = run(big({ ...SUPPORTS, equatorHeight: 4000, bracing: undefined }));
    expect(codes(r.diagnostics)).toContain('sphere.equator-low');
    close(line(r, sphereLineId(EQ, 'columns'))!.finishedKg, 6 * 10 * 4);
  });

  it('bracing with 2 columns → sphere.bracing-columns (warning), no bracing line', () => {
    const r = run(big({ ...SUPPORTS, columns: { sectionId: 'AA 100', count: 2 } }));
    expect(codes(r.diagnostics)).toContain('sphere.bracing-columns');
    expect(line(r, sphereLineId(EQ, 'bracing'))).toBeUndefined();
  });

  it('H_e 2000 < c/2 2500 → h = −500: sphere.bracing-height (error), no bracing line; an entered height fixes it', () => {
    const r = run(big({ ...SUPPORTS, equatorHeight: 2000 }));
    expect(codes(r.diagnostics)).toContain('sphere.bracing-height');
    expect(line(r, sphereLineId(EQ, 'bracing'))).toBeUndefined();
    const ok = run(big({ ...SUPPORTS, equatorHeight: 2000, bracing: { sectionId: 'BB 200', height: 1500 } }));
    expect(codes(ok.diagnostics)).not.toContain('sphere.bracing-height');
    // 12 × 20 × √(5000² + 1500²)/1000 = 240 × 5.2201533 = 1252.837 kg
    close(line(ok, sphereLineId(EQ, 'bracing'))!.finishedKg, 240 * (Math.hypot(5000, 1500) / 1000));
  });

  it('7 braced bays on 6 columns → sphere.bracing-bays (info), 14 diagonals weighed', () => {
    const r = run(big({ ...SUPPORTS, bracing: { sectionId: 'BB 200', bays: 7 } }));
    expect(codes(r.diagnostics)).toContain('sphere.bracing-bays');
    close(line(r, sphereLineId(EQ, 'bracing'))!.finishedKg, 14 * 20 * (Math.sqrt(55250000) / 1000));
  });

  it('an unknown section designation is the geometry dataset-missing error on the line', () => {
    const r = run(big({ ...SUPPORTS, columns: { sectionId: 'ZZ 1', count: 6 } }));
    expect(codes(r.diagnostics)).toContain('geometry.dataset-missing');
  });

  it('the sphere block parses as part of an equipment (optional, additive: no migration)', () => {
    expect(EquipmentSchema.safeParse(big(SUPPORTS)).success).toBe(true);
    expect(EquipmentSchema.safeParse(big(undefined)).success).toBe(true);
    expect(
      EquipmentSchema.safeParse(big({ ...SUPPORTS, columns: { sectionId: 'AA 100', count: -1 } })).success,
    ).toBe(false);
  });

  it('deterministic: two evaluations are deep-equal', () => {
    expect(run(big(SUPPORTS))).toEqual(run(big(SUPPORTS)));
  });
});
