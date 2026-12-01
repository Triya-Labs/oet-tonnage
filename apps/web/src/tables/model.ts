// Lookup-table editing rules (PRD §12.3, M4 item 3, ADR-0051). Pure: the editor component and the tests share
// them. Rows are the model's own `LookupTable` rows (ADR-0032 "rows are the model items"); they carry no id,
// so a WeakMap gives each row object a stable id that survives edits (an edited row inherits its id).
import {
  compilePart,
  lookupTableFromCsv,
  lookupTableValueNames,
  type LookupCsvResult,
  type LookupTable,
  type Part,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';

export type TableRow = LookupTable['rows'][number];
export type InputDef = Part['inputs'][number];

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

// ── row ids ───────────────────────────────────────────────────────────────────────────────────────

const rowIds = new WeakMap<TableRow, string>();
let nextRowId = 1;

/** A stable id for a row object, minted on first sight. */
export function rowId(row: TableRow): string {
  let id = rowIds.get(row);
  if (id === undefined) {
    id = `r${nextRowId++}`;
    rowIds.set(row, id);
  }
  return id;
}

/** `next` keeps `prev`'s id (an edit of the same row). Returns `next`. */
export function keepRowId(prev: TableRow, next: TableRow): TableRow {
  rowIds.set(next, rowId(prev));
  return next;
}

// ── table operations (each returns new objects) ────────────────────────────────────────────────────

/** Value names in column order: the table's own, in order of first use. */
export const valueNames = (table: Pick<LookupTable, 'rows'>): string[] => lookupTableValueNames(table);

/** A free table name: `table_1`, `table_2`, … */
export function freeTableName(tables: readonly LookupTable[], base = 'table'): string {
  const taken = new Set(tables.map((x) => x.name));
  for (let i = 1; ; i += 1) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

/**
 * A new table keyed on the first input no other table drives (a table drives its value names): one row at
 * that input's default, no values yet. Step mode, the common case for "by OD" standards (KERNEL §4).
 */
export function newTable(part: Pick<Part, 'inputs'>, tables: readonly LookupTable[]): LookupTable {
  const driven = new Set(tables.flatMap((x) => valueNames(x)));
  const key = part.inputs.find((i) => !driven.has(i.name)) ?? part.inputs[0];
  return {
    name: freeTableName(tables),
    keyInput: key?.name ?? 'key',
    mode: 'step',
    rows: [{ key: key?.default ?? 0, values: {} }],
  };
}

/** A new row after the last: key one step on (the last gap, else +1), no values. */
export function newRow(table: Pick<LookupTable, 'rows'>): TableRow {
  const keys = table.rows.map((r) => r.key).filter(Number.isFinite);
  const last = keys[keys.length - 1];
  const prev = keys[keys.length - 2];
  const step = last !== undefined && prev !== undefined && last > prev ? last - prev : 1;
  return { key: last === undefined ? 0 : last + step, values: {} };
}

/** Adds value column `name`, filled in every row with `fill` (the input's default). */
export function addValueColumn(table: LookupTable, name: string, fill: number): LookupTable {
  return {
    ...table,
    rows: table.rows.map((r) => keepRowId(r, { ...r, values: { ...r.values, [name]: fill } })),
  };
}

/** Removes value column `name` from every row. */
export function removeValueColumn(table: LookupTable, name: string): LookupTable {
  return {
    ...table,
    rows: table.rows.map((r) => {
      if (!(name in r.values)) return r;
      const { [name]: _drop, ...values } = r.values;
      return keepRowId(r, { ...r, values });
    }),
  };
}

/** Sets (or, with `null`, clears) one value of a row. */
export function setRowValue(row: TableRow, name: string, value: number | null): TableRow {
  if (value === null) {
    if (!(name in row.values)) return row;
    const { [name]: _drop, ...values } = row.values;
    return keepRowId(row, { ...row, values });
  }
  return keepRowId(row, { ...row, values: { ...row.values, [name]: value } });
}

export function isSorted(table: Pick<LookupTable, 'rows'>): boolean {
  return table.rows.every((r, i) => i === 0 || r.key > table.rows[i - 1]!.key);
}

/** Rows ascending by key (stable for equal keys); the same object when already sorted. */
export function sortRows(table: LookupTable): LookupTable {
  if (isSorted(table)) return table;
  return { ...table, rows: [...table.rows].sort((a, b) => a.key - b.key) };
}

/** Keys that appear more than once. */
export function duplicateKeys(table: Pick<LookupTable, 'rows'>): Set<number> {
  const seen = new Set<number>();
  const dup = new Set<number>();
  for (const r of table.rows) (seen.has(r.key) ? dup : seen).add(r.key);
  return dup;
}

// ── problems shown on the editor ───────────────────────────────────────────────────────────────────

export interface TableProblems {
  /** On the name field. */
  name?: string;
  /** On the key input field. */
  keyInput?: string;
  /** Per value name (a column): e.g. not an input. */
  columns: Record<string, string>;
  /** About the whole table: conflicts, cycles, no rows. */
  table: string[];
}

const emptyProblems = (): TableProblems => ({ columns: {}, table: [] });

/**
 * Problems per table index: the editor's own checks (name, rows, duplicate keys) plus the kernel's
 * (`compilePart`: key and values must be inputs, unique names, no conflicts or cycles; KERNEL §15.1).
 */
export function tableProblems(part: Part, tables: readonly LookupTable[]): TableProblems[] {
  const out = tables.map(emptyProblems);
  tables.forEach((table, i) => {
    const p = out[i]!;
    if (!IDENTIFIER.test(table.name)) p.name = t('tables.error.name');
    if (table.rows.length === 0) p.table.push(t('tables.error.noRows'));
    if (duplicateKeys(table).size > 0) p.table.push(t('tables.error.duplicateKeys'));
    if (valueNames(table).includes(table.keyInput)) p.columns[table.keyInput] = t('tables.error.ownKey');
  });
  const compiled = compilePart({ ...part, tables: [...tables] });
  for (const issue of compiled.issues) {
    const m = /^tables\.(\d+)(?:\.(name|keyInput)|\.rows\.\d+\.values\.([A-Za-z0-9_]+))?$/.exec(issue.path);
    if (!m) continue;
    const p = out[Number(m[1])];
    if (!p) continue;
    const message = stripPartPrefix(issue.message);
    if (m[2] === 'name') p.name ??= message;
    else if (m[2] === 'keyInput') p.keyInput ??= message;
    else if (m[3] !== undefined) p.columns[m[3]] ??= message;
    else if (!p.table.includes(message)) p.table.push(message);
  }
  return out;
}

/** `Part "Saddle": table …` → `Table …` (the editor already names the part). */
function stripPartPrefix(message: string): string {
  const s = message.replace(/^Part "[^"]*": /, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const hasProblems = (p: TableProblems): boolean =>
  p.name !== undefined || p.keyInput !== undefined || Object.keys(p.columns).length > 0 || p.table.length > 0;

/** Tables as saved: rows sorted by key (the schema wants them ascending; ADR-0051). */
export function tablesForSave(tables: readonly LookupTable[]): LookupTable[] {
  return tables.map(sortRows);
}

// ── CSV import ────────────────────────────────────────────────────────────────────────────────────

export interface CsvMapping {
  keyColumn: number;
  keyInput: string;
  /** Per column index: input name it fills, or null to skip (the key column's entry is ignored). */
  columns: (string | null)[];
  mode: LookupTable['mode'];
}

/** Header cell → bare name: drops a trailing unit in brackets (as the kernel does), trims. */
const bare = (header: string) =>
  header
    .trim()
    .replace(/\s*[([][^()[\]]*[)\]]\s*$/, '')
    .trim()
    .toLowerCase();

/**
 * The starting column mapping for a CSV file: the key column is the one whose header names the current
 * key input (else the first); every other column fills the input its header names, ignoring case and a
 * unit suffix, or is skipped. Unmatched columns are left for the user to map.
 */
export function guessMapping(
  headers: readonly string[],
  inputs: readonly InputDef[],
  current: Pick<LookupTable, 'keyInput' | 'mode'> | undefined,
): CsvMapping {
  const byName = new Map(inputs.map((i) => [i.name.toLowerCase(), i.name]));
  const names = headers.map(bare);
  let keyColumn = current ? names.indexOf(current.keyInput.toLowerCase()) : -1;
  if (keyColumn < 0) keyColumn = 0;
  const keyInput = current?.keyInput ?? byName.get(names[keyColumn] ?? '') ?? inputs[0]?.name ?? '';
  const used = new Set([keyInput]);
  const columns = names.map((n, i) => {
    if (i === keyColumn) return null;
    const input = byName.get(n);
    if (input === undefined || used.has(input)) return null;
    used.add(input);
    return input;
  });
  return { keyColumn, keyInput, columns, mode: current?.mode ?? 'step' };
}

/** Header cells of CSV text (first record), for the mapping step. */
export function csvHeaders(result: Pick<LookupCsvResult, 'columns'>): string[] {
  return result.columns.map((c) => c.header);
}

/** Reads `text` with `mapping` through the kernel (one parser for the editor and packs, KERNEL §15.7). */
export function importCsv(text: string, name: string, mapping: CsvMapping | undefined): LookupCsvResult {
  return lookupTableFromCsv(
    text,
    mapping
      ? {
          name,
          mode: mapping.mode,
          keyColumn: mapping.keyColumn,
          keyInput: mapping.keyInput,
          columns: mapping.columns,
        }
      : { name, mode: 'step' },
  );
}

/** Replaces the rows (and key/mode) of `table` with an imported table, keeping its name. */
export function replaceRows(table: LookupTable, imported: LookupTable): LookupTable {
  return { ...table, keyInput: imported.keyInput, mode: imported.mode, rows: imported.rows };
}

// ── saving ────────────────────────────────────────────────────────────────────────────────────────

/** `1.2.3` → `1.2.4` (pre-release and build dropped); anything else gets `.1` appended. */
export function bumpPatch(version: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : `${version}.1`;
}

/** The part with its edited tables (rows sorted), new version and the target scope. */
export function partWithTables(
  part: Part,
  tables: readonly LookupTable[],
  version: string,
  scope: 'library' | 'project',
): Part {
  const sorted = tablesForSave(tables);
  const { tables: _old, ...rest } = part;
  return { ...rest, version, scope, ...(sorted.length ? { tables: sorted } : {}) };
}
