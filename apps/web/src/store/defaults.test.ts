import { EquipmentSchema, MATERIAL_FORMS, ProjectDocSchema } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import materials from '../../../../datasets/materials.json';
import {
  DEFAULT_PLATE_SERIES_MM,
  DEFAULT_SUB_CATEGORIES,
  createEquipment,
  createProject,
  nextTag,
} from './defaults';

// Deterministic id source for tests: "…-000000000001", "…-000000000002", …
function ids() {
  let n = 0;
  return () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
}
const NOW = '2026-12-01T10:00:00.000Z';

describe('createProject', () => {
  it('is a valid ProjectDoc at the current schema version', () => {
    const doc = createProject({ newId: ids(), now: NOW, name: 'Refinery revamp' });
    expect(ProjectDocSchema.safeParse(doc).success).toBe(true);
    expect(doc.name).toBe('Refinery revamp');
    expect(doc.createdAt).toBe(NOW);
    expect(doc.updatedAt).toBe(NOW);
    expect(doc.equipment).toEqual([]);
    expect(doc.unitSystem).toBe('metric');
  });

  it('has the four sub-categories of the tree in UI-DESIGN §2, in order', () => {
    const doc = createProject({ newId: ids(), now: NOW, name: 'P' });
    expect(doc.subCategories.map((s) => s.name)).toEqual([...DEFAULT_SUB_CATEGORIES]);
    expect(doc.subCategories.map((s) => s.order)).toEqual([0, 1, 2, 3]);
  });

  it('uses the PRD defaults: projection ≤12″ → 200 mm, >12″ → 250 mm; cut-out on; water 1000 kg/m³', () => {
    const s = createProject({ newId: ids(), now: NOW, name: 'P' }).settings;
    expect(s.projectionTable).toEqual([
      { maxNps: 12, projectionMm: 200 },
      { maxNps: 60, projectionMm: 250 },
    ]);
    expect(s.cutoutDeduction).toBe(true);
    expect(s.testWaterDensity).toBe(1000);
    expect(s.weldMetalPct).toBe(0); // PRD §6: weld metal ignored by default
    expect(s.lapAllowancePct).toEqual({ bottom: 0.05, roof: 0.05 }); // PRD §10: 5 %
    expect(s.padRule).toEqual({ odFactor: 2, thicknessMode: 'shell' }); // KERNEL §3: default 2.0
    expect(s.plateSeriesMm).toEqual([...DEFAULT_PLATE_SERIES_MM]);
  });

  it('points every form default at a spec of that form in the vendored materials dataset', () => {
    const { formDefaults } = createProject({ newId: ids(), now: NOW, name: 'P' }).settings;
    const id = materials.columns.indexOf('id');
    const kind = materials.columns.indexOf('kind');
    const form = materials.columns.indexOf('form');
    const specs = new Map(
      (materials.rows as unknown[][]).filter((r) => r[kind] === 'spec').map((r) => [r[id], r[form]]),
    );
    for (const f of MATERIAL_FORMS) {
      expect(specs.get(formDefaults[f]), `form ${f} → ${formDefaults[f]}`).toBe(f);
    }
  });

  it('does not share mutable settings between projects', () => {
    const a = createProject({ newId: ids(), now: NOW, name: 'A' });
    const b = createProject({ newId: ids(), now: NOW, name: 'B' });
    expect(a.settings.ruleMatrix).not.toBe(b.settings.ruleMatrix);
    expect(a.settings.ruleMatrix).toEqual(b.settings.ruleMatrix);
  });
});

describe('createEquipment', () => {
  it('is a valid blank custom equipment in the given sub-category', () => {
    const e = createEquipment({
      newId: ids(),
      subCategoryId: '0190a1b2-0000-7000-8000-0000000000aa',
      tag: 'EQ-1',
    });
    expect(EquipmentSchema.safeParse(e).success).toBe(true);
    expect(e).toMatchObject({
      tag: 'EQ-1',
      qty: 1,
      type: 'custom',
      maturity: 'datasheet',
      workingRev: 'A',
      body: { kind: 'custom', lump: {} },
    });
  });
});

describe('nextTag', () => {
  it('numbers past the highest EQ-n tag in the project', () => {
    expect(nextTag([])).toBe('EQ-1');
    expect(nextTag(['EQ-1', 'V-101', 'EQ-7', 'EQ-3'])).toBe('EQ-8');
  });
});
