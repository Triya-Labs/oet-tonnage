// The specs that go with a main plate (docs/KERNEL.md §14.6, PRD Q32, ADR-0117), against the shipped materials
// dataset. The expected pairs are the ones ASME II names for the same grade.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  mainMaterialDefaults,
  matchingSpec,
  materialCatalogFromDataset,
  type MaterialSpec,
} from '../../src/index';

const file: unknown = JSON.parse(
  readFileSync(new URL('../../../../datasets/materials.json', import.meta.url), 'utf8'),
);
const specs: MaterialSpec[] = [
  ...materialCatalogFromDataset(buildDatasetIndex([file]).index).catalog.builtin!,
];
const spec = (id: string) => specs.find((s) => s.id === id)!;
const CS = { forging: 'sa-105', pipe: 'sa-106-b', fitting: 'sa-234-wpb', bolting: 'sa-193-b7' };

describe('mainMaterialDefaults', () => {
  it('316L plate takes F316L flanges, TP316L pipe and B8M studs; the dataset has no 316 fitting', () => {
    expect(mainMaterialDefaults(specs, spec('sa-240-316-316l'), CS)).toEqual({
      defaults: { forging: 'sa-182-f316l', pipe: 'sa-312-tp316l', bolting: 'sa-193-b8m' },
      missing: ['fitting'],
    });
  });

  it('carbon steel plate beside carbon steel defaults changes nothing', () => {
    expect(mainMaterialDefaults(specs, spec('sa-516-70'), CS)).toEqual({ defaults: {}, missing: [] });
  });

  it('chrome-moly goes by grade: Gr.22 → F22 and P22, Gr.11 → F11 and P11', () => {
    const of = (id: string) => mainMaterialDefaults(specs, spec(id), CS).defaults;
    expect(of('sa-387-22')).toMatchObject({ forging: 'sa-182-f22', pipe: 'sa-335-p22' });
    expect(of('sa-387-11')).toMatchObject({ forging: 'sa-182-f11', pipe: 'sa-335-p11' });
  });

  it('duplex goes by its UNS and F-grade pair: S32205 → F51, S32750 → F53', () => {
    expect(matchingSpec(specs, spec('sa-240-s31803'), 'forging')?.id).toBe('sa-182-f51');
    expect(matchingSpec(specs, spec('sa-240-s32205'), 'forging')?.id).toBe('sa-182-f51');
    expect(matchingSpec(specs, spec('sa-240-s32750'), 'forging')?.id).toBe('sa-182-f53');
  });

  it('a nickel alloy goes by name', () => {
    expect(mainMaterialDefaults(specs, spec('inconel-625-plate'), CS).defaults).toEqual({
      forging: 'inconel-625-forging',
      pipe: 'inconel-625-pipe',
    });
  });

  it('says which forms the family has no spec for', () => {
    expect(mainMaterialDefaults(specs, spec('sb-265-2'), CS)).toEqual({
      defaults: {},
      missing: ['forging', 'pipe', 'fitting', 'bolting'],
    });
  });

  it('does not guess between two candidates that share neither name nor grade', () => {
    const plate: MaterialSpec = { ...spec('sa-387-11'), id: 'x', name: 'House steel' };
    expect(matchingSpec(specs, plate, 'forging')).toBeUndefined();
  });

  it('the spec itself when it already is that form', () => {
    expect(matchingSpec(specs, spec('sa-105'), 'forging')?.id).toBe('sa-105');
  });
});
