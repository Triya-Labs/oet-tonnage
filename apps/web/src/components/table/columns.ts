// Column definitions for EditableTable (docs/UI-DESIGN.md §4, ADR-0030). A column says how to read a
// cell from a row, how to show it, how to turn typed or pasted text back into a value, and how to
// write that value into a new row. The table never knows what a row is; tabs (Nozzles, Elements, …)
// build their columns from these helpers. Number columns parse and display through core `units/`,
// so the UI never converts units itself.

import {
  display,
  parse as parseQuantity,
  unitLabel,
  type Quantity,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t } from '../../app/i18n';
import { tf } from './text';

/**
 * A button inside a cell that opens something about its row (ADR-0089: the thickness helper). It shows on row
 * hover and on the active row, always when `active`; Alt+Enter on the cell does the same. Not part of the cell's
 * value: editing, copy and paste ignore it.
 */
export interface CellAction<R> {
  /** Accessible name and tooltip, already translated. */
  label: string;
  /** Whether the row offers the action (hidden otherwise). Default: always. */
  available?: (row: R) => boolean;
  /** The row already carries what the action produces; the button stays visible and is marked. */
  active?: (row: R) => boolean;
  /** Accessible name and tooltip of an active button (e.g. "… (from helper)"); default `label`. */
  activeLabel?: string;
  run: (row: R) => void;
  /** Picture on the button; default the calculator. */
  icon?: 'calculator' | 'open';
}

/** What a cell holds. Rows keep richer shapes; columns project them to one of these. */
export type CellValue = string | number | boolean | null;

export type ParseResult = { ok: true; value: CellValue } | { ok: false; message: string };

export interface SelectOption {
  value: string;
  label: string;
  /** Extra words that match on type-ahead and on paste (e.g. `6"` and `150 mm` for NPS 6). */
  aliases?: readonly string[];
  /** Shown beside the label in the list (a weight per metre); not part of the value. */
  detail?: string;
}

export type ColumnKind = 'text' | 'number' | 'select' | 'checkbox' | 'computed';

export interface Column<R> {
  /** Stable id; also the key in paste mappings. */
  id: string;
  /** Header text, already translated. */
  header: string;
  /** Unit shown under the header (`mm`, `kg`); numbers in the column are in this unit. */
  unit?: string;
  kind: ColumnKind;
  /** Header tooltip: what the column means and where its default comes from. */
  description?: string;
  /** Column width in px; the table scrolls horizontally inside its own box when they add up. */
  width?: number;
  /** Numbers are right-aligned; everything else starts. Derived from `kind` when absent. */
  align?: 'start' | 'end';
  get: (row: R) => CellValue;
  /** Writes a value into a copy of the row. Absent → the column is read-only (computed). */
  set?: (row: R, value: CellValue) => R;
  /** Display text. Defaults to `String(value)`, `—` for null. */
  format?: (value: CellValue, row: R) => string;
  /** Typed or pasted text → value. Defaults to the text itself (empty → null). */
  parse?: (text: string, row: R) => ParseResult;
  /**
   * How a pasted block's cells of this column are read, from all of them and the pasted header (e.g. a size column
   * in DN). Absent → `parse`, cell by cell.
   */
  readPasted?: (
    texts: readonly string[],
    header: string | undefined,
  ) => (text: string, row: R) => ParseResult;
  /**
   * The row with this column's value open, for a pasted cell that could not be read. Absent → the row keeps its
   * previous (or default) value. Used where a wrong value would give a wrong weight (ADR-0118).
   */
  unread?: (row: R) => R;
  /** A pasted new row whose block has no such column starts with the value open (`unread`), not with the default. */
  openOnPaste?: boolean;
  /** Message to show when the stored value is not acceptable; `undefined` when it is. */
  validate?: (value: CellValue, row: R, rows: readonly R[]) => string | undefined;
  /** Select options; the editor is a type-ahead list. */
  options?: readonly SelectOption[];
  /** Text columns: values to pick from while typing. Other text stays allowed. */
  suggestions?: readonly SelectOption[];
  /** A short sign after the value (`*` for a preliminary thickness) and what it means. Not part of the value. */
  mark?: (row: R) => { sign: string; label: string } | undefined;
  /** Basis tooltip: how a number the user did not type was obtained (PRD §4 principle 4). */
  basis?: (row: R) => string | undefined;
  /** Other headings that mean this column, when a list of `aliases` cannot name them all: lower case, no signs. */
  headerPattern?: RegExp;
  /** A pasted block without headings is laid over the columns from left to right; this one is left out of that. */
  byHeadingOnly?: boolean;
  /** Other header spellings recognised when a pasted block has a header row. */
  aliases?: readonly string[];
  /** A button in the cell (see `CellAction`). */
  action?: CellAction<R>;
  /** Rows whose cell can be typed in; absent → every row, when the column has `set`. */
  editable?: (row: R) => boolean;
  /**
   * The value is the user's own, not the built-in one (the data book, ADR-0124): set in the accent. With `was`, the
   * built-in value is shown beside it as a button that puts it back; emptying the cell does the same (`set(row, null)`).
   */
  own?: (row: R) => { was?: string } | undefined;
  /** Whether the column says anything about this kind of row. A column no row uses is left out (ADR-0147). */
  used?: (row: R) => boolean;
  /** Left out while it is empty in every row, even where a row could use it. */
  optional?: boolean;
  /** For `optional`: what counts as empty when that is not a blank or an unticked box (a usual material). */
  empty?: (row: R) => boolean;
  /** Stays at the right edge while a wide table scrolls under it: the weight and the material. */
  pinned?: boolean;
}

export const EMPTY_TEXT = '—';

export function isEditable<R>(column: Column<R>, row?: R): boolean {
  if (column.set === undefined || column.kind === 'computed') return false;
  return row === undefined || (column.editable?.(row) ?? true);
}

export function columnAlign<R>(column: Column<R>): 'start' | 'end' {
  return column.align ?? (column.kind === 'number' || column.kind === 'computed' ? 'end' : 'start');
}

export function formatCell<R>(column: Column<R>, row: R): string {
  const value = column.get(row);
  if (column.format) return column.format(value, row);
  if (value === null || value === '') return column.kind === 'text' ? '' : EMPTY_TEXT;
  if (column.kind === 'checkbox') return value ? t('table.yes') : t('table.no');
  if (column.kind === 'select') {
    return column.options?.find((o) => o.value === value)?.label ?? String(value);
  }
  return String(value);
}

/** Text the editor starts with: the display text, but blank instead of the `—` placeholder. */
export function editText<R>(column: Column<R>, row: R): string {
  const text = formatCell(column, row);
  return text === EMPTY_TEXT ? '' : text;
}

export function parseCell<R>(column: Column<R>, text: string, row: R): ParseResult {
  if (column.parse) return column.parse(text, row);
  if (column.kind === 'checkbox') return parseBoolean(text);
  if (column.kind === 'select') return parseOption(column.options ?? [], text);
  const trimmed = text.trim();
  return { ok: true, value: trimmed === '' ? null : trimmed };
}

/** Required-ness and the column's own rule, as one message (or undefined). */
export function validateCell<R>(column: Column<R>, row: R, rows: readonly R[]): string | undefined {
  if (!isEditable(column, row)) return undefined;
  return column.validate?.(column.get(row), row, rows);
}

/** Says how the columns of a table share its width, by column id: `used`, `optional`, `pinned`. */
export function layOut<R>(
  columns: readonly Column<R>[],
  rule: {
    used?: Readonly<Record<string, (row: R) => boolean>>;
    optional?: readonly string[];
    pinned?: readonly string[];
  },
): Column<R>[] {
  return columns.map((c) => {
    const used = rule.used?.[c.id];
    return {
      ...c,
      ...(used && { used }),
      ...(rule.optional?.includes(c.id) && { optional: true }),
      ...(rule.pinned?.includes(c.id) && { pinned: true }),
    };
  });
}

// ── parsing helpers ────────────────────────────────────────────────────────────────────────────

const TRUE_WORDS = new Set(['y', 'yes', 'true', '1', 'x', '✓', 'on']);
const FALSE_WORDS = new Set(['n', 'no', 'false', '0', '', '-', 'off']);

export function parseBoolean(text: string): ParseResult {
  const word = text.trim().toLowerCase();
  if (TRUE_WORDS.has(word)) return { ok: true, value: true };
  if (FALSE_WORDS.has(word)) return { ok: true, value: false };
  return { ok: false, message: tf('table.error.yesNo', { text: text.trim() }) };
}

function normaliseOption(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Matches typed or pasted text to an option by value, label or alias, ignoring case and spacing. */
export function matchOption(options: readonly SelectOption[], text: string): SelectOption | undefined {
  const key = normaliseOption(text);
  return options.find(
    (o) =>
      normaliseOption(o.value) === key ||
      normaliseOption(o.label) === key ||
      (o.aliases ?? []).some((a) => normaliseOption(a) === key),
  );
}

export function parseOption(options: readonly SelectOption[], text: string): ParseResult {
  if (text.trim() === '') return { ok: true, value: null };
  const hit = matchOption(options, text);
  if (hit) return { ok: true, value: hit.value };
  return { ok: false, message: tf('table.error.option', { text: text.trim() }) };
}

/** Options whose value, label or alias contains the typed text; prefix matches first. */
export function filterOptions(options: readonly SelectOption[], text: string): SelectOption[] {
  const key = normaliseOption(text);
  if (key === '') return [...options];
  const words = (o: SelectOption) => [o.label, o.value, ...(o.aliases ?? [])].map(normaliseOption);
  const prefix = options.filter((o) => words(o).some((w) => w.startsWith(key)));
  const contains = options.filter((o) => !prefix.includes(o) && words(o).some((w) => w.includes(key)));
  return [...prefix, ...contains];
}

// ── column helpers ─────────────────────────────────────────────────────────────────────────────

type Field<R> = { [K in keyof R]: R[K] extends CellValue | undefined ? K : never }[keyof R] & string;

interface Common<R> {
  id: string;
  header: string;
  description?: string;
  width?: number;
  validate?: Column<R>['validate'];
  aliases?: readonly string[];
  /** Empty is refused with "Required". */
  required?: boolean;
}

/** get/set for a plain field of the row. */
function fieldAccess<R>(key: Field<R>): Pick<Column<R>, 'get' | 'set'> {
  return {
    get: (row) => (row[key] as CellValue | undefined) ?? null,
    set: (row, value) => ({ ...row, [key]: value }),
  };
}

function withRequired<R>(common: Common<R>): Column<R>['validate'] {
  const own = common.validate;
  if (!common.required) return own;
  return (value, row, rows) =>
    value === null || value === '' ? t('table.error.required') : own?.(value, row, rows);
}

function base<R>(common: Common<R>): Omit<Column<R>, 'kind' | 'get'> {
  const validate = withRequired(common);
  return {
    id: common.id,
    header: common.header,
    ...(common.description !== undefined && { description: common.description }),
    ...(common.width !== undefined && { width: common.width }),
    ...(common.aliases !== undefined && { aliases: common.aliases }),
    ...(validate !== undefined && { validate }),
  };
}

export function textColumn<R>(common: Common<R> & { field: Field<R> }): Column<R> {
  return { ...base(common), kind: 'text', ...fieldAccess(common.field) };
}

export function checkboxColumn<R>(common: Common<R> & { field: Field<R> }): Column<R> {
  return { ...base(common), kind: 'checkbox', ...fieldAccess(common.field) };
}

export function selectColumn<R>(
  common: Common<R> & { field: Field<R>; options: readonly SelectOption[] },
): Column<R> {
  return { ...base(common), kind: 'select', options: common.options, ...fieldAccess(common.field) };
}

/** Whole numbers (quantities, counts). `min` defaults to 0. */
export function integerColumn<R>(common: Common<R> & { field: Field<R>; min?: number }): Column<R> {
  const min = common.min ?? 0;
  const own = common.validate;
  return {
    ...base({
      ...common,
      validate: (value, row, rows) =>
        typeof value === 'number' && value < min ? tf('table.error.min', { min }) : own?.(value, row, rows),
    }),
    kind: 'number',
    ...fieldAccess(common.field),
    parse: (text) => {
      const trimmed = text.trim().replace(/[, \u00a0]/g, '');
      if (trimmed === '') return { ok: true, value: null };
      if (!/^[-+]?\d+$/.test(trimmed)) {
        return { ok: false, message: tf('table.error.integer', { text: text.trim() }) };
      }
      return { ok: true, value: Number(trimmed) };
    },
  };
}

/**
 * A physical quantity stored in SI (mm, kg, m², …) and shown in the project's unit system with its
 * rounding. Typed values accept explicit units (`8 in` in a metric project) via core `units/parse`.
 */
export function quantityColumn<R>(
  common: Common<R> & {
    field: Field<R>;
    quantity: Quantity;
    unitSystem: UnitSystem;
    rounding?: RoundingTable;
    /** Smallest acceptable SI value, exclusive (`0` → "must be more than 0"). */
    above?: number;
  },
): Column<R> {
  const { quantity, unitSystem, rounding, above } = common;
  const options = rounding ? { rounding } : {};
  const own = common.validate;
  return {
    ...base({
      ...common,
      validate: (value, row, rows) =>
        typeof value === 'number' && above !== undefined && !(value > above)
          ? tf('table.error.above', {
              min: display(above, quantity, unitSystem, options).text,
              unit: unitLabel(quantity, unitSystem),
            })
          : own?.(value, row, rows),
    }),
    kind: 'number',
    unit: unitLabel(quantity, unitSystem),
    ...fieldAccess(common.field),
    format: (value) =>
      typeof value === 'number' ? display(value, quantity, unitSystem, options).text : EMPTY_TEXT,
    parse: (text) => {
      if (text.trim() === '') return { ok: true, value: null };
      const parsed = parseQuantity(text, quantity, unitSystem);
      return parsed.ok ? { ok: true, value: parsed.value } : { ok: false, message: parsed.message };
    },
  };
}

/** A read-only value the kernel computed, with its basis on hover/focus. */
export function computedColumn<R>(spec: {
  id: string;
  header: string;
  unit?: string;
  description?: string;
  width?: number;
  get: (row: R) => CellValue;
  format?: (value: CellValue, row: R) => string;
  basis: (row: R) => string | undefined;
}): Column<R> {
  return { ...spec, kind: 'computed' };
}
