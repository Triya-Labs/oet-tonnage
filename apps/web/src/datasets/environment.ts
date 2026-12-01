// The evaluation environment of the app (ARCHITECTURE §6, KERNEL §16.1, ADR-0028): the vendored `datasets/`
// (synced from oet-datasets by `pnpm sync:datasets`) and the built-in parts in `datasets/parts/` (ADR-0025).
// Every file is a lazy JSON module, so each dataset is its own chunk (`chunk-ds-*`, outside the initial-bundle
// budget) fetched after the shell paints and precached by the service worker for offline use. Materials and
// head blank factors come from the `materials` and `heads.blank` datasets (ADR-0026), as in the CLI.
import {
  createDatasetRegistry,
  parsePart,
  type DatasetLoader,
  type Diagnostic,
  type EvaluationEnvironment,
  type Part,
} from '@oet/tonnage-core';

const datasetModules = import.meta.glob<unknown>('../../../../datasets/*.json', { import: 'default' });
const partModules = import.meta.glob<unknown>('../../../../datasets/parts/*.json', { import: 'default' });

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/, '');

const loaders: Record<string, DatasetLoader> = Object.fromEntries(
  Object.entries(datasetModules).map(([path, load]) => [baseName(path), load]),
);

/** Dataset names (file names without `.json`), sorted. */
export const DATASET_NAMES: readonly string[] = Object.keys(loaders).sort();
/** Built-in part files (names without `.json`), sorted. */
export const PART_FILE_NAMES: readonly string[] = Object.keys(partModules).map(baseName).sort();

export interface LoadedEnvironment {
  env: EvaluationEnvironment;
  /** Dataset and part problems; errors mean a dataset or part is missing from `env`. */
  diagnostics: Diagnostic[];
}

const registry = createDatasetRegistry(loaders);

async function loadParts(diagnostics: Diagnostic[]): Promise<Part[]> {
  const entries = Object.entries(partModules).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const parts: Part[] = [];
  for (const [path, load] of entries) {
    const name = `parts/${baseName(path)}.json`;
    let json: unknown;
    try {
      json = await load();
    } catch (e) {
      diagnostics.push({
        severity: 'error',
        code: 'app.part-unreadable',
        message: `${name}: ${e instanceof Error ? e.message : String(e)}`,
        path: name,
      });
      continue;
    }
    const parsed = parsePart(json);
    if (parsed.ok) parts.push(parsed.part);
    for (const d of parsed.diagnostics) diagnostics.push({ ...d, path: `${name}:${d.path ?? ''}` });
  }
  return parts;
}

let pending: Promise<LoadedEnvironment> | undefined;

/**
 * Loads every vendored dataset and built-in part once and returns the environment for `evaluateProject` /
 * `evaluateEquipment`. Later calls return the same promise; a failed dataset is a diagnostic, not a throw.
 */
export function loadEnvironment(): Promise<LoadedEnvironment> {
  pending ??= (async () => {
    const diagnostics: Diagnostic[] = [];
    const [{ index, diagnostics: datasetDiagnostics }, builtin] = await Promise.all([
      registry.load(),
      loadParts(diagnostics),
    ]);
    return {
      env: { datasets: index, parts: { builtin } },
      diagnostics: [...datasetDiagnostics, ...diagnostics],
    };
  })();
  return pending;
}
