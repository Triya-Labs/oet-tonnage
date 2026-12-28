// Pasting a spreadsheet block into an EditableTable (UI-DESIGN §4, ADR-0030): which pasted column
// goes to which table column, whether the first pasted row is a header, and the rows that result.
// Pure: the component asks for a plan, shows it in the mapping dialog, then commits it in one change.

import { isEditable, parseCell, type Column } from './columns';

/** For each pasted column, the id of the table column it fills, or null to skip it. */
export interface PasteMapping {
  hasHeader: boolean;
  targets: (string | null)[];
  /** The answer to the table's `PasteQuestion`, when its column is filled. */
  answer?: string;
}

/** One thing only the user knows about a pasted column (from where a projection is measured), asked in the dialog. */
export interface PasteQuestion {
  /** Asked when this column is filled. */
  columnId: string;
  label: string;
  options: readonly { value: string; label: string }[];
  /** The likely answer, from the pasted heading and the cells under it. */
  guess: (header: string | undefined, texts: readonly string[]) => string;
}

/** Completes a pasted row when all its cells are read, for cells that mean something only together. */
export type FinishPasted<R> = (
  row: R,
  pasted: {
    /** The pasted text by table column; a column that was not pasted is absent. */
    texts: ReadonlyMap<string, string>;
    /** Columns whose cell was understood and written. */
    written: ReadonlySet<string>;
    answer: string | undefined;
  },
) => { row: R; problems: readonly { columnId: string; message: string }[] };

/** `overwrite`: fill from the focused row down, adding rows past the end. `append`: add new rows. */
export type PasteMode = 'overwrite' | 'append';

export interface PasteProblem {
  /** 1-based row of the pasted block, counting a header row, as the user sees it in Excel. */
  line: number;
  /** The row the cell was written to. */
  rowId: string;
  columnId: string;
  text: string;
  message: string;
}

export interface PasteResult<R> {
  rows: R[];
  /** Ids of the rows written, in order. */
  rowIds: string[];
  /** Cells that did not parse; they keep the row's previous (or default) value, or are left open (`Column.unread`). */
  problems: PasteProblem[];
}

function normaliseHeader(text: string): string {
  return text
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function headerNames<R>(column: Column<R>): string[] {
  return [column.header, column.id, ...(column.aliases ?? [])].map(normaliseHeader);
}

/** Units as they stand at the end of a heading without brackets: `Design pressure kg/cm2 g`, `ID, mm`. */
const HEADER_UNITS =
  /\s+(in\s+)?(mm|cm|m|mtrs?|in|inch(es)?|ft|kgs?|mt|t|tons?|tonnes?|lbs?|(kg\s+cm\s?[2²]|ksc|bar|mpa|kpa|psi)\s?(a|g)?|(deg\s+)?[cf])$/;

/** The table column a pasted header names, if any. */
export function matchHeader<R>(columns: readonly Column<R>[], text: string): Column<R> | undefined {
  const key = normaliseHeader(text);
  if (key === '') return undefined;
  const find = (k: string) => columns.find((c) => isEditable(c) && headerNames(c).includes(k));
  const short = key.replace(HEADER_UNITS, '').trim();
  return (
    find(key) ??
    (short === '' ? undefined : find(short)) ??
    columns.find((c) => isEditable(c) && c.headerPattern?.test(short))
  );
}

/** A first row is a header when at least half of its non-empty cells name a table column. */
export function detectHeader<R>(columns: readonly Column<R>[], firstRow: readonly string[]): boolean {
  const filled = firstRow.filter((c) => c.trim() !== '');
  if (filled.length === 0) return false;
  const named = filled.filter((c) => matchHeader(columns, c) !== undefined).length;
  return named * 2 >= filled.length;
}

/**
 * The first guess shown in the mapping dialog: by header name when the block has a header row,
 * otherwise left to right over the editable columns, starting at `startColumnId`.
 */
export function guessMapping<R>(
  columns: readonly Column<R>[],
  grid: readonly (readonly string[])[],
  startColumnId?: string,
): PasteMapping {
  const width = grid[0]?.length ?? 0;
  const first = grid[0] ?? [];
  if (detectHeader(columns, first)) {
    const used = new Set<string>();
    const targets = first.map((cell) => {
      const hit = matchHeader(columns, cell);
      if (!hit || used.has(hit.id)) return null;
      used.add(hit.id);
      return hit.id;
    });
    return { hasHeader: true, targets };
  }
  return { hasHeader: false, targets: positionalTargets(columns, width, startColumnId) };
}

export function positionalTargets<R>(
  columns: readonly Column<R>[],
  width: number,
  startColumnId?: string,
): (string | null)[] {
  const editable = columns.filter((c) => isEditable(c) && !c.byHeadingOnly);
  const start = Math.max(
    0,
    editable.findIndex((c) => c.id === startColumnId),
  );
  return Array.from({ length: width }, (_, i) => editable[start + i]?.id ?? null);
}

/** Key under which a confirmed mapping is remembered for later pastes of the same shape. */
export function mappingKey(grid: readonly (readonly string[])[], hasHeader: boolean): string {
  const width = grid[0]?.length ?? 0;
  return hasHeader ? `${width}|${(grid[0] ?? []).map(normaliseHeader).join('|')}` : `${width}`;
}

/** Rows of the block that carry data: the header (if any) and blank lines are dropped. */
export function dataLines(
  grid: readonly (readonly string[])[],
  hasHeader: boolean,
): { line: number; cells: readonly string[] }[] {
  return grid
    .map((cells, i) => ({ line: i + 1, cells }))
    .slice(hasHeader ? 1 : 0)
    .filter(({ cells }) => cells.some((c) => c.trim() !== ''));
}

/** The likely answer to a question for this mapping; undefined when its column is not filled. */
export function guessAnswer(
  question: PasteQuestion | undefined,
  grid: readonly (readonly string[])[],
  mapping: PasteMapping,
): string | undefined {
  const i = question ? mapping.targets.indexOf(question.columnId) : -1;
  if (!question || i < 0) return undefined;
  return question.guess(
    mapping.hasHeader ? grid[0]?.[i] : undefined,
    dataLines(grid, mapping.hasHeader).map((l) => l.cells[i] ?? ''),
  );
}

/** Applies a pasted block to the rows. Never throws; cells that do not parse become problems. */
export function applyPaste<R>(args: {
  columns: readonly Column<R>[];
  rows: readonly R[];
  getRowId: (row: R) => string;
  createRow: () => R;
  grid: readonly (readonly string[])[];
  mapping: PasteMapping;
  mode: PasteMode;
  /** First row to overwrite (overwrite mode). */
  startRow: number;
  finish?: FinishPasted<R> | undefined;
}): PasteResult<R> {
  const { columns, getRowId, createRow, grid, mapping, mode } = args;
  const byId = new Map(columns.filter((c) => isEditable(c)).map((c) => [c.id, c]));
  const out = [...args.rows];
  const rowIds: string[] = [];
  const problems: PasteProblem[] = [];
  let target = mode === 'append' ? out.length : Math.max(0, Math.min(args.startRow, out.length));

  const lines = dataLines(grid, mapping.hasHeader);
  const readers = mapping.targets.map((id, i) => {
    const column = id ? byId.get(id) : undefined;
    if (!column) return undefined;
    return (
      column.readPasted?.(
        lines.map((l) => l.cells[i] ?? ''),
        mapping.hasHeader ? grid[0]?.[i] : undefined,
      ) ?? ((text: string, row: R) => parseCell(column, text, row))
    );
  });
  const open = columns.filter((c) => c.openOnPaste && c.unread && !mapping.targets.includes(c.id));

  for (const { line, cells } of lines) {
    let row = target < out.length ? out[target]! : open.reduce((r, c) => c.unread!(r), createRow());
    const texts = new Map<string, string>();
    const written = new Set<string>();
    cells.forEach((text, i) => {
      const id = mapping.targets[i];
      const column = id ? byId.get(id) : undefined;
      if (!column?.set || !isEditable(column, row)) return;
      texts.set(column.id, text);
      const parsed = readers[i]!(text, row);
      if (parsed.ok) {
        row = column.set(row, parsed.value);
        written.add(column.id);
      } else {
        if (column.unread) row = column.unread(row);
        problems.push({ line, rowId: getRowId(row), columnId: column.id, text, message: parsed.message });
      }
    });
    if (args.finish) {
      const done = args.finish(row, { texts, written, answer: mapping.answer });
      row = done.row;
      for (const { columnId, message } of done.problems)
        problems.push({ line, rowId: getRowId(row), columnId, text: texts.get(columnId) ?? '', message });
    }
    if (target < out.length) out[target] = row;
    else out.push(row);
    rowIds.push(getRowId(row));
    target += 1;
  }
  return { rows: out, rowIds, problems };
}
