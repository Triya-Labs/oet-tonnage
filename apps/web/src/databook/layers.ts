// The two layers of the data book (M9 step 3, ADR-0124): the values a user changed for all projects (the user library)
// and for the open project. Pure: reads the built-in tables from the evaluation environment and returns new layers.
// A layer keeps only what differs from the values under it, so a later correction of a built-in table still arrives.
import {
  createDatasetResolver,
  type DatasetOverride,
  type DatasetValue,
  type EvaluationEnvironment,
  type OverrideLayer,
  type Pack,
  type ResolvedRow,
  type SizeTable,
} from '@oet/tonnage-core';
import type { StartingValues } from '../library/model';

/** Where a change is kept: the open project, or all the user's projects. */
export type BookScope = 'project' | 'all';

/** The user's changes of one scope. */
export interface BookLayer {
  overrides: readonly DatasetOverride[];
  sizes: readonly SizeTable[];
  /** Project rules (ADR-0127): the project's own, or what a new project starts with. */
  rules?: StartingValues;
}

export const EMPTY_LAYER: BookLayer = Object.freeze({ overrides: [], sizes: [] });

export interface BookData {
  /** Built-in tables and parts (the user's own layers in it are ignored). */
  env: EvaluationEnvironment;
  all: BookLayer;
  /** `null` when no project is open. */
  project: BookLayer | null;
  /** Company standard files the project uses, as the evaluation takes them (KERNEL §15.6). */
  standards?: readonly Pack[];
}

/** The layers a scope sees, lowest first: the project sees what is set for all projects too. */
export const layersOf = (data: BookData, scope: BookScope): BookLayer[] =>
  scope === 'all' ? [data.all] : [data.all, data.project ?? EMPTY_LAYER];

export const layerOf = (data: BookData, scope: BookScope): BookLayer =>
  scope === 'all' ? data.all : (data.project ?? EMPTY_LAYER);

export const withLayer = (data: BookData, scope: BookScope, layer: BookLayer): BookData =>
  scope === 'all' ? { ...data, all: layer } : { ...data, project: layer };

/** Numbers shown with six figures compare equal to what they were shown from. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 5e-6 * Math.abs(b) : a === b;

// ── dataset rows ───────────────────────────────────────────────────────────────────────────────

const resolvers = new WeakMap<BookLayer, WeakMap<BookLayer, ReturnType<typeof createDatasetResolver>>>();

function resolverFor(data: BookData, layers: readonly BookLayer[]) {
  const a = layers[0] ?? EMPTY_LAYER;
  const b = layers[1] ?? EMPTY_LAYER;
  let byB = resolvers.get(a);
  if (!byB) resolvers.set(a, (byB = new WeakMap()));
  let r = byB.get(b);
  if (!r) {
    const list: OverrideLayer[] = [
      { layer: 'pack', overrides: data.env.datasetOverrides?.pack ?? [] },
      { layer: 'library', overrides: a.overrides },
      { layer: 'project', overrides: b.overrides },
    ];
    r = createDatasetResolver(data.env.datasets ?? { datasets: new Map() }, list);
    byB.set(b, r);
  }
  return r;
}

/** Rows of a dataset as built in, by key. */
export const builtinRows = (data: BookData, dataset: string): ReadonlyMap<string, ResolvedRow> =>
  new Map(
    resolverFor(data, [EMPTY_LAYER, EMPTY_LAYER])
      .rows(dataset)
      .map((r) => [r.key, r]),
  );

/** Rows of a dataset as the scope sees them: the built-in ones in file order, then the user's own. */
export function scopeRows(data: BookData, scope: BookScope, dataset: string): ResolvedRow[] {
  const file = data.env.datasets?.datasets.get(dataset)?.rows;
  const at = (r: ResolvedRow) => file?.get(r.key)?.index ?? Infinity;
  return resolverFor(data, layersOf(data, scope))
    .rows(dataset)
    .sort((a, b) => {
      const d = at(a) - at(b);
      return Number.isNaN(d) ? 0 : d;
    });
}

/** The value of one cell in one layer, or `undefined` when the layer does not change it. */
const layerValue = (
  layer: BookLayer,
  dataset: string,
  key: string,
  column: string,
): DatasetValue | undefined => {
  let v: DatasetValue | undefined;
  for (const o of layer.overrides)
    if (o.dataset === dataset && o.key === key && column in o.values) v = o.values[column];
  return v;
};

function patchOverride(
  layer: BookLayer,
  dataset: string,
  key: string,
  patch: Readonly<Record<string, DatasetValue | undefined>>,
  newId: () => string,
): BookLayer {
  const mine = layer.overrides.filter((o) => o.dataset === dataset && o.key === key);
  const values: Record<string, DatasetValue> = Object.assign({}, ...mine.map((o) => o.values));
  for (const [c, v] of Object.entries(patch)) {
    if (v === undefined) delete values[c];
    else values[c] = v;
  }
  const empty = Object.keys(values).length === 0;
  if (mine.length === 0 && empty) return layer;
  const first = mine[0];
  const next: DatasetOverride = { ...(first ?? { id: newId(), dataset, key }), values };
  const overrides = first
    ? layer.overrides.flatMap((o) => (o === first ? (empty ? [] : [next]) : mine.includes(o) ? [] : [o]))
    : [...layer.overrides, next];
  return { ...layer, overrides };
}

/**
 * Sets one dataset value for a scope. `null` puts the built-in value back; without a built-in one it clears the value.
 * Only a difference from what the scope sees underneath is kept, so putting back a value that was changed for all
 * projects keeps the built-in one for this project.
 */
export function setDatasetValue(
  data: BookData,
  scope: BookScope,
  ref: { dataset: string; key: string; column: string },
  value: DatasetValue | null,
  newId: () => string,
): BookData {
  const { dataset, key, column } = ref;
  const builtin = data.env.datasets?.datasets.get(dataset)?.rows.get(key)?.values[column];
  const below = scope === 'project' ? (layerValue(data.all, dataset, key, column) ?? builtin) : builtin;
  const wanted = value ?? builtin;
  const keep = wanted === undefined || sameValue(wanted, below) ? undefined : wanted;
  const layer = layerOf(data, scope);
  return withLayer(data, scope, patchOverride(layer, dataset, key, { [column]: keep }, newId));
}

/** Adds a row of the user's own. */
export const addDatasetRow = (
  data: BookData,
  scope: BookScope,
  dataset: string,
  key: string,
  values: Readonly<Record<string, DatasetValue>>,
  newId: () => string,
): BookData => withLayer(data, scope, patchOverride(layerOf(data, scope), dataset, key, values, newId));

/** Drops everything the scope's own layer says about a row. */
export function dropDatasetRow(data: BookData, scope: BookScope, dataset: string, key: string): BookData {
  const layer = layerOf(data, scope);
  const overrides = layer.overrides.filter((o) => o.dataset !== dataset || o.key !== key);
  return overrides.length === layer.overrides.length ? data : withLayer(data, scope, { ...layer, overrides });
}
