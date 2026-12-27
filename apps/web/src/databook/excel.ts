// The data book as an Excel workbook and back (ADR-0125): one sheet per table, laid out as on the screen, in the user's
// units. Reading compares with what the data book holds and says what would change; nothing is kept until the user agrees.
// A sheet is told by the name in its first cell, else by its sheet name; a column by its head, with the unit in brackets.
import { toDisplay, type UnitSystem } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import type { Cell, Sheet } from '../reports/xlsx/writer';
import type { ReadCell, ReadSheet } from '../reports/xlsx/reader';
import { canType, figures, readValue, showValue, unitOf } from './gridColumns';
import type { BookData, BookScope } from './layers';
import {
  changedCells,
  type BookChapter,
  type BookColumn,
  type BookRow,
  type BookTable,
  type BookValue,
} from './table';

/** Columns that name a row: its size or name, or for a material what makes it that material. */
const naming = (table: BookTable): readonly BookColumn[] => {
  const keys = table.columns.filter((c) => c.key);
  return keys.length > 0 ? keys : table.columns.filter((c) => c.required && c.ownRowsOnly);
};

/** `Flanges: Weld neck, Texas Flange`; the first cell of a sheet. */
export const sheetTitle = (chapter: BookChapter, table: BookTable): string =>
  `${t(chapter.name)}: ${table.name}`;

/** Text in the sheet, or a number? Names, picked words and sizes such as 1-1/2" are text. */
const isText = (c: BookColumn): boolean =>
  c.kind === 'text' || c.options !== undefined || c.show !== undefined || c.read !== undefined;

function sheetOf(
  chapter: BookChapter,
  table: BookTable,
  data: BookData,
  scope: BookScope,
  units: UnitSystem,
  rows: readonly BookRow[],
): Sheet {
  const own = table.company !== undefined && table.company.state(data, scope) !== 'general';
  const cellOf = (row: BookRow, c: BookColumn, mine: ReadonlySet<string>): Cell => {
    const v = c.of ? c.of(row.cells) : (row.cells[c.id] ?? null);
    const style = mine.has(c.id) ? ({ style: 'own' } as const) : {};
    if (v === null) return c.blank ?? null;
    if (typeof v !== 'number' || isText(c)) return { v: showValue(c, v, units), ...style };
    const shown = unitOf(c, units) === undefined ? v : toDisplay(v, c.kind as never, units);
    return { v: Number(figures(shown)), decimals: 'general', ...style };
  };
  return {
    name: table.name,
    rows: [
      [{ v: sheetTitle(chapter, table), style: 'title' }],
      [table.source],
      [t(own ? 'dataBook.excel.ownTable' : 'dataBook.excel.howTo')],
      [],
      table.columns.map((c) => {
        const unit = unitOf(c, units);
        return { v: unit ? `${c.header} (${unit})` : c.header, style: isText(c) ? 'head' : 'headRight' };
      }),
      ...rows.map((row) => {
        const mine = new Set(changedCells(row));
        return table.columns.map((c) => cellOf(row, c, mine));
      }),
    ],
    freezeRows: 5,
    widths: table.columns.map((c) => Math.max(12, Math.round((c.width ?? 120) / 7))),
    textColumns: table.columns.flatMap((c, i) => (isText(c) ? [i] : [])),
  };
}

export type ExcelChoice = { tableId: string } | 'all' | 'mine';

/** Sheets for one table, all of them, or only the user's changes (company tables whole, other tables the changed rows). */
export function bookSheets(
  chapters: readonly BookChapter[],
  data: BookData,
  scope: BookScope,
  units: UnitSystem,
  choice: ExcelChoice,
): Sheet[] {
  const out: Sheet[] = [];
  for (const chapter of chapters)
    for (const table of chapter.tables) {
      if (typeof choice === 'object' ? choice.tableId !== table.id : table.prices) continue;
      const all = table.rows(data, scope);
      const whole = table.company !== undefined && table.company.state(data, scope) !== 'general';
      const rows = choice === 'mine' && !whole ? all.filter((r) => changedCells(r).length > 0) : all;
      if (choice === 'mine' && rows.length === 0) continue;
      out.push(sheetOf(chapter, table, data, scope, units, rows));
    }
  return out;
}

/** One line of the review. Texts are in the user's units. */
export interface ExcelLine {
  id: string;
  table: string;
  row: string;
  column: string;
  now: string;
  file: string;
  /** Why the cell could not be used, with its place in the sheet; or `new row`. */
  note?: string;
  problem?: true;
}

export interface ExcelReview {
  lines: ExcelLine[];
  changed: number;
  added: number;
  problems: number;
  /** Tables that become the user's own, whole. */
  company: { name: string; rows: number }[];
  /** Sheets that are not a table of the data book. */
  unknown: string[];
  /** Tables found. */
  found: number;
  /** The data book with the file taken over. */
  next: BookData;
}

const plain = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
const textOf = (c: ReadCell | undefined): string =>
  c === null || c === undefined ? '' : typeof c === 'object' ? String(c.date) : String(c).trim();

interface Head {
  row: number;
  /** Column id → place in the sheet and the unit its head names. */
  at: Map<string, { col: number; unit: string }>;
}

/** The first row that names the row and at least one more column of the table. */
function headOf(table: BookTable, rows: readonly (readonly ReadCell[])[]): Head | undefined {
  const names = new Map(table.columns.map((c) => [plain(c.header), c]));
  for (let row = 0; row < Math.min(rows.length, 40); row++) {
    const at: Head['at'] = new Map();
    rows[row]!.forEach((cell, col) => {
      if (typeof cell !== 'string') return;
      const full = names.get(plain(cell));
      const parts = /^(.*)\(([^()]*)\)\s*$/s.exec(cell);
      const c = full ?? (parts ? names.get(plain(parts[1]!)) : undefined);
      if (c && !at.has(c.id)) at.set(c.id, { col, unit: full ? '' : parts![2]!.trim() });
    });
    if (at.size > naming(table).length && naming(table).every((c) => at.has(c.id))) return { row, at };
  }
  return undefined;
}

const letters = (col: number): string =>
  (col >= 26 ? letters(Math.floor(col / 26) - 1) : '') + String.fromCharCode(65 + (col % 26));

type Read = { ok: true; value: BookValue } | { ok: false; message: string };

function readCell(c: BookColumn, cell: ReadCell | undefined, unit: string, units: UnitSystem): Read {
  if (cell === null || cell === undefined) return { ok: true, value: null };
  if (typeof cell === 'object') return { ok: false, message: t('dataBook.excel.error.date') };
  const text = typeof cell === 'number' && unit !== '' ? `${cell} ${unit}` : String(cell);
  const r = readValue(c, text, units);
  return r.ok ? { ok: true, value: r.value as BookValue } : r;
}

/** What a workbook would change, and the data book after it. `current` is used for a single sheet without a name. */
export function readBook(
  sheets: readonly ReadSheet[],
  chapters: readonly BookChapter[],
  data: BookData,
  scope: BookScope,
  units: UnitSystem,
  newId: () => string,
  current?: BookTable,
): ExcelReview {
  const review: ExcelReview = {
    lines: [],
    changed: 0,
    added: 0,
    problems: 0,
    company: [],
    unknown: [],
    found: 0,
    next: data,
  };
  const byTitle = new Map<string, BookTable>();
  for (const c of chapters)
    for (const x of c.tables) {
      byTitle.set(plain(sheetTitle(c, x)), x);
      byTitle.set(plain(x.name.replace(/[[\]:*?/\\]/g, '-')).slice(0, 31), x);
    }
  const filled = sheets.filter((s) => s.rows.some((r) => r.some((c) => c !== null)));
  for (const sheet of filled) {
    const table =
      byTitle.get(plain(textOf(sheet.rows[0]?.[0]))) ??
      byTitle.get(plain(sheet.name)) ??
      (filled.length === 1 ? current : undefined);
    const head = table && headOf(table, sheet.rows);
    if (!table || !head) {
      review.unknown.push(sheet.name);
      continue;
    }
    review.found += 1;
    readSheet(review, sheet, table, head, scope, units, newId);
  }
  // What could not be used comes first.
  review.lines.sort((a, b) => Number(b.problem ?? false) - Number(a.problem ?? false));
  return review;
}

function readSheet(
  review: ExcelReview,
  sheet: ReadSheet,
  table: BookTable,
  head: Head,
  scope: BookScope,
  units: UnitSystem,
  newId: () => string,
): void {
  const names = naming(table);
  const nameOf = (cells: Readonly<Record<string, BookValue>>) =>
    names.map((c) => showValue(c, cells[c.id] ?? null, units)).join(', ');
  const line = (l: Omit<ExcelLine, 'id' | 'table'>) =>
    review.lines.push({ id: String(review.lines.length), table: table.name, ...l });
  const problem = (
    row: string,
    column: string,
    file: string,
    message: string,
    row0: number,
    col?: number,
  ) => {
    review.problems += 1;
    const place = col === undefined ? String(row0 + 1) : `${letters(col)}${row0 + 1}`;
    line({ row, column, now: '', file, note: `${place}: ${message}`, problem: true });
  };

  const before = table.rows(review.next, scope);
  const known = new Map(before.map((r) => [plain(nameOf(r.cells)), r]));
  const columns = table.columns.filter((c) => !c.of && head.at.has(c.id));

  /** Cells of each sheet row; a cell that cannot be read is reported and left out. */
  const read: { at: number; cells: Record<string, BookValue>; name: string }[] = [];
  const seen = new Set<string>();
  for (let at = head.row + 1; at < sheet.rows.length; at++) {
    const raw = sheet.rows[at]!;
    if (columns.every((c) => (raw[head.at.get(c.id)!.col] ?? null) === null)) continue;
    const cells: Record<string, BookValue> = {};
    const bad: { c: BookColumn; col: number; message: string }[] = [];
    for (const c of columns) {
      const { col, unit } = head.at.get(c.id)!;
      const r = readCell(c, raw[col], unit, units);
      if (r.ok) cells[c.id] = r.value;
      else bad.push({ c, col, message: r.message });
    }
    const name = nameOf(cells);
    // A cell that cannot be read but still says what the table shows (a built-in name not on the list) is no change.
    const there = known.get(plain(name));
    const untouched = (c: BookColumn, col: number) =>
      there !== undefined && textOf(raw[col]) === showValue(c, there.cells[c.id] ?? null, units);
    for (const b of bad.filter((x) => !untouched(x.c, x.col)))
      problem(name, b.c.header, textOf(raw[b.col]), b.message, at, b.col);
    if (bad.some((b) => names.includes(b.c))) continue;
    if (seen.has(plain(name))) {
      problem(name, '', '', t('dataBook.excel.error.twice'), at);
      continue;
    }
    seen.add(plain(name));
    read.push({ at, cells, name });
  }

  // A support table is taken over whole when the sheet says so, or has size steps the general table does not.
  if (table.company && read.length > 0) {
    const state = table.company.state(review.next, scope);
    const saysOwn = sheet.rows
      .slice(0, head.row)
      .some((r) => plain(textOf(r[0])) === plain(t('dataBook.excel.ownTable')));
    if (saysOwn || read.some((r) => !known.has(plain(r.name)))) {
      const { data: next, refused } = table.company.fill(
        review.next,
        scope,
        read.map((r) => r.cells),
        newId,
      );
      for (const r of refused) problem(read[r.row]!.name, '', '', r.message, read[r.row]!.at);
      const after = table.rows(next, scope);
      const print = (rows: readonly BookRow[]) =>
        rows
          .map((r) => table.columns.map((c) => showValue(c, r.cells[c.id] ?? null, units)).join('|'))
          .join('\n');
      if (state === 'general' || print(after) !== print(before)) {
        review.company.push({ name: table.name, rows: after.length });
        review.next = next;
        for (const r of after) {
          const old = known.get(plain(nameOf(r.cells)));
          for (const c of table.columns) {
            const file = showValue(c, r.cells[c.id] ?? null, units);
            const now = old ? showValue(c, old.cells[c.id] ?? null, units) : '';
            if (names.includes(c) || file === now || (!old && r.cells[c.id] === null)) continue;
            line({
              row: nameOf(r.cells),
              column: c.header,
              now,
              file,
              ...(old ? {} : { note: t('dataBook.excel.newRow') }),
            });
          }
        }
      }
      return;
    }
  }

  for (const r of read) {
    const row = known.get(plain(r.name));
    if (!row) {
      if (!table.add || !(table.canAdd?.(review.next, scope) ?? true)) {
        problem(r.name, '', '', t('dataBook.excel.error.noRow'), r.at);
        continue;
      }
      const added = table.add(review.next, scope, r.cells, newId);
      if (!added.ok) {
        const col = added.column === undefined ? undefined : head.at.get(added.column)?.col;
        const header = table.columns.find((c) => c.id === added.column)?.header ?? '';
        problem(r.name, header, '', added.message, r.at, col);
        continue;
      }
      review.next = added.data;
      review.added += 1;
      for (const c of columns)
        if (!names.includes(c) && r.cells[c.id] !== null && r.cells[c.id] !== undefined)
          line({
            row: r.name,
            column: c.header,
            now: '',
            file: showValue(c, r.cells[c.id]!, units),
            note: t('dataBook.excel.newRow'),
          });
      continue;
    }
    for (const c of columns) {
      const value = r.cells[c.id] ?? null;
      if (names.includes(c) || value === null) continue;
      const file = showValue(c, value, units);
      const now = showValue(c, row.cells[c.id] ?? null, units);
      // A value as it is shown is no change: the sheet carries six figures.
      if (file === now) continue;
      const { col } = head.at.get(c.id)!;
      if (!canType(table, c, row, scope)) {
        problem(r.name, c.header, file, t('dataBook.excel.error.fixed'), r.at, col);
        continue;
      }
      const set = table.set(review.next, scope, row, c.id, value, newId);
      if (!set.ok) {
        problem(r.name, c.header, file, set.message, r.at, col);
        continue;
      }
      review.next = set.data;
      review.changed += 1;
      line({ row: r.name, column: c.header, now, file });
    }
  }
}
