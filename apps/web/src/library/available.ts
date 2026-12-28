// What the pickers offer (ADR-0049): material specs and parts from every scope, layered the way the kernel
// resolves them (KERNEL §14.1, §15.5), so a picker never lists an id the evaluation would not use.
import {
  buildDatasetIndex,
  createDatasetResolver,
  materialCatalogFromDataset,
  withMaterialOverrides,
  type DatasetIndex,
  type DatasetOverride,
  type DatasetResolver,
  type EvaluationEnvironment,
  type MaterialCatalog,
  type MaterialSpec,
  type OverrideLayer,
  type PackRef,
  type Part,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { usedPackParts } from '../packs/model';

/** The built-in specs: from `env.materials` when given, else from the `materials` dataset (ADR-0026). */
export function builtinSpecs(env: EvaluationEnvironment | null): readonly MaterialSpec[] {
  return (
    env?.materials?.builtin ??
    (env?.datasets ? materialCatalogFromDataset(env.datasets).catalog.builtin : undefined) ??
    []
  );
}

/** What the open project keeps of its own that the lists read. */
export type ProjectValues = Partial<Pick<ProjectDoc['scoped'], 'specs' | 'datasetOverrides'>>;

const NONE: readonly DatasetOverride[] = [];

function layersInUse(
  env: EvaluationEnvironment | null,
  project: readonly DatasetOverride[] = NONE,
): OverrideLayer[] {
  return [
    { layer: 'pack', overrides: env?.datasetOverrides?.pack ?? NONE },
    { layer: 'library', overrides: env?.datasetOverrides?.library ?? NONE },
    { layer: 'project', overrides: project },
  ];
}

/** The values the evaluation reads: built-in rows, then packs, then the user's own (KERNEL §16.4). */
export const datasetResolverFor = (
  env: EvaluationEnvironment | null,
  project: readonly DatasetOverride[],
): DatasetResolver =>
  createDatasetResolver(env?.datasets ?? buildDatasetIndex([]).index, layersInUse(env, project));

const indexes = new WeakMap<EvaluationEnvironment, WeakMap<readonly DatasetOverride[], DatasetIndex>>();

/**
 * The tables with the values and rows of the data book laid in (ADR-0124), for the lists the tabs offer: a row the
 * user added for all projects or for this one is offered like a built-in one, after them. Rows keep the file order.
 */
export function tablesInUse(
  env: EvaluationEnvironment | null | undefined,
  project: readonly DatasetOverride[] = NONE,
): DatasetIndex | undefined {
  if (!env?.datasets) return undefined;
  const layers = layersInUse(env, project);
  if (layers.every((l) => l.overrides.length === 0)) return env.datasets;
  let byProject = indexes.get(env);
  if (!byProject) indexes.set(env, (byProject = new WeakMap()));
  let index = byProject.get(project);
  if (!index) {
    const changed = new Set(layers.flatMap((l) => l.overrides.map((o) => o.dataset)));
    const resolver = createDatasetResolver(env.datasets, layers);
    const datasets = new Map(env.datasets.datasets);
    for (const name of changed) {
      const file = datasets.get(name);
      if (!file) continue;
      const rows = new Map(file.rows);
      for (const r of resolver.rows(name)) {
        const own = file.rows.get(r.key);
        rows.set(r.key, {
          key: r.key,
          index: own?.index ?? rows.size,
          values: r.values,
          meta: own?.meta ?? {},
        });
      }
      datasets.set(name, { ...file, rows });
    }
    index = { datasets };
    byProject.set(project, index);
  }
  return index;
}

/** Families and specs with the changes of the data book laid in, the way the evaluation reads them (KERNEL §14.1). */
export function materialsInUse(
  env: EvaluationEnvironment | null,
  project: ProjectValues = {},
): MaterialCatalog {
  return withMaterialOverrides(
    {
      families:
        env?.materials?.families ??
        (env?.datasets ? materialCatalogFromDataset(env.datasets).catalog.families : []),
      builtin: builtinSpecs(env),
      library: env?.materials?.library ?? [],
      project: project.specs ?? [],
    },
    layersInUse(env, project.datasetOverrides),
  );
}

/** Specs layered built-in ← library ← project by id: a higher layer replaces a lower one in place. */
export function specChoices(env: EvaluationEnvironment | null, project: ProjectValues = {}): MaterialSpec[] {
  const { builtin, library, project: own } = materialsInUse(env, project);
  const byId = new Map<string, MaterialSpec>();
  for (const layer of [builtin ?? [], library ?? [], own ?? []]) for (const s of layer) byId.set(s.id, s);
  return [...byId.values()];
}

/**
 * Every part of every scope (built-in, the installed packs the project uses, library, project); the table
 * pickers group versions themselves.
 */
export function partChoices(
  env: EvaluationEnvironment | null,
  projectParts: readonly Part[] | undefined,
  packRefs?: readonly PackRef[] | undefined,
): Part[] {
  return [
    ...(env?.parts?.builtin ?? []),
    ...usedPackParts(env?.packs, packRefs),
    ...(env?.parts?.library ?? []),
    ...(projectParts ?? []),
  ];
}
