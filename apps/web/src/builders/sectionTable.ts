// Helpers shared by the section tabs built on the Elements conventions (ADR-0032): kernel diagnostics by row
// and field, a plain decimal column, "optional field cleared → key removed" setters, and NPS parsing. Nothing
// here computes a weight.
import type { Diagnostic } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { type CellValue, type Column, type ParseResult } from '../components/table';
import { tf } from '../components/table/text';

/**
 * Kernel diagnostics of one section by row id and field. Paths are `<section>.<index>.<field…>`; the field is
 * the rest of the path (`fittings.reducer`), or `''` for a row-level message. Errors and warnings only; the
 * first message of a field wins.
 */
export function sectionDiagnostics(
  diagnostics: readonly Diagnostic[],
  section: string,
  rowIds: readonly string[],
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const re = new RegExp(`^${section}\\.(\\d+)(?:\\.(.*))?$`);
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    const m = re.exec(d.path ?? '');
    if (!m) continue;
    const id = rowIds[Number(m[1])];
    if (id === undefined) continue;
    const byField = out.get(id) ?? new Map<string, string>();
    const field = m[2] ?? '';
    if (!byField.has(field)) byField.set(field, d.message);
    out.set(id, byField);
  }
  return out;
}

/** A number column that is not a physical quantity (turns, counts of fractions, percentages). */
export function decimalColumn<R>(spec: {
  id: string;
  header: string;
  unit?: string;
  description?: string;
  width?: number;
  aliases?: readonly string[];
  get: (row: R) => CellValue;
  set: (row: R, value: CellValue) => R;
  validate?: Column<R>['validate'];
  /** Display text of a number; defaults to the shortest decimal. */
  format?: (n: number) => string;
  /** Smallest acceptable value, exclusive. */
  above?: number;
  /** Smallest acceptable value, inclusive. */
  min?: number;
  max?: number;
}): Column<R> {
  const { above, min, max } = spec;
  return {
    id: spec.id,
    header: spec.header,
    kind: 'number',
    ...(spec.unit !== undefined && { unit: spec.unit }),
    ...(spec.description !== undefined && { description: spec.description }),
    ...(spec.width !== undefined && { width: spec.width }),
    ...(spec.aliases !== undefined && { aliases: spec.aliases }),
    get: spec.get,
    set: spec.set,
    format: (v) => (typeof v === 'number' ? (spec.format ? spec.format(v) : String(v)) : '—'),
    parse: (text) => {
      const s = text.trim().replace(/[,  ]/g, '');
      if (s === '') return { ok: true, value: null };
      if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) {
        return { ok: false, message: tf('section.error.number', { text: text.trim() }) };
      }
      return { ok: true, value: Number(s) };
    },
    validate: (value, row, rows) => {
      if (typeof value === 'number') {
        if (above !== undefined && !(value > above))
          return tf('table.error.above', { min: above, unit: spec.unit ?? '' });
        if (min !== undefined && value < min) return tf('table.error.min', { min });
        if (max !== undefined && value > max) return tf('section.error.max', { max });
      }
      return spec.validate?.(value, row, rows);
    },
  };
}

/** The row without `field` (an optional model field is deleted, never stored as null). */
export function without<R extends object>(row: R, field: string): R {
  const { [field]: _drop, ...rest } = row as Record<string, unknown>;
  return rest as R;
}

/**
 * Setter for an optional numeric field: a number is stored, anything else removes the key.
 */
export function setOptionalNumber<R extends object>(field: string) {
  return (row: R, value: CellValue): R =>
    typeof value === 'number' ? ({ ...row, [field]: value } as R) : without(row, field);
}

/**
 * Setter for a required number: a number is stored; a cleared cell keeps the old value (the parse step has
 * already refused empty text with "Required", so the model never holds an invalid persisted shape).
 */
export function setRequiredNumber<R extends object>(field: string) {
  return (row: R, value: CellValue): R =>
    typeof value === 'number' ? ({ ...row, [field]: value } as R) : row;
}

/** Wraps a column's `parse` so empty text is refused with "Required". */
export function refuseEmpty<R>(column: Column<R>): Column<R> {
  const inner = column.parse;
  return {
    ...column,
    parse: (text, row): ParseResult => {
      if (text.trim() === '') return { ok: false, message: t('table.error.required') };
      return inner ? inner(text, row) : { ok: true, value: text };
    },
  };
}

/**
 * Nominal pipe size from text: `6`, `6"`, `NPS 6`, `1.5`, `3/4`, `1-1/2`, `1 1/2`. Returns the number of
 * inches (the model stores NPS as a number), or `undefined` when the text is not a size.
 */
export function parseNps(text: string): number | undefined {
  const s = text
    .trim()
    .replace(/^nps\s*/i, '')
    .replace(/["”″]|\s*in(ch(es)?)?\.?$/gi, '')
    .trim();
  const mixed = /^(\d+)[\s-]+(\d+)\/(\d+)$/.exec(s);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(s);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  if (/^(\d+\.?\d*|\.\d+)$/.test(s)) return Number(s);
  return undefined;
}

/** NPS for display: `6`, `3/4`, `1-1/2` (nearest 1/16 for fractions). */
export function formatNps(nps: number): string {
  const whole = Math.trunc(nps);
  const frac = nps - whole;
  if (frac < 1e-9) return String(whole);
  const sixteenths = Math.round(frac * 16);
  if (Math.abs(frac * 16 - sixteenths) > 1e-6) return String(nps);
  let n = sixteenths;
  let d = 16;
  while (n % 2 === 0 && d > 1) {
    n /= 2;
    d /= 2;
  }
  if (n === d) return String(whole + 1);
  return whole === 0 ? `${n}/${d}` : `${whole}-${n}/${d}`;
}
