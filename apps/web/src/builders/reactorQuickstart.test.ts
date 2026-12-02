// Jacketed reactor quick-start (PRD §11, ADR-0086): the stack, jacket, agitator nozzle and loose weights the form
// makes, its validation, and one run through the kernel with the vendored datasets against a hand calculation.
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
  defaultReactorQuickStart,
  reactorJacket,
  reactorQuickStartEquipment,
  validateReactorQuickStart,
  type ReactorQuickStartInput,
} from './reactorQuickstart';

function ids() {
  let n = 0;
  return () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
}
const ctx = () => ({
  newId: ids(),
  subCategoryId: '0190a1b2-0000-7000-8000-0000000000a1',
  projectPlateSpecId: 'sa-516-70',
  partVersion: (id: string) => (id === 'builtin.support-lugs' ? '1.0.0' : undefined),
  insulation: undefined,
});

describe('reactor quick-start', () => {
  it('default: 2:1 heads, shell, lugs, conventional jacket round the bottom head, agitator nozzle, two loose rows', () => {
    const eq = reactorQuickStartEquipment(defaultReactorQuickStart('R-1'), ctx());
    expect(EquipmentSchema.safeParse(eq).success).toBe(true);
    expect(eq.type).toBe('reactor');
    expect(eq.service).toBe('Jacketed reactor');
    if (eq.body.kind !== 'vessel') throw new Error('not a vessel body');
    const [bottom, shell, top] = eq.body.elements;
    expect(bottom).toMatchObject({ type: 'head-ellip', diameter: 2000, thickness: 12, straightFlange: 50 });
    // TL–TL 3000 − 2 × sf 50 = 2900
    expect(shell).toMatchObject({ type: 'shell', diameter: 2000, thickness: 12, length: 2900 });
    expect(eq.supports.map((s) => s.part.partId)).toEqual(['builtin.support-lugs']);
    // Jacket top = 0.8 × 3000 = 2400, gap 50, t 8, round the bottom head
    expect(eq.body.jackets).toEqual([
      { id: expect.any(String), kind: 'conventional', bottomHead: true, top: 2400, gap: 50, thickness: 8 },
    ]);
    expect(eq.nozzles).toEqual([
      expect.objectContaining({
        mark: 'A1',
        nps: 8,
        cls: 150,
        flangeType: 'WN',
        schedule: '40',
        blind: false,
      }),
    ]);
    expect(eq.nozzles[0]!.elementId).toBe(top!.id);
    expect(eq.attachments.map((a) => a.loose)).toEqual([
      { description: 'Agitator (shaft and impellers)', kg: 0, bucket: 'operating' },
      { description: 'Agitator drive (motor and gearbox)', kg: 0, bucket: 'operating' },
    ]);
    expect(eq.insulation).toEqual([]);
  });

  it('dimple and limpet jackets carry the entered kg/m² and a channel depth only when given; none has no jacket', () => {
    const base = defaultReactorQuickStart('R');
    expect(reactorJacket({ ...base, jacket: 'dimple', jacketKgPerM2: 30, jacketGap: 0 }, 'j')).toEqual({
      id: 'j',
      kind: 'dimple',
      bottomHead: true,
      top: 2400,
      kgPerM2: 30,
    });
    expect(
      reactorJacket({ ...base, jacket: 'dimple', jacketKgPerM2: 0, jacketGap: 0 }, 'j'),
    ).not.toHaveProperty('kgPerM2');
    expect(reactorJacket({ ...base, jacket: 'limpet', jacketKgPerM2: 55, jacketGap: 25 }, 'j')).toMatchObject(
      {
        kind: 'limpet',
        kgPerM2: 55,
        gap: 25,
      },
    );
    const eq = reactorQuickStartEquipment({ ...base, jacket: 'none' }, ctx());
    expect(eq.body.kind === 'vessel' && eq.body.jackets).toBeUndefined();
  });

  it('validates the jacket against the stack and the kind', () => {
    const base = defaultReactorQuickStart('R');
    expect(validateReactorQuickStart(base)).toEqual({});
    const bad = (patch: Partial<ReactorQuickStartInput>) =>
      Object.keys(validateReactorQuickStart({ ...base, ...patch }));
    expect(bad({ jacketHeight: 3100 })).toEqual(['jacketHeight']);
    expect(bad({ jacketHeight: 0 })).toEqual(['jacketHeight']);
    expect(bad({ jacketGap: 0 })).toEqual(['jacketGap']);
    expect(bad({ jacketThickness: 0 })).toEqual(['jacketThickness']);
    expect(bad({ jacket: 'limpet' })).toEqual(['jacketKgPerM2']);
    // dimple without a kg/m²: the kernel weighs the preset.dimple sheet (ADR-0097)
    expect(bad({ jacket: 'dimple' })).toEqual([]);
    expect(bad({ jacket: 'dimple', jacketKgPerM2: -1 })).toEqual(['jacketKgPerM2']);
    expect(bad({ jacket: 'dimple', jacketKgPerM2: 30, jacketGap: 0 })).toEqual([]);
    expect(bad({ headType: 'head-flat' })).toEqual(['headType']);
    expect(bad({ headType: 'head-flat', jacket: 'none', jacketHeight: 0 })).toEqual([]);
    expect(bad({ agitatorKg: -1, tag: ' ' })).toEqual(['tag', 'agitatorKg']);
  });

  it('evaluates the default reactor with no warnings; the jacket matches a hand calculation', async () => {
    const { env } = await loadEnvironment();
    const newId = ids();
    const doc: ProjectDoc = createProject({ newId, now: '2026-12-02T02:00:00.000Z', name: 'P' });
    const parts = new Map((env.parts?.builtin ?? []).map((p) => [p.id, p.version]));
    const eq = reactorQuickStartEquipment(
      { ...defaultReactorQuickStart('R-1'), agitatorKg: 800, driveKg: 450 },
      {
        newId,
        subCategoryId: doc.subCategories[0]!.id,
        projectPlateSpecId: 'sa-516-70',
        partVersion: (id) => parts.get(id),
        insulation: undefined,
      },
    );
    const project = { ...doc, equipment: [eq] };
    const { result } = evaluateEquipment(createEvaluationContext(project, env), eq);
    expect(result.diagnostics.filter((x) => x.severity !== 'info')).toEqual([]);
    if (eq.body.kind !== 'vessel') throw new Error('not a vessel body');
    const j = eq.body.jackets![0]!;
    // Dj = 2024 + 2 × 50 = 2124; jacket head tangent −(512 + 50) + 531 = −31 → shell L 2431:
    //   shell π × 2.132 × 2.431 × 0.008 × 7850 = 1022.5432 kg; 2:1 head D 2.124 × 8 (exact offset surface) 309.9820 kg;
    //   top ring π/4 × (2.124² − 2.024²) × 0.008 × 7850 = 20.4592 kg → 1352.9844 kg
    expect(result.lines.find((l) => l.id === `${j.id}:jacket`)?.finishedKg).toBeCloseTo(1352.9844, 3);
    // No fluid entered; the jacket is full of test water in the shop and site tests.
    expect(result.lines.some((l) => l.id === `${j.id}:jacket:fluid`)).toBe(false);
    expect(result.lines.filter((l) => l.id.startsWith(`${j.id}:jacket:test-water`))).toHaveLength(2);
    // Agitator and drive: loose, operating only
    const loose = result.lines.filter((l) => l.category === 'loose');
    expect(loose.map((l) => l.finishedKg)).toEqual([800, 450]);
    expect(loose.every((l) => l.buckets.operating && !l.buckets.empty)).toBe(true);
    // The agitator nozzle sits on the top head
    expect(result.lines.some((l) => l.id === `${eq.nozzles[0]!.id}:nozzle` && l.finishedKg > 0)).toBe(true);
  });
});
