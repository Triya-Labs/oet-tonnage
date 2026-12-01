// Lazy dataset registry (docs/DATASETS.md §3, ARCHITECTURE §6). The caller registers one loader per dataset
// name: the web app a dynamic `import()` so each dataset is its own chunk, the CLI a file read. The kernel
// never does I/O itself; it calls the loaders it is given, once per dataset, and turns failures into Diagnostics.
import type { Diagnostic } from '../model/lines';
import { indexDataset, indexOf, type DatasetIndex, type IndexedDataset } from './file';

/** Returns the parsed JSON of one dataset file. */
export type DatasetLoader = () => Promise<unknown>;

export interface DatasetRegistry {
  /** Registered dataset names, sorted. */
  names(): string[];
  /**
   * Loads `names` (default: every registered dataset) and returns an index of just those, sorted by name,
   * with the diagnostics of each, in request order. A dataset is fetched once and cached; a failed load is
   * retried on the next call.
   */
  load(names?: readonly string[]): Promise<{ index: DatasetIndex; diagnostics: Diagnostic[] }>;
}

interface Loaded {
  dataset?: IndexedDataset;
  diagnostics: Diagnostic[];
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Creates a registry over `loaders` (dataset name → loader). */
export function createDatasetRegistry(loaders: Readonly<Record<string, DatasetLoader>>): DatasetRegistry {
  const cache = new Map<string, Promise<Loaded>>();

  function loadOne(name: string): Promise<Loaded> {
    const hit = cache.get(name);
    if (hit) return hit;
    const loader = loaders[name]!;
    const p = Promise.resolve()
      .then(loader)
      .then(
        (json): Loaded => {
          const r = indexDataset(json);
          if (r.dataset && r.dataset.name !== name) {
            return {
              diagnostics: [
                {
                  severity: 'error',
                  code: 'dataset.name-mismatch',
                  message: `The loader for ${name} returned ${r.dataset.name}.`,
                  sourceId: name,
                },
              ],
            };
          }
          return r;
        },
        (e: unknown): Loaded => {
          cache.delete(name);
          return {
            diagnostics: [
              {
                severity: 'error',
                code: 'dataset.load-failed',
                message: `Dataset ${name} could not be loaded: ${errorText(e)}`,
                sourceId: name,
              },
            ],
          };
        },
      );
    cache.set(name, p);
    return p;
  }

  return {
    names: () => Object.keys(loaders).sort(),
    async load(names) {
      const wanted = [...new Set(names ?? Object.keys(loaders).sort())];
      const results = await Promise.all(
        wanted.map((name): Promise<Loaded> | Loaded =>
          Object.prototype.hasOwnProperty.call(loaders, name)
            ? loadOne(name)
            : {
                diagnostics: [
                  {
                    severity: 'error',
                    code: 'dataset.not-registered',
                    message: `No loader is registered for dataset ${name}.`,
                    sourceId: name,
                  },
                ],
              },
        ),
      );
      const datasets = results
        .map((r) => r.dataset)
        .filter((d): d is IndexedDataset => d !== undefined)
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      return { index: indexOf(datasets), diagnostics: results.flatMap((r) => r.diagnostics) };
    },
  };
}
