// Lookup tables from and to CSV (docs/KERNEL.md §15.7, PRD §12.3 "tables are importable from CSV", ADR-0051).
// One parser for the table editor's import and for standard packs whose tables ship as CSV files
// (oet-datasets `packs/<id>/pack.json` → `tables[].csv`). Pure: the caller reads the file; problems are
// Diagnostics, never exceptions.
import type { Diagnostic } from '../model/lines';
import type { LookupTable } from '../model/parts';

export type CsvDelimiter = ',' | ';' | '\t';

/** One non-blank, non-comment record and the 1-based line it starts on. */
export interface CsvRecord {
  line: number;
  cells: string[];
}

export interface CsvText {
  delimiter: CsvDelimiter;
  records: CsvRecord[];
}

export const TABLE_CSV_DIAGNOSTIC_CODES = [
  'table.csv-empty',
  'table.csv-name',
  'table.csv-header',
  'table.csv-duplicate-column',
  'table.csv-key',
  'table.csv-value',
  'table.csv-duplicate-key',
  'table.csv-extra-cells',
  'table.csv-sorted',
  'table.csv-no-rows',
] as const;
export type TableCsvDiagnosticCode = (typeof TABLE_CSV_DIAGNOSTIC_CODES)[number];

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Counts `ch` outside double quotes in `line`. */
function countOutsideQuotes(line: string, ch: string): number {
  let n = 0;
  let quoted = false;
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ch) n += 1;
  }
  return n;
}

/** Delimiter of the first record line: tab if it has any, else semicolon when it outnumbers commas, else comma. */
function detectDelimiter(text: string): CsvDelimiter {
  const first = text.split(/\r\n|\r|\n/).find((l) => l.trim() !== '' && !l.trimStart().startsWith('#')) ?? '';
  if (countOutsideQuotes(first, '\t') > 0) return '\t';
  return countOutsideQuotes(first, ';') > countOutsideQuotes(first, ',') ? ';' : ',';
}

/**
 * Splits CSV text into records (RFC 4180: double-quoted cells may hold the delimiter, line breaks and `""`).
 * The delimiter is detected from the first record line (comma, semicolon or tab). A UTF-8 BOM is dropped;
 * blank lines and lines starting with `#` (outside a quoted cell) are skipped. Implements docs/KERNEL.md §15.7.
 */
export function readCsv(text: string): CsvText {
  const src = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const delimiter = detectDelimiter(src);
  const records: CsvRecord[] = [];
  let line = 1;
  let i = 0;
  while (i < src.length) {
    const start = line;
    // Comment line: `#` as the first non-space character of a record.
    let j = i;
    while (j < src.length && (src[j] === ' ' || src[j] === '\t') && delimiter !== '\t') j += 1;
    if (src[j] === '#') {
      while (i < src.length && src[i] !== '\n' && src[i] !== '\r') i += 1;
      if (src[i] === '\r' && src[i + 1] === '\n') i += 1;
      i += 1;
      line += 1;
      continue;
    }
    const cells: string[] = [];
    let cell = '';
    let cellStart = true;
    let ended = false;
    while (i < src.length && !ended) {
      const ch = src[i]!;
      if (cellStart && ch === '"') {
        // Quoted cell up to the closing quote; `""` is a literal quote.
        let k = i + 1;
        let quoted = '';
        let lines = 0;
        let closed = false;
        while (k < src.length) {
          const c = src[k]!;
          if (c === '"') {
            if (src[k + 1] === '"') {
              quoted += '"';
              k += 2;
              continue;
            }
            closed = true;
            k += 1;
            break;
          }
          if (c === '\n' || (c === '\r' && src[k + 1] !== '\n')) lines += 1;
          quoted += c === '\r' && src[k + 1] === '\n' ? '' : c;
          k += 1;
        }
        const next = src[k];
        if (closed && (next === undefined || next === delimiter || next === '\r' || next === '\n')) {
          cell = quoted;
          line += lines;
          i = k;
          cellStart = false;
          continue;
        }
        // Not a well-formed quoted cell (`"6" pipe`): read it literally.
      }
      cellStart = false;
      if (ch === delimiter) {
        cells.push(cell);
        cell = '';
        cellStart = true;
        i += 1;
      } else if (ch === '\r' || ch === '\n') {
        i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
        line += 1;
        ended = true;
      } else {
        cell += ch;
        i += 1;
      }
    }
    cells.push(cell);
    if (cells.some((c) => c.trim() !== '')) records.push({ line: start, cells });
  }
  return { delimiter, records };
}

const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/**
 * A CSV cell as a number, or `undefined`. Accepts `1000`, `-12.5`, `1e3`, `.5`; thousands separators in
 * groups of three (`1,234.5`, `1 234`); in semicolon files a decimal comma (`12,5`, `1.234,5`). Anything
 * else (`12,5` in a comma file, `Infinity`, `0x10`) is not a number. Implements docs/KERNEL.md §15.7.
 */
export function parseCsvNumber(text: string, delimiter: CsvDelimiter): number | undefined {
  let s = text.trim().replace(/[\u00A0\u2009\u202F]/g, ' ');
  if (s === '') return undefined;
  if (/^[+-]?\d{1,3}( \d{3})+([.,]\d*)?$/.test(s)) s = s.replace(/ /g, '');
  if (delimiter === ';') {
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    if (!/^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return undefined;
    s = s.replace(/,/g, '');
  }
  if (!PLAIN_NUMBER.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** A header without a trailing unit in brackets: `OD (mm)` → `OD`, `t [mm]` → `t`. */
function headerName(header: string): string {
  return header
    .trim()
    .replace(/\s*[([][^()[\]]*[)\]]\s*$/, '')
    .trim();
}

export interface LookupCsvOptions {
  /** Table name (an identifier). */
  name: string;
  mode: LookupTable['mode'];
  /**
   * The key input. The key column is the column whose header names it, else the first column; either way
   * the table is keyed on `keyInput`. Absent → the key column's header (an identifier) names the key input.
   */
  keyInput?: string | undefined;
  /** 0-based key column; wins over a header match. */
  keyColumn?: number | undefined;
  /** Per column index: the value name it fills, `null` to skip it, `undefined` → its header. */
  columns?: readonly (string | null | undefined)[] | undefined;
  /** `sourceId` on the diagnostics (the part or pack id). */
  sourceId?: string | undefined;
}

export interface CsvColumn {
  index: number;
  /** Header cell as written. */
  header: string;
  /** Key input or value name the column fills; `null` when skipped. */
  name: string | null;
  role: 'key' | 'value' | 'skipped';
}

export type LookupCsvResult =
  | { ok: true; table: LookupTable; diagnostics: Diagnostic[]; columns: CsvColumn[]; delimiter: CsvDelimiter }
  | { ok: false; diagnostics: Diagnostic[]; columns: CsvColumn[]; delimiter: CsvDelimiter };

/**
 * A lookup table from CSV text (PRD §12.3). The first record is the header: the key column (see
 * `keyInput`/`keyColumn`) gives each row's key, every other column a value name (a header's unit suffix
 * is ignored). Blank cells are missing values. A row whose key is not a number, or repeats an earlier key,
 * is skipped; a value that is not a number is dropped; extra cells are ignored (warnings, path
 * `csv.<line>.<column>`). Rows are sorted ascending by key (info when they were not). No usable row, no
 * header or a bad name → `ok: false`. Keys and values are taken as written, in the inputs' units (mm, kg,
 * count…); nothing is converted. Never throws. Implements docs/KERNEL.md §15.7.
 */
export function lookupTableFromCsv(text: string, options: LookupCsvOptions): LookupCsvResult {
  const { delimiter, records } = readCsv(text);
  const diagnostics: Diagnostic[] = [];
  const add = (
    severity: Diagnostic['severity'],
    code: TableCsvDiagnosticCode,
    message: string,
    path?: string,
  ) =>
    diagnostics.push({
      severity,
      code,
      message,
      ...(options.sourceId ? { sourceId: options.sourceId } : {}),
      ...(path ? { path } : {}),
    });
  const fail = (columns: CsvColumn[]): LookupCsvResult => ({ ok: false, diagnostics, columns, delimiter });

  if (!IDENTIFIER.test(options.name)) {
    add('error', 'table.csv-name', `Table name "${options.name}" must be a name (letters, digits, _).`);
    return fail([]);
  }
  const header = records[0];
  if (!header) {
    add('error', 'table.csv-empty', `Table "${options.name}": the CSV has no header row.`);
    return fail([]);
  }

  const names = header.cells.map(headerName);
  let keyIndex = options.keyColumn ?? -1;
  if (keyIndex < 0 || keyIndex >= names.length) {
    keyIndex = options.keyInput === undefined ? -1 : names.indexOf(options.keyInput);
    if (keyIndex < 0) keyIndex = 0;
  }
  const keyInput = options.keyInput ?? names[keyIndex]!;
  const where = (line: number, col: number) => `csv.${line}.${col}`;
  const columns: CsvColumn[] = header.cells.map((h, index) => ({
    index,
    header: h,
    name: null,
    role: 'skipped',
  }));
  columns[keyIndex] = { index: keyIndex, header: header.cells[keyIndex]!, name: keyInput, role: 'key' };
  if (!IDENTIFIER.test(keyInput)) {
    add(
      'error',
      'table.csv-header',
      `Table "${options.name}": key column "${header.cells[keyIndex]}" is not a name; choose the key input.`,
      where(header.line, keyIndex),
    );
    return fail(columns);
  }

  const used = new Set<string>([keyInput]);
  header.cells.forEach((h, index) => {
    if (index === keyIndex) return;
    const mapped = options.columns?.[index];
    if (mapped === null) return;
    const name = mapped ?? names[index]!;
    if (!IDENTIFIER.test(name)) {
      add(
        'warning',
        'table.csv-header',
        `Table "${options.name}": column "${h}" is not a name (letters, digits, _); skipped.`,
        where(header.line, index),
      );
      return;
    }
    if (used.has(name)) {
      add(
        'warning',
        'table.csv-duplicate-column',
        name === keyInput
          ? `Table "${options.name}": column "${h}" repeats the key "${name}"; skipped.`
          : `Table "${options.name}": column "${h}" repeats "${name}"; skipped.`,
        where(header.line, index),
      );
      return;
    }
    used.add(name);
    columns[index] = { index, header: h, name, role: 'value' };
  });

  const rows: LookupTable['rows'] = [];
  const seen = new Map<number, number>();
  for (const rec of records.slice(1)) {
    if (
      rec.cells.length > header.cells.length &&
      rec.cells.slice(header.cells.length).some((c) => c.trim())
    ) {
      add(
        'warning',
        'table.csv-extra-cells',
        `Table "${options.name}", line ${rec.line}: cells past the last header column are ignored.`,
        where(rec.line, header.cells.length),
      );
    }
    const keyText = rec.cells[keyIndex] ?? '';
    const key = parseCsvNumber(keyText, delimiter);
    if (key === undefined) {
      add(
        'warning',
        'table.csv-key',
        `Table "${options.name}", line ${rec.line}: key "${keyText.trim()}" is not a number; row skipped.`,
        where(rec.line, keyIndex),
      );
      continue;
    }
    const earlier = seen.get(key);
    if (earlier !== undefined) {
      add(
        'warning',
        'table.csv-duplicate-key',
        `Table "${options.name}", line ${rec.line}: key ${key} repeats line ${earlier}; row skipped.`,
        where(rec.line, keyIndex),
      );
      continue;
    }
    seen.set(key, rec.line);
    const values: Record<string, number> = {};
    for (const col of columns) {
      if (col.role !== 'value') continue;
      const cell = rec.cells[col.index] ?? '';
      if (cell.trim() === '') continue;
      const v = parseCsvNumber(cell, delimiter);
      if (v === undefined) {
        add(
          'warning',
          'table.csv-value',
          `Table "${options.name}", line ${rec.line}: ${col.name} "${cell.trim()}" is not a number; left blank.`,
          where(rec.line, col.index),
        );
        continue;
      }
      values[col.name!] = v;
    }
    rows.push({ key, values });
  }

  if (rows.length === 0) {
    add('error', 'table.csv-no-rows', `Table "${options.name}": the CSV has no row with a numeric key.`);
    return fail(columns);
  }
  const unsorted = rows.some((r, i) => i > 0 && r.key < rows[i - 1]!.key);
  if (unsorted) {
    rows.sort((a, b) => a.key - b.key);
    add('info', 'table.csv-sorted', `Table "${options.name}": rows were sorted by ${keyInput}.`);
  }
  return {
    ok: true,
    table: { name: options.name, keyInput, mode: options.mode, rows },
    diagnostics,
    columns,
    delimiter,
  };
}

/** Value names of a table in order of first use across its rows. */
export function lookupTableValueNames(table: Pick<LookupTable, 'rows'>): string[] {
  const out: string[] = [];
  for (const r of table.rows) for (const n of Object.keys(r.values)) if (!out.includes(n)) out.push(n);
  return out;
}

/**
 * A lookup table as comma-separated text that `lookupTableFromCsv` reads back to the same table: header
 * `<keyInput>,<value names in order of first use>`, one line per row, numbers as JavaScript's shortest
 * round-trip text, blank for a missing value, `\n` line ends. Implements docs/KERNEL.md §15.7.
 */
export function lookupTableToCsv(table: LookupTable): string {
  const names = lookupTableValueNames(table);
  const lines = [[table.keyInput, ...names].join(',')];
  for (const r of table.rows) {
    lines.push(
      [String(r.key), ...names.map((n) => (r.values[n] === undefined ? '' : String(r.values[n])))].join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
