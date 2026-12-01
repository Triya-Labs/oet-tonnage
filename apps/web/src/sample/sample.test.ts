import { ProjectDocSchema, evaluateProject } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import columnExpected from '../../../../reference-cases/column-trays-ss/expected.json';
import drumExpected from '../../../../reference-cases/drum-horizontal-cs/expected.json';
import { loadEnvironment } from '../datasets/environment';
import { SAMPLE_PROJECT_NAME, createSampleProject } from './sample';

let n = 0;
const newId = () => `0190a1b2-1111-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
const NOW = '2026-12-01T10:00:00.000Z';

describe('createSampleProject', () => {
  it('is a valid project of one drum and one column in their own tree groups', () => {
    const doc = createSampleProject({ newId, now: NOW });
    expect(ProjectDocSchema.safeParse(doc).success).toBe(true);
    expect(doc.name).toBe(SAMPLE_PROJECT_NAME);
    expect(doc.createdAt).toBe(NOW);
    expect(doc.snapshots).toEqual([]);
    expect(doc.equipment.map((e) => e.tag)).toEqual(['V-101', 'C-101']);
    const group = (tag: string) =>
      doc.subCategories.find((g) => g.id === doc.equipment.find((e) => e.tag === tag)!.subCategoryId)!.name;
    expect(group('V-101')).toBe('Vessels');
    expect(group('C-101')).toBe('Columns');
  });

  it('mints fresh ids on every call, so a copy never collides with an earlier one', () => {
    const a = createSampleProject({ newId, now: NOW });
    const b = createSampleProject({ newId, now: NOW });
    expect(b.id).not.toBe(a.id);
    const idsOf = (d: object) =>
      JSON.stringify(d).match(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g)!;
    const shared = idsOf(a).filter((id) => idsOf(b).includes(id));
    expect(shared).toEqual([]);
  });

  it('keeps references inside the copy consistent (insulation elements still exist)', () => {
    const doc = createSampleProject({ newId, now: NOW });
    for (const e of doc.equipment) {
      if (e.body.kind !== 'vessel') continue;
      const ids = new Set(e.body.elements.map((x) => x.id));
      for (const layer of [...e.insulation, ...e.lining]) {
        for (const id of layer.elementIds ?? []) expect(ids.has(id)).toBe(true);
      }
    }
  });

  it('weighs what the reference cases weigh (±0.5 %): the sample adds no numbers of its own', async () => {
    const { env } = await loadEnvironment();
    const doc = createSampleProject({ newId, now: NOW });
    const result = evaluateProject(doc, env);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const near = (actual: number, expected: number) =>
      expect(Math.abs(actual - expected)).toBeLessThanOrEqual(expected * 0.005);
    for (const [tag, ex] of [
      ['V-101', drumExpected],
      ['C-101', columnExpected],
    ] as const) {
      const eq = result.equipment.find(
        (e) => e.result.equipmentId === doc.equipment.find((x) => x.tag === tag)!.id,
      )!;
      expect(eq.result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      near(eq.result.weights.fabrication!.total, ex.fabricationKg);
      near(eq.result.weights.operating!.total, ex.operatingKg);
      near(eq.result.weights.siteHydro!.total, ex.siteHydroKg);
    }
  });
});
