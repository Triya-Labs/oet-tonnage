import { ProjectDocSchema, evaluateProject, type EquipmentResult } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import columnExpected from '../../../../reference-cases/column-trays-ss/expected.json';
import customExpected from '../../../../reference-cases/custom-lump/expected.json';
import drumExpected from '../../../../reference-cases/drum-horizontal-cs/expected.json';
import exchangerExpected from '../../../../reference-cases/exchanger-aes/expected.json';
import kettleCase from '../../../../reference-cases/kettle-reboiler/case.json';
import kettleExpected from '../../../../reference-cases/kettle-reboiler/expected.json';
import hairpinExpected from '../../../../reference-cases/hairpin-double-pipe/expected.json';
import reactorExpected from '../../../../reference-cases/jacketed-reactor/expected.json';
import siloExpected from '../../../../reference-cases/silo-hopper/expected.json';
import sphereExpected from '../../../../reference-cases/sphere-storage/expected.json';
import tankExpected from '../../../../reference-cases/tank-api650-cone/expected.json';
import { loadBaseEnvironment, loadEnvironment } from '../datasets/environment';
import { SAMPLE_CASES, SAMPLE_KETTLE_TAG, SAMPLE_PROJECT_NAME, createSampleProject } from './sample';

let n = 0;
const newId = () => `0190a1b2-1111-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
const NOW = '2026-12-01T10:00:00.000Z';

async function sample() {
  const { env } = await loadBaseEnvironment();
  const versions = new Map((env.parts?.builtin ?? []).map((p) => [p.id, p.version]));
  return createSampleProject({ newId, now: NOW, partVersion: (id) => versions.get(id) });
}

const EXPECTED = {
  'V-101': drumExpected,
  'C-101': columnExpected,
  'R-301': reactorExpected,
  'E-201': exchangerExpected,
  [SAMPLE_KETTLE_TAG]: kettleExpected,
  'E-401': hairpinExpected,
  'T-301': tankExpected,
  'TK-501': sphereExpected,
  'S-401': siloExpected,
  'AC-101': customExpected,
} as const;

describe('createSampleProject', () => {
  it('is a valid project with one equipment of each of the ten types, each in its own tree group', async () => {
    const doc = await sample();
    expect(ProjectDocSchema.safeParse(doc).success).toBe(true);
    expect(doc.name).toBe(SAMPLE_PROJECT_NAME);
    expect(doc.createdAt).toBe(NOW);
    expect(doc.snapshots).toEqual([]);
    expect(doc.equipment.map((e) => e.tag)).toEqual([
      'V-101',
      'C-101',
      'R-301',
      'E-201',
      SAMPLE_KETTLE_TAG,
      'E-401',
      'T-301',
      'TK-501',
      'S-401',
      'AC-101',
    ]);
    expect(doc.equipment.map((e) => e.type)).toEqual([
      'vessel-horizontal',
      'vessel-vertical',
      'reactor',
      'exchanger',
      'exchanger',
      'hairpin',
      'tank',
      'sphere',
      'silo',
      'custom',
    ]);
    expect(doc.subCategories.map((g) => g.name)).toEqual([
      'Vessels',
      'Columns',
      'Reactors',
      'Exchangers',
      'Kettle exchangers',
      'Hairpin exchangers',
      'Tanks',
      'Spheres',
      'Silos',
      'Packaged items',
    ]);
    for (const e of doc.equipment) expect(doc.subCategories.some((g) => g.id === e.subCategoryId)).toBe(true);
    expect(SAMPLE_CASES).toHaveLength(9);
  });

  it('mints fresh ids on every call, so a copy never collides with an earlier one', async () => {
    const a = await sample();
    const b = await sample();
    expect(b.id).not.toBe(a.id);
    const idsOf = (d: object) =>
      JSON.stringify(d).match(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g)!;
    const shared = idsOf(a).filter((id) => idsOf(b).includes(id));
    expect(shared).toEqual([]);
  });

  it('keeps references inside the copy consistent (insulation elements still exist)', async () => {
    const doc = await sample();
    for (const e of doc.equipment) {
      if (e.body.kind !== 'vessel') continue;
      const ids = new Set(e.body.elements.map((x) => x.id));
      for (const layer of [...e.insulation, ...e.lining]) {
        for (const id of layer.elementIds ?? []) expect(ids.has(id)).toBe(true);
      }
    }
  });

  it('carries the project-scoped part and dataset override of the cases it merges', async () => {
    const doc = await sample();
    expect(doc.scoped.parts.map((p) => p.id)).toContain('refcase-saddle');
    expect(doc.scoped.datasetOverrides.map((o) => `${o.dataset}|${o.key}`)).toContain(
      'preset.otl-clearance|SPLIT-RING',
    );
  });

  it('weighs what the reference cases weigh (±0.5 %), all ten: the sample adds no numbers of its own', async () => {
    const { env } = await loadEnvironment();
    const doc = await sample();
    const result = evaluateProject(doc, env);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const resultOf = (tag: string): EquipmentResult =>
      result.equipment.find((e) => e.result.equipmentId === doc.equipment.find((x) => x.tag === tag)!.id)!
        .result;
    const near = (actual: number | undefined, expected: number) =>
      expect(Math.abs((actual ?? 0) - expected)).toBeLessThanOrEqual(expected * 0.005 + 1e-9);
    for (const [tag, ex] of Object.entries(EXPECTED)) {
      const eq = resultOf(tag);
      expect(
        eq.diagnostics.filter((d) => d.severity === 'error'),
        tag,
      ).toEqual([]);
      near(eq.weights.fabrication?.total, ex.fabricationKg);
      near(eq.weights.empty?.total, ex.emptyKg);
      near(eq.weights.operating?.total, ex.operatingKg);
      near(eq.weights.shopHydro?.total, ex.shopHydroKg);
      near(eq.weights.siteHydro?.total, ex.siteHydroKg);
    }
  });

  it('builds the kettle from the quick-start exactly as its reference case (kettle-reboiler) has it, ids aside', async () => {
    const doc = await sample();
    const kettle = doc.equipment.find((e) => e.tag === SAMPLE_KETTLE_TAG)!;
    expect(kettle.body.kind).toBe('exchanger');
    if (kettle.body.kind !== 'exchanger') return;
    expect(kettle.body.tema.shell).toBe('K');
    // Ids are minted per copy: number them by first appearance, then the two must be the same equipment.
    const normalise = (e: object) => {
      const seen = new Map<string, string>();
      return JSON.parse(
        JSON.stringify({ ...e, subCategoryId: undefined }).replace(
          /[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g,
          (id) => seen.get(id) ?? (seen.set(id, `id-${seen.size}`), `id-${seen.size - 1}`),
        ),
      ) as unknown;
    };
    expect(normalise(kettle)).toEqual(normalise(kettleCase.equipment[0]!));
  });
});
