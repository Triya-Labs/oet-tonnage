import type { DatasetOverride, EvaluationEnvironment } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadEnvironment } from '../datasets/environment';
import { testPart, testSpec } from './fixtures';
import { partChoices, specChoices, tablesInUse } from './available';
import { testPack } from '../packs/fixtures';
import { packRef } from '../packs/model';

describe('picker choices across scopes', () => {
  it('layers specs built-in ← library ← project by id, keeping the first position', () => {
    const env = {
      materials: {
        families: [],
        builtin: [testSpec({ id: 'a', scope: 'builtin' }), testSpec({ id: 'b', scope: 'builtin' })],
        library: [
          testSpec({ id: 'a', scope: 'library', density: 7800 }),
          testSpec({ id: 'c', scope: 'library' }),
        ],
      },
    };
    const doc = {
      scoped: { parts: [], specs: [testSpec({ id: 'b', density: 8000 })], datasetOverrides: [], packs: [] },
    };
    const out = specChoices(env, doc.scoped);
    expect(out.map((s) => [s.id, s.scope, s.density])).toEqual([
      ['a', 'library', 7800],
      ['b', 'project', 8000],
      ['c', 'library', 7850],
    ]);
  });

  it('offers built-in, library and project parts, and nothing without an environment', () => {
    const env = { parts: { builtin: [testPart({ id: 'x' })], library: [testPart({ id: 'y' })] } };
    const doc = { scoped: { parts: [testPart({ id: 'z' })], specs: [], datasetOverrides: [], packs: [] } };
    expect(partChoices(env, doc.scoped.parts).map((p) => p.id)).toEqual(['x', 'y', 'z']);
    expect(partChoices(null, doc.scoped.parts).map((p) => p.id)).toEqual(['z']);
    expect(specChoices(null)).toEqual([]);
  });

  it('offers the parts of installed packs the project uses, after the built-ins (the pack layer)', () => {
    const env = {
      parts: { builtin: [testPart({ id: 'x' })], library: [testPart({ id: 'y' })] },
      packs: [testPack()],
    };
    expect(partChoices(env, [], [packRef(testPack())]).map((p) => p.id)).toEqual(['x', 'acme.pad', 'y']);
    expect(partChoices(env, [], []).map((p) => p.id)).toEqual(['x', 'y']);
  });
});

describe('rows of the data book in the lists (ADR-0124)', () => {
  const newRow = (id: string, dataset: string, key: string, values: DatasetOverride['values']) => ({
    id,
    dataset,
    key,
    values,
  });

  it('offers a row added for all projects or for this one, after the built-in ones, and a changed value', async () => {
    const { env } = await loadEnvironment();
    const mine: EvaluationEnvironment = {
      ...env,
      datasetOverrides: { library: [newRow('o1', 'preset.trays', 'OUR TRAY', { kgPerM2: 61 })] },
    };
    const project = [
      newRow('o2', 'preset.trays', 'JOB TRAY', { kgPerM2: 58 }),
      newRow('o3', 'section.is', 'ISMC 125', { kgPerM: 13.5 }),
    ];
    const before = [...env.datasets!.datasets.get('preset.trays')!.rows.keys()];
    const index = tablesInUse(mine, project)!;
    const after = [...index.datasets.get('preset.trays')!.rows.keys()];
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.slice(before.length).sort()).toEqual(['JOB TRAY', 'OUR TRAY']);
    expect(index.datasets.get('section.is')!.rows.get('ISMC 125')!.values['kgPerM']).toBe(13.5);
    // The built-in tables are not touched, and the same layers give the same tables back.
    expect([...env.datasets!.datasets.get('preset.trays')!.rows.keys()]).toEqual(before);
    expect(tablesInUse(mine, project)).toBe(index);
    expect(tablesInUse(env)).toBe(env.datasets);
  });

  it('offers a grade added in the data book', async () => {
    const { env } = await loadEnvironment();
    const datasetOverrides = [
      newRow('o1', 'materials', 'own-is-2062', {
        kind: 'spec',
        name: 'IS 2062 E250',
        familyId: 'carbon-steel',
        form: 'plate',
      }),
    ];
    const found = specChoices(env, { specs: [], datasetOverrides }).find((s) => s.id === 'own-is-2062');
    expect(found).toMatchObject({ name: 'IS 2062 E250', form: 'plate', scope: 'project' });
  });
});
