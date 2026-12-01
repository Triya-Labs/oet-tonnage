import { describe, expect, it } from 'vitest';
import { testPart, testSpec } from './fixtures';
import { partChoices, specChoices } from './available';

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
    const out = specChoices(env, doc.scoped.specs);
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
    expect(specChoices(null, [])).toEqual([]);
  });
});
