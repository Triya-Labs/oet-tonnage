// Silo / hopper quick-start (PRD §11, ADR-0084): the stack, supports and stored material the form makes, its
// validation, and one run through the kernel with the vendored datasets against a hand calculation.
import {
  EquipmentSchema,
  bodyLayout,
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadEnvironment } from '../datasets/environment';
import { createProject } from '../store/defaults';
import {
  SILO_LEG_OVERLAP_MM,
  SILO_ROOF_OPENING_MM,
  coneHeightMm,
  defaultSiloQuickStart,
  siloLegCount,
  siloQuickStartEquipment,
  validateSiloQuickStart,
  type SiloQuickStartInput,
} from './siloQuickstart';

function ids() {
  let n = 0;
  return () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
}
const VERSIONS: Record<string, string> = {
  'builtin.leg-set': '1.0.0',
  'builtin.base-ring': '1.0.0',
  'builtin.anchor-chairs': '1.0.0',
};
const ctx = () => ({
  newId: ids(),
  subCategoryId: '0190a1b2-0000-7000-8000-0000000000a1',
  projectPlateSpecId: 'sa-516-70',
  partVersion: (id: string) => VERSIONS[id],
});
const elementsOf = (input: SiloQuickStartInput): Element[] => {
  const eq = siloQuickStartEquipment(input, ctx());
  if (eq.body.kind !== 'vessel') throw new Error('not a vessel body');
  return eq.body.elements;
};

/** 60° hopper, 4000 → 400: h = 1800 × tan 60° = 1800√3 = 3117.6914536 mm. */
const H = 1800 * Math.sqrt(3);

describe('silo quick-start', () => {
  it('cone height from the wall angle: |d1 − d2|/2 · tan α', () => {
    expect(coneHeightMm(4000, 400, 60)).toBeCloseTo(H, 9);
    // 45°: (3000 − 1000)/2 × 1 = 1000
    expect(coneHeightMm(1000, 3000, 45)).toBeCloseTo(1000, 9);
  });

  it('legs by diameter: 4 up to 4000, 6 up to 6000, else 8', () => {
    expect([3000, 4000, 4001, 6000, 6001].map(siloLegCount)).toEqual([4, 4, 6, 6, 8]);
  });

  it('default: 60° hopper from the outlet, shell, flat roof, legs, full of stored material', () => {
    const eq = siloQuickStartEquipment(defaultSiloQuickStart('S-1'), ctx());
    expect(EquipmentSchema.safeParse(eq).success).toBe(true);
    expect(eq.type).toBe('silo');
    expect(eq.tag).toBe('S-1');
    if (eq.body.kind !== 'vessel') throw new Error('not a vessel body');
    const [cone, shell, roof] = eq.body.elements;
    expect(eq.body.orientation).toBe('vertical');
    expect(eq.body.elements).toHaveLength(3);
    expect(cone).toMatchObject({
      type: 'cone',
      diameterBasis: 'ID',
      diameter: 400,
      diameter2: 4000,
      thickness: 10,
    });
    expect(cone!.length).toBeCloseTo(H, 9);
    expect(shell).toMatchObject({ type: 'shell', diameter: 4000, thickness: 8, length: 8000 });
    expect(roof).toMatchObject({ type: 'head-flat', diameter: 4000, thickness: 6 });
    // Legs: 4 (ID 4000), L = clearance 1500 + hopper 3117.69 + overlap 600 = 5217.69 mm.
    expect(eq.supports).toHaveLength(1);
    expect(eq.supports[0]!.part.partId).toBe('builtin.leg-set');
    expect(eq.supports[0]!.part.inputValues?.n_legs).toBe(4);
    expect(eq.supports[0]!.part.inputValues?.L_leg).toBeCloseTo(1500 + H + SILO_LEG_OVERLAP_MM, 9);
    // Fill 100 % of hopper + cylinder = 3117.69 + 8000 = 11 117.69 mm from the outlet, 800 kg/m³, no name.
    expect(eq.liquids).toHaveLength(1);
    expect(eq.liquids[0]!.levelMm).toBeCloseTo(H + 8000, 9);
    expect(eq.liquids[0]!.density).toBe(800);
    expect(eq.liquids[0]!.label).toBeUndefined();
    expect(eq.hydrotest).toEqual({ shopFill: 'none', siteFill: 'full' });
    expect(eq.formDefaultsOverride).toBeUndefined();
  });

  it('skirt: a skirt from grade to the hopper junction, base ring and anchor chairs; laid out round the hopper', () => {
    const input = { ...defaultSiloQuickStart('S-2'), support: 'skirt' as const };
    const eq = siloQuickStartEquipment(input, ctx());
    if (eq.body.kind !== 'vessel') throw new Error('not a vessel body');
    const skirt = eq.body.elements[0]!;
    // OD = 4000 + 2 × 8 = 4016, t 8, L = clearance 1500 + hopper 3117.69
    expect(skirt).toMatchObject({ type: 'skirt', diameterBasis: 'OD', diameter: 4016, thickness: 8 });
    expect(skirt.length).toBeCloseTo(1500 + H, 9);
    expect(eq.supports.map((s) => s.part.partId)).toEqual(['builtin.base-ring', 'builtin.anchor-chairs']);
    // The skirt ends at the cone top (ADR-0084): −1500 … 3117.69; grade is 1500 below the outlet.
    const layout = bodyLayout(eq.body);
    expect(layout.elements[0]!.start).toBeCloseTo(-1500, 6);
    expect(layout.elements[0]!.end).toBeCloseTo(H, 6);
  });

  it('flat bottom, cone roof, named material, part fill, other plate', () => {
    const input: SiloQuickStartInput = {
      ...defaultSiloQuickStart('B-1'),
      bottom: 'flat',
      roof: 'cone',
      support: 'none',
      materialName: ' Fly ash ',
      fillPct: 75,
      plateSpecId: 'sa-240-304',
    };
    const eq = siloQuickStartEquipment(input, ctx());
    if (eq.body.kind !== 'vessel') throw new Error('not a vessel body');
    const [bottom, shell, roof] = eq.body.elements;
    expect(bottom).toMatchObject({ type: 'head-flat', diameter: 4000, thickness: 10 });
    expect(shell).toMatchObject({ type: 'shell', length: 8000 });
    // Cone roof 15° to the 600 crown opening: rise = (4000 − 600)/2 × tan 15° = 1700 × 0.26794919 = 455.513627 mm
    expect(roof).toMatchObject({
      type: 'cone',
      diameter: 4000,
      diameter2: SILO_ROOF_OPENING_MM,
      thickness: 6,
    });
    expect(roof!.length).toBeCloseTo(455.513627, 5);
    expect(eq.supports).toEqual([]);
    // Fill 75 % of 8000 (no hopper) = 6000 mm
    expect(eq.liquids).toEqual([{ levelMm: 6000, density: 800, label: 'Fly ash' }]);
    expect(eq.formDefaultsOverride).toEqual({ plate: 'sa-240-304' });
  });

  it('leaves out a support part the environment does not have', () => {
    const eq = siloQuickStartEquipment(defaultSiloQuickStart('S'), {
      ...ctx(),
      partVersion: () => undefined,
    });
    expect(eq.supports).toEqual([]);
    expect(elementsOf(defaultSiloQuickStart('S'))).toHaveLength(3);
  });

  it('validates', () => {
    const ok = defaultSiloQuickStart('S-1');
    expect(validateSiloQuickStart(ok)).toEqual({});
    expect(validateSiloQuickStart({ ...ok, tag: ' ' }).tag).toBe('Tag cannot be empty.');
    expect(validateSiloQuickStart({ ...ok, bulkDensity: 0 }).bulkDensity).toBe('Must be more than 0.');
    expect(validateSiloQuickStart({ ...ok, hopperAngleDeg: 90 }).hopperAngleDeg).toBe(
      'Must be more than 0° and less than 90°.',
    );
    expect(validateSiloQuickStart({ ...ok, outletDiameter: 4000 }).outletDiameter).toBe(
      'Must be less than the inside diameter (4000 mm).',
    );
    expect(validateSiloQuickStart({ ...ok, fillPct: 101 }).fillPct).toBe('Must be between 0 and 100 %.');
    expect(validateSiloQuickStart({ ...ok, clearance: -1 }).clearance).toBe('Cannot be negative.');
    expect(validateSiloQuickStart({ ...ok, roof: 'cone', insideDiameter: 500 }).roof).toBe(
      'A cone roof needs an inside diameter above its 600 mm crown opening.',
    );
    // A flat bottom ignores the hopper fields.
    expect(validateSiloQuickStart({ ...ok, bottom: 'flat', hopperAngleDeg: 0, outletDiameter: 0 })).toEqual(
      {},
    );
  });
});

describe('silo quick-start through the kernel', () => {
  it('evaluates the default silo with no warnings; stored material and shell match a hand calculation', async () => {
    const { env } = await loadEnvironment();
    const newId = ids();
    const doc: ProjectDoc = createProject({ newId, now: '2026-12-02T02:00:00.000Z', name: 'P' });
    const parts = new Map((env.parts?.builtin ?? []).map((p) => [p.id, p.version]));
    const eq = siloQuickStartEquipment(
      { ...defaultSiloQuickStart('S-1'), materialName: 'Cement' },
      {
        newId,
        subCategoryId: doc.subCategories[0]!.id,
        projectPlateSpecId: 'sa-516-70',
        partVersion: (id) => parts.get(id),
      },
    );
    expect(eq.supports).toHaveLength(1);
    const project = { ...doc, equipment: [eq] };
    const { result } = evaluateEquipment(createEvaluationContext(project, env), eq);
    expect(result.diagnostics.filter((x) => x.severity !== 'info')).toEqual([]);
    if (eq.body.kind !== 'vessel') throw new Error('not a vessel body');
    // Shell π × 4.008 × 8.000 × 0.008 × 7850 = 6325.971 kg
    const shell = result.lines.find(
      (l) => l.id === `${eq.body.kind === 'vessel' && eq.body.elements[1]!.id}:element`,
    );
    expect(shell?.finishedKg).toBeCloseTo(6325.971, 2);
    // Stored material, full: hopper 4.6141834π + cylinder π × 2² × 8 = 36.6141834π = 115.0267 m³ × 800 = 92 021.4 kg
    const stored = result.lines.find((l) => l.id === `${eq.id}:liquid:0`)!;
    expect(stored.label).toMatch(/^Stored material \(Cement\), whole vessel, 800 kg\/m³, level 11117\.69/);
    expect(stored.finishedKg).toBeCloseTo(36.614183351363 * Math.PI * 800, 3);
    expect(result.lines.some((l) => l.category === 'support' && l.finishedKg > 0)).toBe(true);
  });
});
