// Tables of the data book over the datasets (ADR-0124): a list (one dataset row per table row), a grid (size by class,
// each cell a dataset row) and the materials. Nothing here holds a value; see `layers.ts`.
import { datasetKey, type DatasetValue, type ResolvedRow } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import {
  addDatasetRow,
  builtinRows,
  dropDatasetRow,
  layerOf,
  scopeRows,
  setDatasetValue,
  withLayer,
  type BookData,
  type BookScope,
} from './layers';
import { sizeNumber } from './pipeSizeText';
import type { BookChange, BookColumn, BookRow, BookTable, BookValue } from './table';

const cell = (v: DatasetValue | undefined): BookValue => (v === undefined || v === '' ? null : v);

const missing = (
  columns: readonly BookColumn[],
  cells: Readonly<Record<string, BookValue>>,
): BookChange | undefined => {
  const c = columns.find((x) => (x.key || x.required) && (cells[x.id] ?? null) === null);
  return c && { ok: false, column: c.id, message: t('dataBook.error.fill', { column: c.header }) };
};

/** `added` of a row without a built-in one: the scope that holds it, seen from `scope`. */
const addedIn = (data: BookData, scope: BookScope, dataset: string, key: string): BookScope =>
  scope === 'project' && !data.all.overrides.some((o) => o.dataset === dataset && o.key === key)
    ? 'project'
    : 'all';

export interface ListSpec {
  id: string;
  name: string;
  title: string;
  source: string;
  dataset: string;
  columns: readonly BookColumn[];
  /** Only these rows (a section series). */
  where?: (r: ResolvedRow) => boolean;
  /** Values a new row gets besides the typed ones (its series). */
  fixed?: Readonly<Record<string, DatasetValue>>;
  /** Fills in or rewrites typed cells before a new row is kept. */
  complete?: (cells: Readonly<Record<string, BookValue>>) => Record<string, BookValue>;
  fixedRows?: boolean;
  /** Text shown for a cell in place of the stored one (the item a single size belongs to). */
  names?: (r: ResolvedRow) => Readonly<Record<string, string>>;
  /** Name of a new row for a dataset whose rows have a name of their own; its columns are `ownRowsOnly`. */
  rowName?: (cells: Readonly<Record<string, BookValue>>) => string;
  /** Order of the rows by name; default: as in the file, then the user's own. */
  order?: (a: string, b: string) => number;
}

/** One dataset row per table row. The key columns are the dataset's own. */
export function listTable(spec: ListSpec): BookTable {
  const { dataset, columns } = spec;
  const keys = columns.filter((c) => c.key).map((c) => c.id);
  const isKey = (c: string) => keys.includes(c);
  const cellsOf = (r: ResolvedRow): Record<string, BookValue> => ({
    ...Object.fromEntries(columns.filter((c) => !c.of).map((c) => [c.id, cell(r.values[c.id])])),
    ...spec.names?.(r),
  });
  const toRow = (
    data: BookData,
    scope: BookScope,
    r: ResolvedRow,
    base: ResolvedRow | undefined,
  ): BookRow => ({
    id: r.key,
    cells: cellsOf(r),
    builtin: base ? cellsOf(base) : {},
    ...(base ? {} : { added: addedIn(data, scope, dataset, r.key) }),
  });
  const table: BookTable = {
    id: spec.id,
    name: spec.name,
    title: spec.title,
    source: spec.source,
    columns,
    rows: (data, scope) => {
      const base = builtinRows(data, dataset);
      return scopeRows(data, scope, dataset)
        .filter((r) => spec.where?.(r) ?? true)
        .sort((a, b) => spec.order?.(a.key, b.key) ?? 0)
        .map((r) => toRow(data, scope, r, base.get(r.key)));
    },
    set: (data, scope, row, column, value, newId) => {
      const col = columns.find((c) => c.id === column);
      if (!col || col.of) return { ok: true, data };
      if (!isKey(column)) {
        if (value === null && row.added && col.required) return missing([col], {})!;
        return {
          ok: true,
          data: setDatasetValue(data, scope, { dataset, key: row.id, column }, value, newId),
        };
      }
      // A new name for a row of the user's own: the row moves to the new key.
      if (row.added !== scope || !table.add) return { ok: true, data };
      return table.add(
        dropDatasetRow(data, scope, dataset, row.id),
        scope,
        { ...row.cells, [column]: value },
        newId,
      );
    },
    reset: (data, scope) => {
      const layer = layerOf(data, scope);
      const ids = new Set(table.rows(data, scope).map((r) => r.id));
      return withLayer(data, scope, {
        ...layer,
        overrides: layer.overrides.filter((o) => o.dataset !== dataset || !ids.has(o.key)),
      });
    },
  };
  if (spec.fixedRows) return table;
  table.add = (data, scope, typed, newId) => {
    const gap = missing(columns, typed);
    if (gap) return gap;
    const cells = spec.complete?.(typed) ?? typed;
    const k = datasetKey(dataset, spec.rowName ? [spec.rowName(cells)] : keys.map((c) => cells[c]));
    const first = keys[0] ?? columns.find((c) => c.required)!.id;
    if (!k.ok) return { ok: false, column: first, message: t('dataBook.error.name') };
    if (scopeRows(data, scope, dataset).some((r) => r.key === k.key))
      return { ok: false, column: first, message: t('dataBook.error.exists') };
    const values: Record<string, DatasetValue> = { ...spec.fixed };
    for (const [c, v] of Object.entries(cells))
      if (v !== null && !isKey(c) && !columns.find((x) => x.id === c)?.of) values[c] = v;
    return { ok: true, data: addDatasetRow(data, scope, dataset, k.key, values, newId) };
  };
  table.remove = (data, scope, row) => dropDatasetRow(data, scope, dataset, row.id);
  return table;
}

export interface GridSpec {
  id: string;
  name: string;
  title: string;
  source: string;
  dataset: string;
  /** Column that names the row. */
  size: BookColumn;
  /** Columns across: the key part and its header. */
  across: readonly { value: string; header: string }[];
  /** The dataset key of a cell. */
  key: (size: string, across: string) => readonly string[];
  /** Splits a dataset key into size and column, or `undefined` for a row of another grid. */
  split: (key: string) => { size: string; across: string } | undefined;
  /** Value column of the dataset. */
  value: string;
  kind: BookColumn['kind'];
}

/** Size down, class or schedule across; every cell is a row of the dataset. */
export function gridTable(spec: GridSpec): BookTable {
  const { dataset } = spec;
  const columns: BookColumn[] = [
    { ...spec.size, key: true },
    ...spec.across.map((a) => ({ id: a.value, header: a.header, kind: spec.kind, width: 132 })),
  ];
  const refOf = (size: string, across: string) => {
    const k = datasetKey(dataset, spec.key(size, across));
    return k.ok ? { dataset, key: k.key, column: spec.value } : undefined;
  };
  const table: BookTable = {
    id: spec.id,
    name: spec.name,
    title: spec.title,
    source: spec.source,
    columns,
    rows: (data, scope) => {
      const base = builtinRows(data, dataset);
      const out = new Map<string, { cells: Record<string, BookValue>; builtin: Record<string, BookValue> }>();
      const own = new Map<string, BookScope>();
      for (const r of scopeRows(data, scope, dataset)) {
        const at = spec.split(r.key);
        if (!at) continue;
        let row = out.get(at.size);
        if (!row) {
          row = { cells: Object.fromEntries(columns.map((c) => [c.id, null])), builtin: {} };
          row.cells[spec.size.id] = at.size;
          out.set(at.size, row);
        }
        row.cells[at.across] = cell(r.values[spec.value]);
        const b = base.get(r.key);
        if (b) row.builtin[at.across] = cell(b.values[spec.value]);
        else if (!own.has(at.size) || addedIn(data, scope, dataset, r.key) === 'all')
          own.set(at.size, addedIn(data, scope, dataset, r.key));
      }
      const built = [...out].filter(([, r]) => Object.keys(r.builtin).length > 0);
      const mine = [...out].filter(([, r]) => Object.keys(r.builtin).length === 0);
      return [...built.sort(([a], [b]) => sizeNumber(a) - sizeNumber(b)), ...mine].map(([id, r]) => {
        const added = Object.keys(r.builtin).length === 0;
        if (!added) r.builtin[spec.size.id] = id;
        return { id, ...r, ...(added ? { added: own.get(id)! } : {}) };
      });
    },
    set: (data, scope, row, column, value, newId) => {
      if (column === spec.size.id) {
        if (row.added !== scope) return { ok: true, data };
        return table.add!(table.remove!(data, scope, row), scope, { ...row.cells, [column]: value }, newId);
      }
      const ref = refOf(row.id, column);
      return ref
        ? { ok: true, data: setDatasetValue(data, scope, ref, value, newId) }
        : { ok: false, column, message: t('dataBook.error.name') };
    },
    add: (data, scope, cells, newId) => {
      const gap = missing(columns, cells);
      if (gap) return gap;
      const size = String(cells[spec.size.id]);
      const typed = spec.across.filter((a) => (cells[a.value] ?? null) !== null);
      const first = refOf(size, spec.across[0]!.value);
      const id = first && spec.split(first.key)?.size;
      if (!id) return { ok: false, column: spec.size.id, message: t('dataBook.error.name') };
      if (table.rows(data, scope).some((r) => r.id === id))
        return { ok: false, column: spec.size.id, message: t('dataBook.error.exists') };
      if (typed.length === 0)
        return { ok: false, column: spec.across[0]!.value, message: t('dataBook.error.oneValue') };
      let next = data;
      for (const a of typed)
        next = setDatasetValue(next, scope, refOf(size, a.value)!, cells[a.value]!, newId);
      return { ok: true, data: next };
    },
    remove: (data, scope, row) =>
      spec.across.reduce((d, a) => {
        const ref = refOf(row.id, a.value);
        return ref ? dropDatasetRow(d, scope, dataset, ref.key) : d;
      }, data),
    reset: (data, scope) => {
      const layer = layerOf(data, scope);
      return withLayer(data, scope, {
        ...layer,
        overrides: layer.overrides.filter((o) => o.dataset !== dataset || !spec.split(o.key)),
      });
    },
  };
  return table;
}
