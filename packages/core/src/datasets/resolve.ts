// Override layering and typed accessors (docs/DATASETS.md §3, ARCHITECTURE §6, ADR-0016).
// builtin ← pack ← library ← project ← item: overrides are sparse rows keyed by the natural key; a later
// layer replaces only the columns it names. Every resolved value carries its provenance for the BOM, and
// the resolver records the rows it served so a snapshot can freeze them. Misses are Diagnostics.
import type { Diagnostic, Provenance } from '../model/lines';
import type { DatasetOverride } from '../model/settings';
import type { DatasetIndex, DatasetValue } from './file';
import { DATASET_GROUPS, META_COLUMNS, boltingDataset, datasetKey, groupLayout, groupOf, normalizeKeyPart, splitDatasetKey } from './keys';

/** Layers that hold overrides, lowest first. `item` is one row's own override, passed per lookup. */
export const OVERRIDE_LAYERS = ['pack', 'library', 'project'] as const;
export type OverrideLayerName = (typeof OVERRIDE_LAYERS)[number];
/** Every layer a resolved value can come from, lowest first. */
export const DATASET_LAYERS = ['builtin', ...OVERRIDE_LAYERS, 'item'] as const;
export type DatasetLayer = (typeof DATASET_LAYERS)[number];

/** The overrides of one layer: installed packs, the user library, or the project's `scoped.datasetOverrides`. */
export interface OverrideLayer {
  layer: OverrideLayerName;
  overrides: readonly DatasetOverride[];
}

/** One step of a row's layering: which layer (and override) supplied which columns. */
export interface LayerTrace {
  layer: DatasetLayer;
  overrideId?: string;
  columns: string[];
}

/** A row after layering. `provenance.layer` is the top layer that changed it. */
export interface ResolvedRow {
  dataset: string;
  /** Canonical natural key, e.g. `6|150|WN`. */
  key: string;
  /** Column → value after layering (SI); provenance columns (`srcValue`, `verifiedBy`, `verifiedOn`) excluded. */
  values: Record<string, DatasetValue>;
  provenance: Provenance;
  layers: LayerTrace[];
}

export type DatasetResult<T> = { ok: true; value: T } | { ok: false; diagnostic: Diagnostic };

/** One row's own values on top of every layer (e.g. a nozzle row's flange weight). */
export interface LookupOptions {
  item?: Record<string, DatasetValue>;
}

/** Pipe outside diameter and wall, mm (shape of geometry's `PipeRow`). */
export interface PipeDims {
  od: number;
  wall: number;
  provenance: Provenance;
}
/** Tube outside diameter and average wall, mm. */
export type TubeDims = PipeDims;
/** A mass per piece, kg (flange, fitting). */
export interface PieceMass {
  kg: number;
  provenance: Provenance;
}
/** A section's mass per metre, kg/m (shape of geometry's `SectionRow`). */
export interface SectionMass {
  kgPerM: number;
  provenance: Provenance;
}
/** A row whose columns the consumer interprets (bolting, presets). */
export interface RowValues {
  values: Record<string, DatasetValue>;
  provenance: Provenance;
}

export interface DatasetResolver {
  /** Problems with the override layers given at creation (bad keys, columns, values; duplicates). */
  readonly diagnostics: readonly Diagnostic[];
  /** One row by natural key (parts in the group's key order, or a `|`-joined string). */
  row(dataset: string, key: readonly unknown[] | string, opts?: LookupOptions): DatasetResult<ResolvedRow>;
  /** Every row of a dataset after layering, sorted by key; `[]` when the dataset is unknown or absent. */
  rows(dataset: string): ResolvedRow[];
  /** Pipe OD and wall, mm, by NPS (number or label) and schedule. Default dataset `pipe.b36`. */
  pipe(nps: number | string, schedule: number | string, opts?: LookupOptions & { dataset?: string }): DatasetResult<PipeDims>;
  /**
   * Tube OD and wall, mm, by OD (a number is mm, matched to the `odMm` column within 0.001 mm; a string is
   * the inch label such as `"3/4"`) and BWG. Default dataset `tube.tema`.
   */
  tube(od: number | string, bwg: number | string, opts?: LookupOptions & { dataset?: string }): DatasetResult<TubeDims>;
  /** Flange mass, kg, from catalogue `flange.<catalogue>` (the short or the full name). */
  flange(
    catalogue: string,
    nps: number | string,
    cls: number | string,
    type: string,
    opts?: LookupOptions,
  ): DatasetResult<PieceMass>;
  /** Fitting mass, kg, by kind (`elbow90`, …), NPS and schedule. Default dataset `fitting.b169`. */
  fitting(
    kind: string,
    nps: number | string,
    schedule: number | string,
    opts?: LookupOptions & { dataset?: string },
  ): DatasetResult<PieceMass>;
  /**
   * Bolting row by NPS and class; `evaluate/nozzles` reads its columns (ADR-0023). Default dataset: `boltingDataset(nps,
   * flangeType)`, except that a row someone added to `bolting.b165` for a larger size is used first (ADR-0126).
   */
  bolting(
    nps: number | string,
    cls: number | string,
    opts?: LookupOptions & { dataset?: string; flangeType?: string },
  ): DatasetResult<RowValues>;
  /** Section mass per metre, kg/m. Searches `opts.datasets` in order, else every `section.*` dataset by name. */
  section(designation: string, opts?: LookupOptions & { datasets?: readonly string[] }): DatasetResult<SectionMass>;
  /** Preset row `key` of `preset.<group>` (e.g. `preset('trays', 'sieve')`). */
  preset(group: string, key: string, opts?: LookupOptions): DatasetResult<RowValues>;
  /** Callbacks for geometry's `GeometryContext` (KERNEL §1.1); a miss returns `undefined`. */
  geometryResolvers(): {
    resolvePipe: (nps: number | string, schedule: string) => PipeDims | undefined;
    resolveSection: (designation: string) => SectionMass | undefined;
  };
  /**
   * Rows served so far, keyed `<dataset>|<key>` and sorted, with values and provenance (snapshot
   * `resolved.datasetRows`). Item-layer values are not included: they live on the item itself.
   */
  used(): Record<string, { values: Record<string, DatasetValue>; provenance: Provenance }>;
  /** Name → version of every loaded dataset a served row came from, sorted (snapshot `datasetVersions`). */
  usedVersions(): Record<string, string>;
}

interface Applied {
  layer: OverrideLayerName;
  overrideId: string;
  values: Record<string, DatasetValue>;
}

const META = new Set<string>(META_COLUMNS);
const LAYER_RANK: Record<DatasetLayer, number> = { builtin: 0, pack: 1, library: 2, project: 3, item: 4 };
/** Tube OD match tolerance, mm. */
const TUBE_OD_TOLERANCE_MM = 1e-3;

function fail(code: string, message: string): { ok: false; diagnostic: Diagnostic } {
  return { ok: false, diagnostic: { severity: 'error', code, message } };
}

function provenanceOf(dataset: string, key: string, top: DatasetLayer, version: string | undefined): Provenance {
  return {
    layer: top,
    ...(version === undefined ? {} : { datasetVersion: version }),
    rowId: key,
    source: dataset,
  };
}

function cloneRow(r: ResolvedRow): ResolvedRow {
  return {
    dataset: r.dataset,
    key: r.key,
    values: { ...r.values },
    provenance: { ...r.provenance },
    layers: r.layers.map((l) => ({ ...l, columns: [...l.columns] })),
  };
}

/** `pipe.b36 v1.0.0 row 6|40`, `flange.x v2.1.0 row 6|150|WN (project override)` — for basis strings (KERNEL §11). */
export function describeProvenance(p: Provenance): string {
  let s = p.source ?? 'dataset';
  if (p.datasetVersion !== undefined) s += ` v${p.datasetVersion}`;
  if (p.rowId !== undefined) s += ` row ${p.rowId}`;
  if (p.layer !== undefined && p.layer !== 'builtin') s += ` (${p.layer} override)`;
  return s;
}

/**
 * Creates a resolver over loaded datasets and override layers (docs/DATASETS.md §3). Layers apply in the
 * fixed order pack ← library ← project whatever their order in `layers`; within a layer, later overrides
 * win. The resolver is deterministic; its only state is the record of rows served (`used()`).
 */
export function createDatasetResolver(index: DatasetIndex, layers: readonly OverrideLayer[] = []): DatasetResolver {
  const diagnostics: Diagnostic[] = [];
  /** dataset → key → overrides in application order. */
  const overrides = new Map<string, Map<string, Applied[]>>();

  const ordered = [...layers].sort((a, b) => LAYER_RANK[a.layer] - LAYER_RANK[b.layer]);
  for (const { layer, overrides: list } of ordered) {
    for (const o of list) {
      const bad = (severity: Diagnostic['severity'], code: string, message: string, path: string): void => {
        diagnostics.push({ severity, code, message, sourceId: o.id, path });
      };
      const layout = groupLayout(o.dataset);
      if (!layout) {
        bad('error', 'dataset.override-unknown-dataset', `Override ${o.id}: no key layout is registered for dataset group "${groupOf(o.dataset)}".`, 'dataset');
        continue;
      }
      const k = datasetKey(o.dataset, o.key);
      if (!k.ok) {
        bad('error', 'dataset.override-bad-key', `${o.dataset} override ${o.id}: ${k.reason}.`, 'key');
        continue;
      }
      const base = index.datasets.get(o.dataset);
      const keyCols = new Set(layout.keys.map((c) => c.column));
      const values: Record<string, DatasetValue> = {};
      for (const [col, v] of Object.entries(o.values)) {
        const path = `values.${col}`;
        if (keyCols.has(col)) {
          bad('error', 'dataset.override-bad-column', `${o.dataset} override ${o.id}: ${col} is a key column; override another row instead.`, path);
        } else if (META.has(col)) {
          bad('error', 'dataset.override-bad-column', `${o.dataset} override ${o.id}: ${col} is a provenance column.`, path);
        } else if (base && !base.columns.includes(col)) {
          bad('error', 'dataset.override-bad-column', `${o.dataset} override ${o.id}: ${o.dataset} has no column ${col}.`, path);
        } else if (layout.values.includes(col) && (typeof v !== 'number' || !Number.isFinite(v))) {
          bad('error', 'dataset.override-bad-value', `${o.dataset} override ${o.id}: ${col} must be a number.`, path);
        } else values[col] = v;
      }
      if (Object.keys(values).length === 0) continue;

      let byKey = overrides.get(o.dataset);
      if (!byKey) overrides.set(o.dataset, (byKey = new Map()));
      const entries = byKey.get(k.key) ?? [];
      const overlap = entries
        .filter((e) => e.layer === layer)
        .flatMap((e) => Object.keys(e.values))
        .filter((c, i, all) => c in values && all.indexOf(c) === i);
      if (overlap.length > 0) {
        bad(
          'warning',
          'dataset.override-duplicate',
          `${o.dataset} row ${k.key} is overridden twice in the ${layer} layer; override ${o.id} wins for ${overlap.join(', ')}.`,
          'key',
        );
      }
      entries.push({ layer, overrideId: o.id, values });
      byKey.set(k.key, entries);
    }
  }

  /** dataset → key → layered row (without item values); built lazily, then fixed. */
  const cache = new Map<string, Map<string, ResolvedRow> | undefined>();
  const usedRows = new Map<string, ResolvedRow>();

  function layered(dataset: string): Map<string, ResolvedRow> | undefined {
    if (cache.has(dataset)) return cache.get(dataset);
    const base = index.datasets.get(dataset);
    const ovs = overrides.get(dataset);
    const layout = groupLayout(dataset);
    let out: Map<string, ResolvedRow> | undefined;
    if (layout && (base || ovs)) {
      out = new Map();
      if (base) {
        for (const r of base.rows.values()) {
          out.set(r.key, {
            dataset,
            key: r.key,
            values: { ...r.values },
            provenance: provenanceOf(dataset, r.key, 'builtin', base.version),
            layers: [{ layer: 'builtin', columns: Object.keys(r.values) }],
          });
        }
      }
      for (const [key, entries] of ovs ?? []) {
        let row = out.get(key);
        if (!row) {
          const parts = splitDatasetKey(layout.keys.length, key);
          const values: Record<string, DatasetValue> = {};
          layout.keys.forEach((c, i) => {
            values[c.column] = parts[i]!;
          });
          row = { dataset, key, values, provenance: provenanceOf(dataset, key, 'builtin', undefined), layers: [] };
          out.set(key, row);
        }
        for (const e of entries) {
          Object.assign(row.values, e.values);
          row.layers.push({ layer: e.layer, overrideId: e.overrideId, columns: Object.keys(e.values) });
        }
        const top = entries[entries.length - 1]!.layer;
        row.provenance = provenanceOf(dataset, key, top, base?.rows.has(key) ? base.version : undefined);
      }
    }
    cache.set(dataset, out);
    return out;
  }

  function versionText(dataset: string): string {
    const base = index.datasets.get(dataset);
    return base ? `${dataset} ${base.version}` : `${dataset} (overrides only)`;
  }

  function lookup(dataset: string, keyParts: readonly unknown[] | string, opts?: LookupOptions): DatasetResult<ResolvedRow> {
    const layout = groupLayout(dataset);
    if (!layout) {
      return fail('dataset.unknown', `No key layout is registered for dataset group "${groupOf(dataset)}".`);
    }
    const k = datasetKey(dataset, keyParts);
    if (!k.ok) return fail('dataset.bad-key', `${dataset}: ${k.reason}.`);
    const rows = layered(dataset);
    if (!rows) return fail('dataset.not-loaded', `Dataset ${dataset} is not loaded.`);
    const found = rows.get(k.key);
    if (!found) {
      const names = layout.keys.map((c) => c.column).join('|');
      return fail('dataset.row-missing', `${versionText(dataset)} has no row ${names} = ${k.key}.`);
    }
    usedRows.set(`${dataset}|${k.key}`, found);
    const row = cloneRow(found);
    const item = opts?.item;
    if (item) {
      const keyCols = new Set(layout.keys.map((c) => c.column));
      const cols = Object.keys(item).filter((c) => !keyCols.has(c) && !META.has(c));
      if (cols.length > 0) {
        for (const c of cols) row.values[c] = item[c]!;
        row.layers.push({ layer: 'item', columns: cols });
        row.provenance = { ...row.provenance, layer: 'item' };
      }
    }
    return { ok: true, value: row };
  }

  function num(row: ResolvedRow, column: string): DatasetResult<number> {
    const v = row.values[column];
    if (typeof v === 'number' && Number.isFinite(v)) return { ok: true, value: v };
    return fail('dataset.value-missing', `${row.dataset} row ${row.key} has no numeric ${column}.`);
  }

  function dims(r: DatasetResult<ResolvedRow>): DatasetResult<PipeDims> {
    if (!r.ok) return r;
    const od = num(r.value, 'odMm');
    if (!od.ok) return od;
    const wall = num(r.value, 'wallMm');
    if (!wall.ok) return wall;
    return { ok: true, value: { od: od.value, wall: wall.value, provenance: r.value.provenance } };
  }

  function piece(r: DatasetResult<ResolvedRow>): DatasetResult<PieceMass> {
    if (!r.ok) return r;
    const kg = num(r.value, 'massKg');
    if (!kg.ok) return kg;
    return { ok: true, value: { kg: kg.value, provenance: r.value.provenance } };
  }

  function values(r: DatasetResult<ResolvedRow>): DatasetResult<RowValues> {
    return r.ok ? { ok: true, value: { values: r.value.values, provenance: r.value.provenance } } : r;
  }

  const resolver: DatasetResolver = {
    diagnostics,
    row: lookup,
    rows(dataset) {
      const rows = layered(dataset);
      if (!rows) return [];
      return [...rows.keys()].sort().map((k) => cloneRow(rows.get(k)!));
    },
    pipe(nps, schedule, opts) {
      return dims(lookup(opts?.dataset ?? DATASET_GROUPS.pipe.defaultDataset, [nps, schedule], opts));
    },
    tube(od, bwg, opts) {
      const dataset = opts?.dataset ?? DATASET_GROUPS.tube.defaultDataset;
      if (typeof od === 'string') return dims(lookup(dataset, [od, bwg], opts));
      const g = normalizeKeyPart('integer', bwg);
      if (g === undefined) return fail('dataset.bad-key', `${dataset}: bwg "${String(bwg)}" is not a valid whole number.`);
      if (!groupLayout(dataset)) {
        return fail('dataset.unknown', `No key layout is registered for dataset group "${groupOf(dataset)}".`);
      }
      const rows = layered(dataset);
      if (!rows) return fail('dataset.not-loaded', `Dataset ${dataset} is not loaded.`);
      for (const r of rows.values()) {
        const rowOd = r.values['odMm'];
        if (
          r.key.split('|')[1] === g &&
          typeof rowOd === 'number' &&
          Math.abs(rowOd - od) <= TUBE_OD_TOLERANCE_MM
        ) {
          return dims(lookup(dataset, r.key, opts));
        }
      }
      return fail('dataset.row-missing', `${versionText(dataset)} has no row with OD ${od} mm and BWG ${g}.`);
    },
    flange(catalogue, nps, cls, type, opts) {
      const dataset = catalogue.includes('.') ? catalogue : `flange.${catalogue}`;
      return piece(lookup(dataset, [nps, cls, type], opts));
    },
    fitting(kind, nps, schedule, opts) {
      return piece(lookup(opts?.dataset ?? DATASET_GROUPS.fitting.defaultDataset, [kind, nps, schedule], opts));
    },
    bolting(nps, cls, opts) {
      const small = DATASET_GROUPS.bolting.defaultDataset;
      const byStandard = boltingDataset(nps, opts?.flangeType);
      const own = datasetKey(small, [nps, cls]);
      const added = byStandard !== small && own.ok && layered(small)?.has(own.key) === true;
      return values(lookup(opts?.dataset ?? (added ? small : byStandard), [nps, cls], opts));
    },
    section(designation, opts) {
      const names =
        opts?.datasets ??
        [...new Set([...index.datasets.keys(), ...overrides.keys()])].filter((n) => groupOf(n) === 'section').sort();
      if (names.length === 0) return fail('dataset.not-loaded', 'No section dataset is loaded.');
      const key = normalizeKeyPart('label', designation);
      if (key === undefined) return fail('dataset.bad-key', `section: designation "${designation}" is not a valid label.`);
      for (const name of names) {
        if (layered(name)?.has(key)) {
          const r = lookup(name, [key], opts);
          if (!r.ok) return r;
          const m = num(r.value, 'kgPerM');
          return m.ok ? { ok: true, value: { kgPerM: m.value, provenance: r.value.provenance } } : m;
        }
      }
      return fail('dataset.row-missing', `No section "${key}" in ${names.join(', ')}.`);
    },
    preset(group, key, opts) {
      return values(lookup(`preset.${group}`, [key], opts));
    },
    geometryResolvers() {
      return {
        resolvePipe: (nps, schedule) => {
          const r = resolver.pipe(nps, schedule);
          return r.ok ? r.value : undefined;
        },
        resolveSection: (designation) => {
          const r = resolver.section(designation);
          return r.ok ? r.value : undefined;
        },
      };
    },
    used() {
      const out: Record<string, { values: Record<string, DatasetValue>; provenance: Provenance }> = {};
      for (const k of [...usedRows.keys()].sort()) {
        const r = usedRows.get(k)!;
        out[k] = { values: { ...r.values }, provenance: { ...r.provenance } };
      }
      return out;
    },
    usedVersions() {
      const out: Record<string, string> = {};
      const names = [...new Set([...usedRows.values()].map((r) => r.dataset))].sort();
      for (const n of names) {
        const base = index.datasets.get(n);
        if (base) out[n] = base.version;
      }
      return out;
    },
  };
  return resolver;
}
