// Quick-start (PRD §8.1, ADR-0032): one datasheet form → a complete vessel equipment. The generated inputs are
// checked field by field; one test runs the result through the kernel with the vendored datasets and checks
// the shell line against a hand calculation.
import {
  EquipmentSchema,
  createEvaluationContext,
  evaluateEquipment,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadEnvironment } from '../datasets/environment';
import { createProject } from '../store/defaults';
import {
  QUICKSTART_SKIRT_LENGTH_MM,
  defaultQuickStart,
  quickStartDefaultsFromEnv,
  quickStartEquipment,
  straightFlangeFor,
  validateQuickStart,
  type QuickStartInput,
} from './quickstart';

function ids() {
  let n = 0;
  return () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
}
const VERSIONS: Record<string, string> = {
  'builtin.saddle-set': '1.0.0',
  'builtin.base-ring': '1.0.0',
  'builtin.anchor-chairs': '1.0.0',
  'builtin.leg-set': '1.0.0',
  'builtin.support-lugs': '1.0.0',
  'builtin.ring-girder': '1.0.0',
};
const ctx = (over: Partial<Parameters<typeof quickStartEquipment>[1]> = {}) => ({
  newId: ids(),
  subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
  projectPlateSpecId: 'sa-516-70',
  partVersion: (id: string) => VERSIONS[id],
  insulation: { density: 99.7, claddingKgPerM2: 2.195 },
  ...over,
});

const column: QuickStartInput = {
  ...defaultQuickStart('vertical'),
  tag: 'C-101',
  insideDiameter: 1800,
  shellThickness: 10,
  tlToTl: 24000,
  headType: 'head-ellip',
  headThickness: 10,
  plateSpecId: 'sa-516-70',
  support: 'skirt',
  insulationThickness: 0,
};

describe('quick-start equipment', () => {
  it('builds skirt, bottom head, shell (TL–TL − 2·sf) and top head for a vertical vessel', () => {
    const eq = quickStartEquipment(column, ctx());
    expect(EquipmentSchema.safeParse(eq).success).toBe(true);
    expect(eq).toMatchObject({ tag: 'C-101', type: 'vessel-vertical', maturity: 'datasheet', qty: 1 });
    expect(eq.body.kind).toBe('vessel');
    if (eq.body.kind !== 'vessel') return;
    expect(eq.body.orientation).toBe('vertical');
    // 2:1 heads get a 50 mm straight flange: shell = 24000 − 2 × 50 = 23900.
    // Skirt OD = shell OD = 1800 + 2 × 10 = 1820, t = shell t, default length.
    expect(eq.body.elements.map(({ id: _id, ...e }) => e)).toEqual([
      {
        type: 'skirt',
        diameterBasis: 'OD',
        diameter: 1820,
        thickness: 10,
        length: QUICKSTART_SKIRT_LENGTH_MM,
      },
      { type: 'head-ellip', diameterBasis: 'ID', diameter: 1800, thickness: 10, straightFlange: 50 },
      { type: 'shell', diameterBasis: 'ID', diameter: 1800, thickness: 10, length: 23900 },
      { type: 'head-ellip', diameterBasis: 'ID', diameter: 1800, thickness: 10, straightFlange: 50 },
    ]);
    // A skirt brings its base ring and anchor chairs (PRD §8.5), sized from the shell by binding.
    expect(eq.supports.map((s) => s.part)).toEqual([
      { partId: 'builtin.base-ring', partVersion: '1.0.0', qty: 1 },
      { partId: 'builtin.anchor-chairs', partVersion: '1.0.0', qty: 1 },
    ]);
    expect(eq.insulation).toEqual([]);
    expect(eq.formDefaultsOverride).toBeUndefined();
  });

  it('builds a horizontal drum on a saddle set, with no skirt', () => {
    const eq = quickStartEquipment({ ...column, orientation: 'horizontal', support: 'saddles' }, ctx());
    expect(eq.type).toBe('vessel-horizontal');
    if (eq.body.kind !== 'vessel') return;
    expect(eq.body.elements.map((e) => e.type)).toEqual(['head-ellip', 'shell', 'head-ellip']);
    expect(eq.supports.map((s) => s.part.partId)).toEqual(['builtin.saddle-set']);
  });

  it('legs, lugs, ring girder and none', () => {
    expect(quickStartEquipment({ ...column, support: 'legs' }, ctx()).supports[0]!.part.partId).toBe(
      'builtin.leg-set',
    );
    expect(quickStartEquipment({ ...column, support: 'lugs' }, ctx()).supports[0]!.part.partId).toBe(
      'builtin.support-lugs',
    );
    expect(quickStartEquipment({ ...column, support: 'ring-girder' }, ctx()).supports[0]!.part.partId).toBe(
      'builtin.ring-girder',
    );
    const none = quickStartEquipment({ ...column, support: 'none' }, ctx());
    expect(none.supports).toEqual([]);
    if (none.body.kind === 'vessel') expect(none.body.elements).toHaveLength(3);
  });

  it('leaves out a support part the environment does not have', () => {
    const eq = quickStartEquipment(column, ctx({ partVersion: () => undefined }));
    expect(eq.supports).toEqual([]);
    // The skirt shell is a body element and stays.
    if (eq.body.kind === 'vessel') expect(eq.body.elements[0]!.type).toBe('skirt');
  });

  it('hemispherical and flat heads have no straight flange, so the shell is TL–TL', () => {
    expect(straightFlangeFor('head-hemi')).toBe(0);
    expect(straightFlangeFor('head-flat')).toBe(0);
    expect(straightFlangeFor('head-tori')).toBe(50);
    const eq = quickStartEquipment({ ...column, headType: 'head-hemi', support: 'none' }, ctx());
    if (eq.body.kind !== 'vessel') return;
    expect(eq.body.elements[0]).not.toHaveProperty('straightFlange');
    expect(eq.body.elements[1]!.length).toBe(24000);
  });

  it('a plate material other than the project default becomes the equipment plate form-default', () => {
    const eq = quickStartEquipment({ ...column, plateSpecId: 'sa-240-316-316l' }, ctx());
    expect(eq.formDefaultsOverride).toEqual({ plate: 'sa-240-316-316l' });
    if (eq.body.kind === 'vessel')
      expect(eq.body.elements.every((e) => e.materialSpecId === undefined)).toBe(true);
  });

  it('insulation thickness > 0 adds one hot layer over every element', () => {
    const eq = quickStartEquipment({ ...column, insulationThickness: 75 }, ctx());
    expect(eq.insulation).toHaveLength(1);
    expect(eq.insulation[0]).toMatchObject({
      elementIds: [],
      kind: 'hot',
      thickness: 75,
      density: 99.7,
      claddingKgPerM2: 2.195,
      extraPct: 0.1,
    });
  });
});

describe('quick-start validation', () => {
  it('accepts the defaults', () => {
    expect(validateQuickStart(defaultQuickStart('vertical', 'V-1'))).toEqual({});
    expect(validateQuickStart(defaultQuickStart('horizontal', 'V-2'))).toEqual({});
  });

  it('says what to change', () => {
    const errors = validateQuickStart({
      ...column,
      tag: ' ',
      insideDiameter: 0,
      shellThickness: -1,
      tlToTl: 80,
      headThickness: 0,
      insulationThickness: -5,
    });
    expect(Object.keys(errors).sort()).toEqual([
      'headThickness',
      'insideDiameter',
      'insulationThickness',
      'shellThickness',
      'tag',
      'tlToTl',
    ]);
    // 2 × 50 mm straight flange = 100 ≥ 80.
    expect(errors.tlToTl).toContain('100');
    // Imperial: 100 mm ÷ 25.4 = 3.937 in → 3 7/8 in at the 1/8 in step (ADR-0096).
    expect(validateQuickStart({ ...column, tlToTl: 80 }, 'imperial').tlToTl).toContain('3 7/8 in');
  });

  it('refuses saddles on a vertical vessel and a skirt on a horizontal one', () => {
    expect(validateQuickStart({ ...column, support: 'saddles' }).support).toBeDefined();
    expect(
      validateQuickStart({ ...column, orientation: 'horizontal', support: 'skirt' }).support,
    ).toBeDefined();
  });
});

describe('quick-start through the kernel', () => {
  it('reads insulation defaults from the vendored presets', async () => {
    const { env } = await loadEnvironment();
    const d = quickStartDefaultsFromEnv(env);
    // preset.insulation MINERAL WOOL WIRED MAT kgPerM3, preset.cladding ALUMINIUM 0.032 IN kgPerM2.
    expect(d.insulation).toEqual({ density: 99.7, claddingKgPerM2: 2.195 });
    expect(d.partVersion('builtin.saddle-set')).toBe('1.0.0');
    expect(d.plateSpecs.some((s) => s.id === 'sa-516-70')).toBe(true);
    expect(d.plateSpecs.every((s) => s.form === 'plate')).toBe(true);
  });

  it('evaluates a quick-start column with no errors; the shell line matches a hand calculation', async () => {
    const { env } = await loadEnvironment();
    const d = quickStartDefaultsFromEnv(env);
    const newId = ids();
    const doc: ProjectDoc = createProject({ newId, now: '2026-12-01T10:00:00.000Z', name: 'P' });
    const eq = quickStartEquipment(
      { ...column, insulationThickness: 50 },
      { ...d, newId, subCategoryId: doc.subCategories[0]!.id, projectPlateSpecId: 'sa-516-70' },
    );
    const project = { ...doc, equipment: [eq] };
    const { result } = evaluateEquipment(createEvaluationContext(project, env), eq);
    expect(result.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
    for (const w of ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro'] as const) {
      expect(result.weights[w].total).toBeGreaterThan(0);
    }
    // Shell: π × (ID + t) × t × L × ρ = π × 1810 × 10 × 23900 mm³ × 7850 kg/m³
    //      = 1.359023e9 mm³ = 1.359023 m³ × 7850 = 10 668.3 kg (SA-516-70, carbon steel 7850).
    if (eq.body.kind !== 'vessel') return;
    const shellLine = result.lines.find(
      (l) => l.id === `${eq.body.kind === 'vessel' && eq.body.elements[2]!.id}:element`,
    );
    expect(shellLine?.finishedKg).toBeCloseTo(10668.3, 0);
  });
});
