// Data book columns as columns of the one grid (EditableTable): units, reading typed values, the built-in value beside a
// changed one. Values stay SI; the user's units are only shown.
import {
  QUANTITIES,
  parse,
  rowName,
  toDisplay,
  unitLabel,
  type Quantity,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { matchOption, type CellValue, type Column, type ParseResult } from '../components/table';
import type { BookScope } from './layers';
import type { BookColumn, BookRow, BookTable, BookValue } from './table';

const isQuantity = (k: BookColumn['kind']): k is Quantity => (QUANTITIES as readonly string[]).includes(k);

/** Six figures: the tables carry more than a weight sheet shows, and a value reads back as the one shown. */
export const figures = (v: number): string => String(Number(v.toPrecision(6)));

export function showValue(c: BookColumn, value: BookValue, units: UnitSystem): string {
  if (value === null) return c.blank ?? '—';
  if (c.show) return c.show(value);
  if (c.options) return c.options.find((o) => o.value === String(value))?.label ?? String(value);
  if (typeof value !== 'number' || c.kind === 'text') return String(value);
  return figures(isQuantity(c.kind) ? toDisplay(value, c.kind, units) : value);
}

export const unitOf = (c: BookColumn, units: UnitSystem): string | undefined =>
  isQuantity(c.kind) ? unitLabel(c.kind, units) : undefined;

/** Typed, pasted or imported text as the value a table keeps. Empty is `null`. */
export function readValue(c: BookColumn, text: string, units: UnitSystem): ParseResult {
  const s = text.trim();
  if (s === '' || s === '—' || s === c.blank) return { ok: true, value: null };
  if (c.read) return c.read(s);
  if (c.options) {
    const hit = matchOption(c.options, s);
    return hit
      ? { ok: true, value: hit.value }
      : { ok: false, message: t('table.error.option').replace('{text}', s) };
  }
  if (c.kind === 'text') return { ok: true, value: s };
  let v: number;
  if (isQuantity(c.kind)) {
    const r = parse(s, c.kind, units);
    if (!r.ok) return { ok: false, message: r.message };
    v = r.value;
  } else {
    v = Number(s.replace(/[\s\u00a0,]/g, ''));
    if (!Number.isFinite(v)) return { ok: false, message: t('dataBook.error.number', { text: s }) };
  }
  if (c.kind === 'count' && !Number.isInteger(v)) return { ok: false, message: t('dataBook.error.whole') };
  if (c.zero ? v < 0 : v <= 0)
    return { ok: false, message: t(c.zero ? 'dataBook.error.notNegative' : 'dataBook.error.above') };
  return { ok: true, value: v };
}

/** Whether a cell can be typed in: the name of a built-in row cannot, nor a rule the built-in table leaves out. */
export function canType(table: BookTable, c: BookColumn, row: BookRow, scope: BookScope): boolean {
  if (c.of) return false;
  if (row.draft) return true;
  if (c.key || c.ownRowsOnly) return row.added === scope;
  return table.add !== undefined || (row.builtin[c.id] ?? null) !== null;
}

export function gridColumns(
  table: BookTable,
  scope: BookScope,
  units: UnitSystem,
  draftError: (row: BookRow, column: string) => string | undefined,
): Column<BookRow>[] {
  return table.columns.map((c): Column<BookRow> => {
    const unit = unitOf(c, units);
    const value = (row: BookRow): CellValue => {
      const v = c.of ? c.of(row.cells) : (row.cells[c.id] ?? null);
      return v !== null && c.options ? String(v) : v;
    };
    return {
      id: c.id,
      header: c.header,
      ...(unit && { unit }),
      kind: c.of ? 'computed' : c.options ? 'select' : c.kind === 'text' ? 'text' : 'number',
      ...(c.description && { description: c.description }),
      ...(c.width && { width: c.width }),
      ...(c.options && { options: c.options }),
      get: value,
      format: (_v, row) => {
        const v = value(row);
        return showValue(c, c.key && typeof v === 'string' ? rowName(v) : (v as BookValue), units);
      },
      parse: (text) => readValue(c, text, units),
      validate: (_v, row) => draftError(row, c.id),
      ...(!c.of && {
        set: (row, v) => ({ ...row, cells: { ...row.cells, [c.id]: v as BookValue } }),
        editable: (row) => canType(table, c, row, scope),
        own: (row) => {
          if (row.draft) return undefined;
          const v = row.cells[c.id] ?? null;
          const was = row.builtin[c.id] ?? null;
          if (v === null || v === was) return undefined;
          return was === null ? {} : { was: showValue(c, was, units) };
        },
      }),
    };
  });
}
