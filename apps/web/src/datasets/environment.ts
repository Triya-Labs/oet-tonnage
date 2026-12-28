// The evaluation environment of the app (ARCHITECTURE §6, KERNEL §16.1, ADR-0028): the vendored `datasets/`
// (synced from oet-datasets by `pnpm sync:datasets`) and the built-in parts in `datasets/parts/` (ADR-0025).
// Every file is a lazy JSON module, so each dataset is its own chunk (`chunk-ds-*`, off the critical path and
// counted in the first-visit budget, ADR-0109) fetched after the shell paints and precached by the service worker
// for offline use. Materials and head blank factors come from the `materials` and `heads.blank` datasets
// (ADR-0026), as in the CLI.
import {
  createDatasetRegistry,
  materialCatalogFromDataset,
  parsePart,
  type DatasetLoader,
  type Diagnostic,
  type EvaluationEnvironment,
  type Pack,
  type Part,
} from '@oet/tonnage-core';
import type { LibraryContents } from '../library/model';
import { libraryReady, useLibraryStore } from '../store/library';
import { packsReady, usePacksStore } from '../store/packs';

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
  // All files at once: one after another, a hundred parts keep the first form waiting for a quarter of a second.
  const files = await Promise.allSettled(entries.map(([, load]) => load()));
  for (const [i, [path]] of entries.entries()) {
    const name = `parts/${baseName(path)}.json`;
    const file = files[i]!;
    if (file.status === 'rejected') {
      const e: unknown = file.reason;
      diagnostics.push({
        severity: 'error',
        code: 'app.part-unreadable',
        message: `${name}: ${e instanceof Error ? e.message : String(e)}`,
        path: name,
      });
      continue;
    }
    const parsed = parsePart(file.value);
    if (parsed.ok) parts.push(parsed.part);
    for (const d of parsed.diagnostics) diagnostics.push({ ...d, path: `${name}:${d.path ?? ''}` });
  }
  return parts;
}

let pending: Promise<LoadedEnvironment> | undefined;

/**
 * Loads every vendored dataset and built-in part once (no user library). Later calls return the same promise;
 * a failed dataset is a diagnostic, not a throw.
 */
export function loadBaseEnvironment(): Promise<LoadedEnvironment> {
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

const NO_PACKS: readonly Pack[] = [];

const composed = new WeakMap<
  LoadedEnvironment,
  { lib: LibraryContents; packs: readonly Pack[]; out: LoadedEnvironment }
>();

/**
 * The base environment with the user library as its `library` layer (ADR-0049): `parts.library`,
 * own support sizes as `sizeTables`, `materials.library` (with the families and built-in specs of the `materials` dataset, ADR-0026) and
 * `datasetOverrides.library`, and the installed standard packs as `env.packs` (ADR-0053; a project uses only
 * those its `scoped.packs` references). An empty library and no packs leave the base as it is. The same inputs
 * give the same object, so the evaluation store can tell when the environment really changed.
 */
export function withLibrary(
  base: LoadedEnvironment,
  lib: LibraryContents,
  packs: readonly Pack[] = NO_PACKS,
): LoadedEnvironment {
  const empty =
    lib.parts.length === 0 &&
    lib.specs.length === 0 &&
    lib.overrides.length === 0 &&
    lib.sizes.length === 0 &&
    packs.length === 0;
  if (empty) return base;
  const hit = composed.get(base);
  if (
    hit &&
    hit.lib.parts === lib.parts &&
    hit.lib.specs === lib.specs &&
    hit.lib.overrides === lib.overrides &&
    hit.lib.sizes === lib.sizes &&
    hit.packs === packs
  )
    return hit.out;
  const env: EvaluationEnvironment = { ...base.env };
  if (packs.length) env.packs = packs;
  const diagnostics = [...base.diagnostics];
  if (lib.parts.length) env.parts = { ...base.env.parts, library: lib.parts };
  if (lib.overrides.length) env.datasetOverrides = { ...base.env.datasetOverrides, library: lib.overrides };
  if (lib.sizes.length) env.sizeTables = lib.sizes;
  if (lib.specs.length) {
    const catalog =
      base.env.materials ?? (base.env.datasets ? fromDataset(base.env.datasets, diagnostics) : undefined);
    env.materials = { families: [], ...catalog, library: lib.specs };
  }
  const out = { env, diagnostics };
  const { parts, specs, overrides, sizes } = lib;
  composed.set(base, { lib: { parts, specs, overrides, sizes }, packs, out });
  return out;
}

function fromDataset(
  index: NonNullable<EvaluationEnvironment['datasets']>,
  diagnostics: Diagnostic[],
): NonNullable<EvaluationEnvironment['materials']> {
  const r = materialCatalogFromDataset(index);
  diagnostics.push(...r.diagnostics);
  return r.catalog;
}

/**
 * The environment for `evaluateProject` / `evaluateEquipment`, package export and revisions: the vendored
 * datasets and built-in parts plus the current user library and installed packs (waits for both to be read).
 */
export async function loadEnvironment(): Promise<LoadedEnvironment> {
  const [base] = await Promise.all([loadBaseEnvironment(), libraryReady(), packsReady()]);
  return withLibrary(base, useLibraryStore.getState(), usePacksStore.getState().packs);
}
