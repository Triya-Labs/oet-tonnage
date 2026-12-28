// Files made with release 1.0 (reference-cases/fixtures/v1.0) open in this one with the weights release 1.0 gave them:
// own parts with size tables, a part, a grade and a flange weight from the user's library, a company standard and an
// issued revision. `weights.json` was written by the kernel of release 1.0 itself, not by this one.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DATASETS_DIR, loadDatasetsDir } from '../../bin/env';
import { evaluateProject, landPackage, loadPack, readPackage, type EquipmentResult } from '../../src/index';

type Weights = EquipmentResult['weights'];
const file = (name: string) =>
  readFileSync(new URL(`../../../../reference-cases/fixtures/v1.0/${name}`, import.meta.url));
interface Expected {
  equipment: Record<string, { weights: Weights; lines: Record<string, number> }>;
  issued: Weights;
}
const expected = JSON.parse(file('weights.json').toString()) as Expected;
const { index: datasets } = loadDatasetsDir(DEFAULT_DATASETS_DIR);

const read = readPackage(new Uint8Array(file('project.tonnage.zip')));
if (!read.ok) throw new Error(read.error.message);
const { project, packs } = landPackage(read.package);
const result = evaluateProject(project, { datasets, packs });
const of = (tag: string) => {
  const id = project.equipment.find((e) => e.tag === tag)!.id;
  return result.equipment.find((e) => e.result.equipmentId === id)!.result;
};

const closeTo = (got: Weights, want: Weights) => {
  for (const [bucket, w] of Object.entries(want))
    for (const [k, kg] of Object.entries(w))
      expect(got[bucket as keyof Weights][k as keyof typeof w], `${bucket} ${k}`).toBeCloseTo(kg, 6);
};

describe('a project file of release 1.0', () => {
  it.each(Object.keys(expected.equipment))('%s has the same weight, line by line', (tag) => {
    const want = expected.equipment[tag]!;
    const got = of(tag);
    expect(got.lines.map((l) => l.id).sort()).toEqual(Object.keys(want.lines).sort());
    for (const l of got.lines) expect(l.finishedKg, l.label).toBeCloseTo(want.lines[l.id]!, 6);
    closeTo(got.weights, want.weights);
  });

  it('an issued revision keeps its weights', () => {
    expect(project.snapshots.map((s) => s.rev)).toEqual(['A']);
    closeTo(project.snapshots[0]!.result.weights, expected.issued);
  });

  it('its company standard is still read, and is what the packing support is made to', () => {
    const own = loadPack(JSON.parse(file('company-standard.json').toString()));
    expect(own.ok && own.pack).toEqual(packs[0]);
    // Without it the support takes the sizes in the part itself, so the weight above does come from the standard.
    const without = evaluateProject(project, { datasets }).equipment[0]!.result;
    expect(without.weights.fabrication.modelled).not.toBeCloseTo(
      expected.equipment['R-101']!.weights.fabrication.modelled,
      0,
    );
  });
});
