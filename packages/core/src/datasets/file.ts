// Dataset files (docs/DATASETS.md §1) and their in-memory index. Files arrive as parsed JSON from the
// caller (the kernel does no I/O); bad files and rows become Diagnostics and are left out, never thrown.
import { z } from 'zod/v4';
import type { Diagnostic } from '../model/lines';
import { SemverSchema } from '../model/scalars';
import { META_COLUMNS, datasetKey, groupLayout, groupOf } from './keys';

const CellSchema = z.union([z.number().finite(), z.string(), z.boolean(), z.null()]);

/** One dataset file as published by oet-datasets (`schemas/dataset.schema.json`). */
export const DatasetFileSchema = z.object({
  name: z.string().regex(/^[a-z0-9]+(\.[a-z0-9-]+)*$/, 'Expected a dataset name like pipe.b36'),
  version: SemverSchema,
  kind: z.enum(['computed', 'transcribed', 'preset']),
  source: z.string(),
  sourceUrl: z.string().optional(),
  sourceRevision: z.string().optional(),
  license: z.string().optional(),
  unitsIn: z.string().optional(),
  units: z.record(z.string(), z.string()),
  note: z.string().optional(),
  columns: z
    .array(z.string().min(1))
    .min(1)
    .refine((c) => new Set(c).size === c.length, 'Column names must be unique'),
  rows: z.array(z.array(CellSchema)),
});
export type DatasetFile = z.infer<typeof DatasetFileSchema>;
export type DatasetCell = z.infer<typeof CellSchema>;

/** A row value after loading: numbers stay numbers (SI), everything else is text. */
export type DatasetValue = number | string;

/** One indexed row. `values` holds every non-provenance column that has a value; `meta` the provenance columns. */
export interface DatasetRow {
  /** Canonical natural key, e.g. `6|150|WN`. */
  key: string;
  /** Position in the file's `rows`. */
  index: number;
  values: Record<string, DatasetValue>;
  meta: Partial<Record<(typeof META_COLUMNS)[number], string>>;
}

/** A loaded dataset: file metadata plus rows by canonical key, in file order. */
export interface IndexedDataset {
  name: string;
  group: string;
  version: string;
  kind: DatasetFile['kind'];
  source: string;
  sourceUrl?: string;
  sourceRevision?: string;
  license?: string;
  note?: string;
  columns: readonly string[];
  rows: ReadonlyMap<string, DatasetRow>;
}

/** All loaded datasets by name. Immutable once built. */
export interface DatasetIndex {
  readonly datasets: ReadonlyMap<string, IndexedDataset>;
}

export type ParseDatasetResult = { ok: true; file: DatasetFile } | { ok: false; diagnostic: Diagnostic };

function nameOf(input: unknown): string | undefined {
  if (typeof input !== 'object' || input === null) return undefined;
  const n = (input as { name?: unknown }).name;
  return typeof n === 'string' && n !== '' ? n : undefined;
}

/** Validates one dataset file's shape (docs/DATASETS.md §1). The first problem is reported as `dataset.invalid`. */
export function parseDatasetFile(input: unknown): ParseDatasetResult {
  const r = DatasetFileSchema.safeParse(input);
  if (r.success) return { ok: true, file: r.data };
  const issue = r.error.issues[0]!;
  const name = nameOf(input);
  const path = issue.path.map(String).join('.');
  return {
    ok: false,
    diagnostic: {
      severity: 'error',
      code: 'dataset.invalid',
      message: `${name ?? 'Dataset file'} is not a valid dataset${path ? ` at ${path}` : ''}: ${issue.message}`,
      ...(name === undefined ? {} : { sourceId: name }),
      path,
    },
  };
}

/** Units a dataset may declare (docs/DATASETS.md: normalise to kg and mm at import). */
const REQUIRED_UNITS: Record<string, string> = { mass: 'kg', length: 'mm' };

/**
 * Validates and indexes one dataset file by its group's natural key (keys.ts `DATASET_GROUPS`).
 * A file with a bad shape, an unregistered group, a missing key/value column or non-SI units is left out
 * (`dataset` undefined). A bad row (wrong length, unreadable key, duplicate key, non-numeric required value)
 * is left out with an error; a transcribed row without `verifiedBy` is kept with a warning.
 */
export function indexDataset(input: unknown): { dataset?: IndexedDataset; diagnostics: Diagnostic[] } {
  const parsed = parseDatasetFile(input);
  if (!parsed.ok) return { diagnostics: [parsed.diagnostic] };
  const f = parsed.file;
  const diag = (
    severity: Diagnostic['severity'],
    code: string,
    message: string,
    path?: string,
  ): Diagnostic => ({ severity, code, message, sourceId: f.name, ...(path === undefined ? {} : { path }) });

  const layout = groupLayout(f.name);
  if (!layout) {
    return {
      diagnostics: [
        diag('error', 'dataset.unknown-group', `${f.name}: no key layout is registered for group "${groupOf(f.name)}".`, 'name'),
      ],
    };
  }
  for (const [quantity, unit] of Object.entries(REQUIRED_UNITS)) {
    const declared = f.units[quantity];
    if (declared !== undefined && declared !== unit) {
      return {
        diagnostics: [
          diag(
            'error',
            'dataset.units',
            `${f.name} stores ${quantity} in "${declared}"; datasets are normalised to kg and mm.`,
            `units.${quantity}`,
          ),
        ],
      };
    }
  }
  const missing = [...layout.keys.map((k) => k.column), ...layout.values].filter((c) => !f.columns.includes(c));
  if (missing.length > 0) {
    return {
      diagnostics: [
        diag('error', 'dataset.missing-column', `${f.name} lacks column${missing.length === 1 ? '' : 's'} ${missing.join(', ')}.`, 'columns'),
      ],
    };
  }

  const diagnostics: Diagnostic[] = [];
  const rows = new Map<string, DatasetRow>();
  const keyIdx = layout.keys.map((k) => f.columns.indexOf(k.column));
  const metaSet = new Set<string>(META_COLUMNS);
  const verifiedIdx = f.columns.indexOf('verifiedBy');

  f.rows.forEach((cells, i) => {
    const path = `rows.${i}`;
    if (cells.length !== f.columns.length) {
      diagnostics.push(
        diag('error', 'dataset.row-length', `${f.name} row ${i} has ${cells.length} cells; expected ${f.columns.length}.`, path),
      );
      return;
    }
    const k = datasetKey(
      f.name,
      keyIdx.map((j) => cells[j]),
    );
    if (!k.ok) {
      diagnostics.push(diag('error', 'dataset.bad-key', `${f.name} row ${i}: ${k.reason}.`, path));
      return;
    }
    const prior = rows.get(k.key);
    if (prior) {
      diagnostics.push(
        diag('error', 'dataset.duplicate-key', `${f.name} row ${i} repeats key ${k.key} (first at row ${prior.index}).`, path),
      );
      return;
    }
    const values: Record<string, DatasetValue> = {};
    const meta: DatasetRow['meta'] = {};
    f.columns.forEach((c, j) => {
      const v = cells[j];
      if (v === null || v === '' || v === undefined) return;
      const value: DatasetValue = typeof v === 'number' ? v : String(v);
      if (metaSet.has(c)) meta[c as keyof DatasetRow['meta']] = String(value);
      else values[c] = value;
    });
    const badValue = layout.values.find((c) => typeof values[c] !== 'number');
    if (badValue !== undefined) {
      diagnostics.push(
        diag('error', 'dataset.bad-value', `${f.name} row ${k.key}: ${badValue} must be a number.`, path),
      );
      return;
    }
    if (f.kind === 'transcribed' && (verifiedIdx < 0 || !meta.verifiedBy)) {
      diagnostics.push(
        diag('warning', 'dataset.unverified-row', `${f.name} row ${k.key} is transcribed but has no verifiedBy.`, path),
      );
    }
    rows.set(k.key, { key: k.key, index: i, values, meta });
  });

  const dataset: IndexedDataset = {
    name: f.name,
    group: groupOf(f.name),
    version: f.version,
    kind: f.kind,
    source: f.source,
    ...(f.sourceUrl === undefined ? {} : { sourceUrl: f.sourceUrl }),
    ...(f.sourceRevision === undefined ? {} : { sourceRevision: f.sourceRevision }),
    ...(f.license === undefined ? {} : { license: f.license }),
    ...(f.note === undefined ? {} : { note: f.note }),
    columns: [...f.columns],
    rows,
  };
  return { dataset, diagnostics };
}

/**
 * Indexes several dataset files (docs/DATASETS.md §3). Files keep their input order; a second file with a
 * name already loaded is ignored with `dataset.duplicate-name`.
 */
export function buildDatasetIndex(files: readonly unknown[]): { index: DatasetIndex; diagnostics: Diagnostic[] } {
  const datasets = new Map<string, IndexedDataset>();
  const diagnostics: Diagnostic[] = [];
  for (const input of files) {
    const r = indexDataset(input);
    if (r.dataset) {
      const prior = datasets.get(r.dataset.name);
      if (prior) {
        diagnostics.push({
          severity: 'error',
          code: 'dataset.duplicate-name',
          message: `${r.dataset.name} ${r.dataset.version} ignored: ${prior.name} ${prior.version} is already loaded.`,
          sourceId: r.dataset.name,
        });
        continue;
      }
      datasets.set(r.dataset.name, r.dataset);
    }
    diagnostics.push(...r.diagnostics);
  }
  return { index: { datasets }, diagnostics };
}

/** Builds an index from already-indexed datasets (the registry's cache). */
export function indexOf(datasets: readonly IndexedDataset[]): DatasetIndex {
  return { datasets: new Map(datasets.map((d) => [d.name, d])) };
}

/** Name → version of every loaded dataset, sorted by name (snapshot `datasetVersions`, PDF footer). */
export function datasetVersions(index: DatasetIndex): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of [...index.datasets.keys()].sort()) out[name] = index.datasets.get(name)!.version;
  return out;
}
