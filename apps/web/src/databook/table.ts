// What a table of the data book is (ADR-0124): columns, rows and how a typed value is kept. The page, the Excel file and
// the tests use this one interface; where a value lives (a dataset row, a support size) stays behind it. Values are SI.
import type { Quantity } from '@oet/tonnage-core';
import type { StringKey } from '../app/i18n';
import type { SelectOption } from '../components/table';
import type { BookData, BookScope } from './layers';

export type BookValue = string | number | null;

export interface BookColumn {
  id: string;
  header: string;
  /** Physical quantity (converted for display); `number`, `count` and `percent` are plain numbers. */
  kind: Quantity | 'number' | 'count' | 'percent' | 'text';
  description?: string;
  width?: number;
  /** Names the row: typed only in a row of the user's own. */
  key?: boolean;
  /** Typed only in a row of the user's own, but not part of its name. */
  ownRowsOnly?: boolean;
  /** A key that may stay empty (a rate for any grade). */
  optional?: boolean;
  /** A new row is kept once it has these. */
  required?: boolean;
  options?: readonly SelectOption[];
  /** Reads typed text (a pipe size); default by `kind`. */
  read?: (text: string) => { ok: true; value: BookValue } | { ok: false; message: string };
  show?: (value: BookValue) => string;
  /** 0 is allowed; otherwise a number must be more than 0. */
  zero?: boolean;
  /** Shown for an empty cell in place of the dash. */
  blank?: string;
  /** Read from the other cells (kg per metre of a pipe). */
  of?: (cells: Readonly<Record<string, BookValue>>) => BookValue;
}

export interface BookRow {
  /** Stable while its name does not change. */
  id: string;
  cells: Readonly<Record<string, BookValue>>;
  /** The built-in value of each cell that has one; empty for a row of the user's own. */
  builtin: Readonly<Record<string, BookValue>>;
  /** The row is the user's own, kept for this scope. `other`: added for all projects, seen from a project. */
  added?: BookScope;
  /** Being typed: not kept yet. */
  draft?: true;
}

export type BookChange = { ok: true; data: BookData } | { ok: false; column?: string; message: string };

export interface BookTable {
  id: string;
  /** Name in the list. */
  name: string;
  title: string;
  /** Where the built-in values come from, and what the table is for. */
  source: string;
  columns: readonly BookColumn[];
  rows: (data: BookData, scope: BookScope) => BookRow[];
  /** `null` puts the built-in value back, or clears a value of the user's own. */
  set: (
    data: BookData,
    scope: BookScope,
    row: BookRow,
    column: string,
    value: BookValue,
    newId: () => string,
  ) => BookChange;
  /** Absent: the table has a fixed set of rows. */
  add?: (
    data: BookData,
    scope: BookScope,
    cells: Readonly<Record<string, BookValue>>,
    newId: () => string,
  ) => BookChange;
  /** Whether rows can be added now (a support table only when it is a company table). */
  canAdd?: (data: BookData, scope: BookScope) => boolean;
  /** Deletes a row of the user's own. */
  remove?: (data: BookData, scope: BookScope, row: BookRow) => BookData;
  /** Drops every change of the scope's own layer. */
  reset: (data: BookData, scope: BookScope) => BookData;
  /** Kept in each project: "all my projects" are the values a new project starts with (ADR-0127). */
  starting?: true;
  /** Holds prices: saved to Excel only when asked for by name. */
  prices?: true;
  /** Support tables: general sizes or a company table. */
  company?: CompanyTable;
}

export interface CompanyTable {
  /** `general`: Tonnage's sizes, some changed; `own`: this scope has its own table; `all`: the one for all projects. */
  state: (data: BookData, scope: BookScope) => 'general' | 'own' | 'all';
  /** Name of the company standard file whose sizes stand in place of the general ones. */
  standard: (data: BookData, scope: BookScope) => string | undefined;
  start: (data: BookData, scope: BookScope, from: 'copy' | 'blank', newId: () => string) => BookData;
  /** The whole table from rows of cells (an Excel sheet), in any order. Rows it cannot take are named. */
  fill: (
    data: BookData,
    scope: BookScope,
    rows: readonly Readonly<Record<string, BookValue>>[],
    newId: () => string,
  ) => { data: BookData; refused: { row: number; message: string }[] };
  /** The project's sizes moved to all projects. */
  share: (data: BookData, newId: () => string) => BookData;
}

export interface BookChapter {
  id: string;
  name: StringKey;
  tables: readonly BookTable[];
}

/** Cells whose value is not the built-in one, or has no built-in one. */
export const changedCells = (row: BookRow): string[] =>
  row.draft
    ? []
    : Object.keys(row.cells).filter(
        (c) => row.cells[c] !== null && row.cells[c] !== (row.builtin[c] ?? null),
      );

/** The values of one table that were changed for the project, moved to all projects. */
export function shareTable(table: BookTable, data: BookData, newId: () => string): BookData {
  if (table.company) return table.company.share(data, newId);
  const under = new Map(table.rows(data, 'all').map((r) => [r.id, r]));
  let out = data;
  const keep = (r: BookChange) => {
    if (r.ok) out = r.data;
  };
  for (const row of table.rows(data, 'project')) {
    const all = under.get(row.id);
    if (!all) {
      if (table.add) keep(table.add(out, 'all', row.cells, newId));
      continue;
    }
    for (const c of Object.keys(row.cells))
      if (row.cells[c] !== all.cells[c]) keep(table.set(out, 'all', all, c, row.cells[c] ?? null, newId));
  }
  return table.reset(out, 'project');
}
