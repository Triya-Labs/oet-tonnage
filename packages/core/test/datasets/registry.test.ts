// Lazy dataset registry (docs/DATASETS.md §3): the caller supplies one loader per dataset (the web app a
// dynamic import, the CLI a file read); the kernel loads only what is asked for, once, and reports failures
// as Diagnostics.
import { describe, expect, it } from 'vitest';
import { DATASET_GROUPS, createDatasetRegistry, createDatasetResolver } from '../../src/index';
import { FLANGE, PIPE, TUBE, clone } from './fixtures';

function counting(files: Record<string, unknown>): {
  loaders: Record<string, () => Promise<unknown>>;
  calls: Record<string, number>;
} {
  const calls: Record<string, number> = {};
  const loaders: Record<string, () => Promise<unknown>> = {};
  for (const [name, file] of Object.entries(files)) {
    calls[name] = 0;
    loaders[name] = () => {
      calls[name] = (calls[name] ?? 0) + 1;
      return Promise.resolve(clone(file));
    };
  }
  return { loaders, calls };
}

describe('createDatasetRegistry', () => {
  it('lists the registered names sorted', () => {
    const { loaders } = counting({ 'tube.tema': TUBE, 'pipe.b36': PIPE });
    expect(createDatasetRegistry(loaders).names()).toEqual(['pipe.b36', 'tube.tema']);
  });

  it('loads only the requested datasets, once each', async () => {
    const { loaders, calls } = counting({ 'pipe.b36': PIPE, 'tube.tema': TUBE, 'flange.testcat': FLANGE });
    const reg = createDatasetRegistry(loaders);
    const a = await reg.load(['pipe.b36']);
    expect(a.diagnostics).toEqual([]);
    expect([...a.index.datasets.keys()]).toEqual(['pipe.b36']);
    expect(calls).toEqual({ 'pipe.b36': 1, 'tube.tema': 0, 'flange.testcat': 0 });

    const b = await reg.load(['tube.tema', 'pipe.b36']);
    expect([...b.index.datasets.keys()]).toEqual(['pipe.b36', 'tube.tema']);
    expect(calls).toEqual({ 'pipe.b36': 1, 'tube.tema': 1, 'flange.testcat': 0 });
    expect(createDatasetResolver(b.index).tube(19.05, 16)).toMatchObject({ ok: true });
  });

  it('loads everything when no names are given, and concurrent loads share one call', async () => {
    const { loaders, calls } = counting({ 'pipe.b36': PIPE, 'tube.tema': TUBE });
    const reg = createDatasetRegistry(loaders);
    const [x, y] = await Promise.all([reg.load(), reg.load(['pipe.b36'])]);
    expect([...x.index.datasets.keys()]).toEqual(['pipe.b36', 'tube.tema']);
    expect([...y.index.datasets.keys()]).toEqual(['pipe.b36']);
    expect(calls).toEqual({ 'pipe.b36': 1, 'tube.tema': 1 });
  });

  it('reports an unregistered name, a failed loader and a name mismatch without throwing', async () => {
    const reg = createDatasetRegistry({
      'pipe.b36': () => Promise.reject(new Error('offline')),
      'tube.tema': () => Promise.resolve(clone(PIPE)), // wrong file behind the name
      'flange.testcat': () => Promise.resolve(clone(FLANGE)),
    });
    const r = await reg.load(['pipe.b36', 'tube.tema', 'flange.testcat', 'section.nope']);
    expect([...r.index.datasets.keys()]).toEqual(['flange.testcat']);
    expect(r.diagnostics.map((d) => [d.code, d.sourceId])).toEqual([
      ['dataset.load-failed', 'pipe.b36'],
      ['dataset.name-mismatch', 'tube.tema'],
      ['dataset.unverified-row', 'flange.testcat'],
      ['dataset.not-registered', 'section.nope'],
    ]);
    expect(r.diagnostics[0]!.message).toBe('Dataset pipe.b36 could not be loaded: offline');
  });

  it('retries a loader that failed on an earlier call', async () => {
    let attempt = 0;
    const reg = createDatasetRegistry({
      'pipe.b36': () => (++attempt === 1 ? Promise.reject(new Error('flaky')) : Promise.resolve(clone(PIPE))),
    });
    expect((await reg.load()).index.datasets.size).toBe(0);
    expect((await reg.load()).index.datasets.size).toBe(1);
  });
});

describe('DATASET_GROUPS', () => {
  it('registers a key layout for every group in docs/DATASETS.md §2 that has a fixed key', () => {
    expect(Object.keys(DATASET_GROUPS).sort()).toEqual([
      'attach',
      'bolting',
      'fitting',
      'flange',
      'heads',
      'materials',
      'pipe',
      'preset',
      'rules',
      'section',
      'stress',
      'support',
      'tube',
      'tubecount',
    ]);
    expect(DATASET_GROUPS.pipe.keys.map((k) => k.column)).toEqual(['nps', 'schedule']);
    expect(DATASET_GROUPS.flange.values).toEqual(['massKg']);
    // rules.supports (oet-datasets 1.0.0) is keyed by its label column `key`, like presets.
    expect(DATASET_GROUPS.rules.keys).toEqual([{ column: 'key', kind: 'label' }]);
  });
});
