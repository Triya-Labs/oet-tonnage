// EditableTable (docs/UI-DESIGN.md §4, ADR-0030): the one grid every tab uses. TanStack Table
// (ADR-0003) is the headless row/column model; this component owns markup, keyboard, editing,
// validation display, clipboard and row actions. Rows are controlled: every change is reported as
// one `onChange(nextRows, change)`, so the workbench store records one undo step per user action.

import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type TdHTMLAttributes,
} from 'react';
import { tableFeatures, useTable, type ColumnDef, type RowData } from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Keyboard,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { t } from '../../app/i18n';
import { plainBasis } from '../../app/plainBasis';
import { useChangeWash } from '../../motion/useChangeWash';
import { CellEditor, type EditMode, type EditorExit } from './CellEditor';
import {
  columnAlign,
  EMPTY_TEXT,
  editText,
  formatCell,
  isEditable,
  parseCell,
  validateCell,
  type Column,
  type ParseResult,
} from './columns';
import { useShownColumns } from './shownColumns';
import { moveCell, navKey, type CellPos } from './nav';
import { ChecksContext, useChecksStore } from '../../store/checks';
import { PasteBox } from './PasteBox';
import { PasteDialog } from './PasteDialog';
import {
  applyPaste,
  guessAnswer,
  guessMapping,
  mappingKey,
  type FinishPasted,
  type PasteMapping,
  type PasteMode,
  type PasteProblem,
  type PasteQuestion,
} from './paste';
import { plural, tf } from './text';
import { parseTsv } from './tsv';
import styles from './EditableTable.module.css';

/** What a change did, for the undo label and for callers that react to specific actions. */
export type TableChange =
  | { type: 'edit'; rowId: string; columnId: string }
  | { type: 'paste'; rowIds: string[] }
  | { type: 'insert'; rowId: string; index: number }
  | { type: 'duplicate'; rowId: string; sourceId: string }
  | { type: 'delete'; rowId: string }
  | { type: 'move'; rowId: string; to: number };

export type RowTone = 'added' | 'removed' | 'changed';

export interface EditableTableProps<R extends RowData> {
  /** Accessible name of the grid, e.g. "Nozzles". */
  label: string;
  columns: readonly Column<R>[];
  rows: readonly R[];
  getRowId: (row: R) => string;
  /**
   * Called once per user action. Absent → a read-only grid (lists, diffs): no row actions, no row keyboard
   * operations, no paste; navigation, copy and basis tooltips still work.
   */
  onChange?: (rows: R[], change: TableChange) => void;
  /** A new row with defaults and a fresh id. Absent → no adding rows and no pasting new rows. */
  createRow?: () => R;
  /** A copy of the row with a fresh id. Absent → no duplicate action. */
  duplicateRow?: (row: R) => R;
  /**
   * Columns a pasted block can fill, when that is more than the table shows (the equipment list has two views and
   * reads both). Absent → `columns`.
   */
  pasteColumns?: readonly Column<R>[];
  /** Puts a pasted block in order before its columns are matched (a second heading row with the units). */
  preparePaste?: (grid: string[][]) => string[][];
  /** Offers a "Paste from Excel" button, with the window's title and which columns are read. */
  pasteBox?: { title: string; reads: string };
  /** Something to ask about a pasted column before the rows are written. */
  pasteQuestion?: PasteQuestion;
  /** Completes each pasted row when all its cells are read. */
  finishPasted?: FinishPasted<R>;
  /** Pasted cells that were not understood, with the rows written; for a table outside an equipment tab. */
  onPasted?: (rowIds: readonly string[], mapping: PasteMapping, problems: readonly PasteProblem[]) => void;
  /** Hands out a function that takes text as if it was pasted below the last row (a paste button); null on leaving. */
  registerPaste?: (paste: ((text: string) => void) | null) => void;
  /** Row height: dense 28 px, default 30 px (ruled schedule, ADR-0100) or comfortable 34 px. */
  density?: 'dense' | 'default' | 'comfortable';
  /** One-line hint for the empty state. */
  emptyHint?: string;
  /** Row to highlight because the user hovers it elsewhere (the sketch). */
  highlightRowId?: string | undefined;
  /**
   * Tints a row by what changed (diff views, ADR-0094): `added`, `removed` or `changed`. The tint is a row
   * background only; the row's text says the same, so colour is never the only signal.
   */
  rowTone?: ((row: R) => RowTone | undefined) | undefined;
  /** Hover and focus report the row, so the sketch can highlight it. */
  onRowHover?: (rowId: string | undefined) => void;
  /** The row the user moved to by click or keyboard, for a detail view beside the table. */
  onRowFocus?: ((rowId: string) => void) | undefined;
  className?: string;
  /**
   * The table lists a fixed set of rows (the Settings overrides): no moving rows, no pasting past the last
   * row, and the delete action reads "Reset" (the caller turns it into "back to the project value").
   */
  fixedRows?: boolean;
  /** Rows cannot be moved up or down; they are still copied and deleted (the equipment list). */
  keepOrder?: boolean;
  /**
   * What the row's own button does (the data book): `delete`, `reset` (the caller puts the row back) or none. Rows
   * cannot be moved then.
   */
  rowAction?: (row: R) => 'delete' | 'reset' | undefined;
}

interface Active {
  rowId: string;
  /** Last known index, used when the row is gone (deleted) to land on its neighbour. */
  row: number;
  col: number;
  /** The column stays the active one when columns before it come or go. */
  columnId: string | undefined;
}

interface Editing {
  text: string;
  mode: EditMode;
  error?: string;
}

interface Status {
  text: string;
  details?: string[];
  forgetKey?: string;
}

interface PendingPaste {
  grid: string[][];
  mapping: PasteMapping;
  startColumnId: string | undefined;
  overwriteFrom: number | undefined;
  /** The modal `<dialog>` holding the table, if any: the mapping dialog mounts inside it (ADR-0054). */
  container: Element | null;
}

const features = tableFeatures({});
const MAX_PROBLEMS_SHOWN = 5;

function sameErrors(a: readonly (string | undefined)[], b: readonly (string | undefined)[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function EditableTable<R extends RowData>(props: EditableTableProps<R>) {
  const { label, rows, getRowId, createRow, duplicateRow } = props;
  const checks = useContext(ChecksContext);
  const { columns, places, hidden, all, toggle } = useShownColumns(
    props.columns,
    rows,
    label,
    checks?.equipment.id,
  );
  const pasteColumns = props.pasteColumns ?? props.columns;
  const readOnly = props.onChange === undefined;
  /** Rows keep their places. */
  const fixed = props.fixedRows === true || props.keepOrder === true || props.rowAction !== undefined;
  const onChange = props.onChange ?? noChange;
  const uid = useId();
  const tableRef = useRef<HTMLTableElement>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [boxOpen, setBoxOpen] = useState(false);
  const [pending, setPending] = useState<PendingPaste | null>(null);
  const [mappings, setMappings] = useState<ReadonlyMap<string, PasteMapping>>(new Map());
  const focusWanted = useRef(false);

  // ── TanStack row model ────────────────────────────────────────────────────────────────────
  const tsColumns = useMemo<ColumnDef<typeof features, R, unknown>[]>(
    () => columns.map((c) => ({ id: c.id, header: c.header, accessorFn: (row: R) => c.get(row) })),
    [columns],
  );
  const data = rows as R[];
  const table = useTable({
    features,
    columns: tsColumns,
    data,
    getRowId: (row: R) => getRowId(row),
  });
  const modelRows = table.getRowModel().rows;
  const indexById = useMemo(() => new Map(modelRows.map((r, i) => [r.id, i])), [modelRows]);

  // ── validation (rows compare their messages by value, so unchanged rows skip re-rendering) ──
  const errors = useMemo(() => {
    const next = new Map<string, (string | undefined)[]>();
    for (const r of modelRows)
      next.set(
        r.id,
        columns.map((c) => validateCell(c, r.original, rows)),
      );
    return next;
  }, [modelRows, columns, rows]);
  const errorCount = useMemo(
    () => [...errors.values()].reduce((n, list) => n + list.filter(Boolean).length, 0),
    [errors],
  );

  // ── the equipment's list of checks (ADR-0120): errors on cells, while the table is mounted ──
  const reportCells = useChecksStore((s) => s.reportCells);
  const reportPaste = useChecksStore((s) => s.reportPaste);
  const settle = useChecksStore((s) => s.settle);
  useEffect(() => {
    if (!checks || readOnly) return;
    const cells = modelRows.flatMap((r, i) =>
      (errors.get(r.id) ?? []).flatMap((message, col) =>
        message
          ? [{ rowId: r.id, row: i + 1, columnId: columns[col]!.id, column: columns[col]!.header, message }]
          : [],
      ),
    );
    reportCells(checks, label, cells);
  }, [checks, readOnly, modelRows, errors, columns, label, reportCells]);

  // ── active cell ─────────────────────────────────────────────────────────────────────────────
  const activeIndex =
    active === null || modelRows.length === 0
      ? -1
      : (indexById.get(active.rowId) ?? Math.min(active.row, modelRows.length - 1));
  const activePos: CellPos | null =
    activeIndex < 0 ? null : { row: activeIndex, col: columnIndex(columns, active!) };
  const activeRow = activePos ? modelRows[activePos.row] : undefined;
  const activeColumn = activePos ? columns[activePos.col] : undefined;

  const focusCell = useCallback(
    (pos: CellPos | null) => {
      if (!pos) return;
      const row = modelRows[pos.row];
      if (!row) return;
      focusWanted.current = true;
      setActive({ rowId: row.id, row: pos.row, col: pos.col, columnId: columns[pos.col]?.id });
    },
    [modelRows, columns],
  );

  // Move DOM focus to the active cell after renders that asked for it.
  useLayoutEffect(() => {
    if (!focusWanted.current || editing) return;
    focusWanted.current = false;
    if (!activePos) return;
    const cell = tableRef.current?.querySelector<HTMLElement>(
      `[data-cell="${activePos.row}:${places[activePos.col]}"]`,
    );
    cell?.focus({ preventScroll: true });
    cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });

  // ── changes ─────────────────────────────────────────────────────────────────────────────────
  const setCell = (rowIndex: number, column: Column<R>, parsed: ParseResult): boolean => {
    const row = modelRows[rowIndex];
    if (readOnly || !row || !column.set || !isEditable(column, row.original)) return false;
    if (!parsed.ok) {
      setStatus({ text: `${column.header}: ${parsed.message}` });
      return false;
    }
    if (checks) settle(checks.equipment.id, row.id, column.id);
    if (Object.is(column.get(row.original), parsed.value)) return true;
    const next = [...rows];
    next[rowIndex] = column.set(row.original, parsed.value);
    onChange(next, { type: 'edit', rowId: row.id, columnId: column.id });
    return true;
  };

  const insertRow = (at: number) => {
    if (!createRow) return;
    const row = createRow();
    const next = [...rows];
    next.splice(at, 0, row);
    const id = getRowId(row);
    onChange(next, { type: 'insert', rowId: id, index: at });
    focusWanted.current = true;
    const col = Math.max(
      0,
      columns.findIndex((c) => isEditable(c, row)),
    );
    setActive({ rowId: id, row: at, col, columnId: columns[col]?.id });
    setStatus(null);
  };

  const duplicateAt = (index: number) => {
    const source = modelRows[index];
    if (!duplicateRow || !source) return;
    const copy = duplicateRow(source.original);
    const next = [...rows];
    next.splice(index + 1, 0, copy);
    const id = getRowId(copy);
    onChange(next, { type: 'duplicate', rowId: id, sourceId: source.id });
    focusWanted.current = true;
    setActive({ rowId: id, row: index + 1, col: activePos?.col ?? 0, columnId: activeColumn?.id });
  };

  const deleteAt = (index: number) => {
    const row = modelRows[index];
    if (!row) return;
    const action = props.rowAction ? props.rowAction(row.original) : props.fixedRows ? 'reset' : 'delete';
    if (!action) return;
    const next = rows.filter((_, i) => i !== index);
    onChange(next, { type: 'delete', rowId: row.id });
    if (action === 'reset') {
      // The row stays (it is reset, not removed): keep the focus on it.
      focusWanted.current = true;
      setActive({ rowId: row.id, row: index, col: activePos?.col ?? 0, columnId: activeColumn?.id });
      setStatus({ text: t('table.rowReset') });
      return;
    }
    const land = next[Math.min(index, next.length - 1)];
    if (land) {
      focusWanted.current = true;
      setActive({
        rowId: getRowId(land),
        row: Math.min(index, next.length - 1),
        col: activePos?.col ?? 0,
        columnId: activeColumn?.id,
      });
    } else setActive(null);
    setStatus({ text: t('table.rowDeleted') });
  };

  const moveRow = (index: number, by: -1 | 1) => {
    const to = index + by;
    const row = modelRows[index];
    if (!row || to < 0 || to >= rows.length) return;
    const next = [...rows];
    const [moved] = next.splice(index, 1);
    next.splice(to, 0, moved!);
    onChange(next, { type: 'move', rowId: row.id, to });
    focusWanted.current = true;
    setActive({ rowId: row.id, row: to, col: activePos?.col ?? 0, columnId: activeColumn?.id });
  };

  // ── editing ─────────────────────────────────────────────────────────────────────────────────
  const startEdit = (mode: EditMode, text?: string) => {
    if (
      readOnly ||
      !activePos ||
      !activeRow ||
      !activeColumn ||
      !isEditable(activeColumn, activeRow.original)
    )
      return;
    if (activeColumn.kind === 'checkbox') {
      toggleCheckbox();
      return;
    }
    setEditing({ mode, text: text ?? editText(activeColumn, activeRow.original) });
  };

  const toggleCheckbox = () => {
    if (!activePos || !activeRow || !activeColumn) return;
    setCell(activePos.row, activeColumn, { ok: true, value: !activeColumn.get(activeRow.original) });
  };

  /** Commits editor text; false (and the editor stays open with a message) if it does not parse. */
  const commitText = (text: string, option?: { value: string }): boolean => {
    if (!activePos || !activeRow || !activeColumn) return true;
    if (!option && text === editText(activeColumn, activeRow.original)) return true;
    const parsed: ParseResult = option
      ? { ok: true, value: option.value }
      : parseCell(activeColumn, text, activeRow.original);
    if (!parsed.ok) {
      setEditing((e) => (e ? { ...e, text, error: parsed.message } : e));
      return false;
    }
    return setCell(activePos.row, activeColumn, parsed);
  };

  const exitingRef = useRef(false);
  const onEditorExit = (exit: EditorExit) => {
    if (!activePos) return;
    if (exit.kind === 'cancel') {
      exitingRef.current = true;
      setEditing(null);
      focusWanted.current = true;
      return;
    }
    if (!commitText(exit.text, exit.option)) return;
    exitingRef.current = true;
    setEditing(null);
    setStatus(null);
    focusWanted.current = true;
    if (exit.move === 'none') return;
    const to = moveCell(activePos, exit.move, { rows: modelRows.length, cols: columns.length });
    if (to) focusCell(to);
  };

  const onEditorBlur = (text: string) => {
    if (exitingRef.current) {
      exitingRef.current = false;
      return;
    }
    if (!editing) return;
    const column = activeColumn;
    const ok = commitText(text);
    if (!ok && column && activeRow) {
      const parsed = parseCell(column, text, activeRow.original);
      if (!parsed.ok) setStatus({ text: `${column.header}: ${parsed.message}` });
    }
    setEditing(null);
  };

  // ── keyboard (cells; the editor handles its own keys) ──────────────────────────────────────
  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    if (editing || pending) return;
    const mod = e.ctrlKey || e.metaKey;
    const pos = activePos;

    // Row operations.
    if (readOnly) {
      // Navigation only.
    } else if (mod && e.key === 'Enter') {
      e.preventDefault();
      insertRow(pos ? pos.row + 1 : rows.length);
      return;
    }
    if (!pos) return;
    const action = activeColumn?.action;
    if (action && e.altKey && !mod && e.key === 'Enter' && activeRow) {
      if (action.available?.(activeRow.original) ?? true) {
        e.preventDefault();
        action.run(activeRow.original);
        return;
      }
    }
    if (readOnly) {
      // Navigation only.
    } else if (mod && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      duplicateAt(pos.row);
      return;
    }
    if (!readOnly && mod && e.key === 'Delete') {
      e.preventDefault();
      deleteAt(pos.row);
      return;
    }
    if (!readOnly && !fixed && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      moveRow(pos.row, e.key === 'ArrowUp' ? -1 : 1);
      return;
    }

    const move = navKey(e);
    if (move) {
      const to = moveCell(pos, move, { rows: modelRows.length, cols: columns.length });
      if (to) {
        e.preventDefault();
        focusCell(to);
      }
      // Tab past the last cell leaves the grid: let the browser move focus on.
      return;
    }

    const column = activeColumn;
    if (readOnly || !column || !isEditable(column, activeRow?.original)) return;
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEdit('edit');
    } else if (e.key === ' ' && column.kind === 'checkbox') {
      e.preventDefault();
      toggleCheckbox();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (activeRow) setCell(pos.row, column, parseCell(column, '', activeRow.original));
    } else if (e.key.length === 1 && !mod && !e.altKey) {
      e.preventDefault();
      if (column.kind === 'checkbox') {
        if (activeRow) setCell(pos.row, column, parseCell(column, e.key, activeRow.original));
      } else startEdit('replace', e.key);
    }
  };

  // ── clipboard ───────────────────────────────────────────────────────────────────────────────
  const onCopy = (e: ClipboardEvent<HTMLTableElement>) => {
    if (editing || !activeRow || !activeColumn) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', editText(activeColumn, activeRow.original));
  };

  const commitPaste = (fullGrid: string[][], mapping: PasteMapping, mode: PasteMode, startRow: number) => {
    // A table without `createRow` has a fixed set of rows: a paste fills them and ignores the rest.
    if (!createRow && mode === 'append') return;
    const grid = createRow ? fullGrid : fullGrid.slice(0, Math.max(0, rows.length - startRow));
    const result = applyPaste({
      columns: pasteColumns,
      rows,
      getRowId,
      createRow:
        createRow ??
        (() => {
          throw new Error('EditableTable: paste past the end needs createRow');
        }),
      grid,
      mapping,
      mode,
      startRow,
      finish: props.finishPasted,
    });
    if (result.rowIds.length === 0) return;
    onChange(result.rows, { type: 'paste', rowIds: result.rowIds });
    props.onPasted?.(result.rowIds, mapping, result.problems);
    const first = result.rowIds[0]!;
    const firstIndex = mode === 'append' ? rows.length : startRow;
    const target = mapping.targets.find((x) => x !== null) ?? undefined;
    const col = columns.findIndex((c) => c.id === target);
    focusWanted.current = true;
    setActive({ rowId: first, row: firstIndex, col: Math.max(0, col), columnId: target });
    const columnHeader = (id: string) => pasteColumns.find((c) => c.id === id)?.header ?? id;
    if (checks) {
      // A column with an open value (`unread`) reports the missing size itself, through the kernel.
      const kept = result.problems.filter((p) => !pasteColumns.find((c) => c.id === p.columnId)?.unread);
      reportPaste(
        checks,
        label,
        result.rowIds.flatMap((rowId) =>
          mapping.targets.flatMap((columnId) => (columnId ? [{ rowId, columnId }] : [])),
        ),
        kept.map((p) => ({
          rowId: p.rowId,
          columnId: p.columnId,
          column: columnHeader(p.columnId),
          text: p.text,
        })),
      );
    }
    const problems = result.problems.map((p) =>
      tf('paste.problemLine', { line: p.line, column: columnHeader(p.columnId), message: p.message }),
    );
    const text = plural(result.rowIds.length, 'paste.done.one', 'paste.done.other');
    setStatus({
      text: problems.length > 0 ? `${text} ${tf('paste.problems', { n: problems.length })}` : text,
      ...(problems.length > 0 && {
        details: [
          ...problems.slice(0, MAX_PROBLEMS_SHOWN),
          ...(problems.length > MAX_PROBLEMS_SHOWN ? ['…'] : []),
        ],
      }),
    });
  };

  const onPaste = (e: ClipboardEvent<HTMLTableElement>) => {
    if (pending || readOnly) return;
    const text = e.clipboardData.getData('text/plain');
    const isBlock = /[\t\r\n]/.test(text.replace(/\r?\n$/, ''));
    // Inside an open editor, a single value pastes as plain text into the input.
    if (editing && !isBlock) return;
    e.preventDefault();
    if (editing) {
      exitingRef.current = true;
      setEditing(null);
    }
    const cells = parseTsv(text);
    if (cells.length === 0) return;

    if (!isBlock) {
      if (!activePos || !activeRow || !activeColumn) return;
      if (isEditable(activeColumn, activeRow.original)) {
        setCell(activePos.row, activeColumn, parseCell(activeColumn, cells[0]![0]!, activeRow.original));
      }
      return;
    }
    pasteBlock(cells, activePos !== null && rows.length > 0);
  };

  /** A block of cells: a mapping used before is applied at once, else the user is asked. */
  const pasteBlock = (cells: string[][], canOverwrite: boolean) => {
    const grid = props.preparePaste?.(cells) ?? cells;
    const startColumnId = activeColumn && isEditable(activeColumn) ? activeColumn.id : undefined;
    const guess = guessMapping(pasteColumns, grid, startColumnId);
    const saved = mappings.get(mappingKey(grid, guess.hasHeader));
    // A remembered answer counts only while the new block looks the same: another vessel may be drawn differently.
    if (saved && createRow && saved.answer === guessAnswer(props.pasteQuestion, grid, saved)) {
      const key = mappingKey(grid, guess.hasHeader);
      commitPaste(grid, saved, canOverwrite ? 'overwrite' : 'append', activePos?.row ?? 0);
      setStatus((s) => (s ? { ...s, text: `${s.text} ${t('paste.savedMapping')}`, forgetKey: key } : s));
      return;
    }
    setPending({
      grid,
      mapping: guess,
      startColumnId,
      overwriteFrom: canOverwrite ? activePos!.row + 1 : undefined,
      container: tableRef.current?.closest('dialog') ?? null,
    });
  };

  const { registerPaste } = props;
  useLayoutEffect(() => {
    if (!registerPaste) return;
    registerPaste((text) => {
      const cells = parseTsv(text);
      if (cells.length > 0) pasteBlock(cells, false);
    });
    return () => registerPaste(null);
  });

  const onPasteApply = (mapping: PasteMapping, mode: PasteMode) => {
    if (!pending) return;
    const key = mappingKey(pending.grid, mapping.hasHeader);
    setMappings((m) => new Map(m).set(key, mapping));
    setPending(null);
    commitPaste(pending.grid, mapping, mode, (pending.overwriteFrom ?? 1) - 1);
  };

  const onPasteCancel = () => {
    setPending(null);
    focusWanted.current = true;
    setActive((a) => (a ? { ...a } : a));
  };

  // ── mouse and focus (delegated from cells) ───────────────────────────────────────────────────
  const cellFrom = (target: EventTarget): CellPos | null => {
    const el = (target as HTMLElement).closest?.('[data-cell]');
    const ref = el?.getAttribute('data-cell');
    if (!ref) return null;
    const [r, c] = ref.split(':').map(Number);
    return { row: r!, col: places.indexOf(c!) };
  };

  const onMouseDown = (e: MouseEvent<HTMLTableElement>) => {
    if (e.button !== 0) return;
    // Clicks inside the open editor (caret, option list) belong to the editor.
    if ((e.target as HTMLElement).closest?.('[data-editing]')) return;
    const pos = cellFrom(e.target);
    if (!pos) return;
    const already = activePos && activePos.row === pos.row && activePos.col === pos.col;
    focusCell(pos);
    const column = columns[pos.col];
    const row = modelRows[pos.row];
    // A click on the box of an already-focused checkbox cell toggles it.
    if (already && column?.kind === 'checkbox' && row && isEditable(column, row.original)) {
      setCell(pos.row, column, { ok: true, value: !column.get(row.original) });
    }
  };

  const onDoubleClick = (e: MouseEvent<HTMLTableElement>) => {
    const pos = cellFrom(e.target);
    if (!pos || editing) return;
    const column = columns[pos.col];
    if (column?.kind === 'checkbox') return;
    startEdit('edit');
  };

  const onFocus = (e: FocusEvent<HTMLTableElement>) => {
    const pos = cellFrom(e.target);
    if (!pos) return;
    const row = modelRows[pos.row];
    if (row && (activePos?.row !== pos.row || activePos.col !== pos.col)) {
      setActive({ rowId: row.id, row: pos.row, col: pos.col, columnId: columns[pos.col]?.id });
    }
    props.onRowHover?.(row?.id);
    if (row) props.onRowFocus?.(row.id);
  };

  // ── render ─────────────────────────────────────────────────────────────────────────────────
  const activeError = activeRow ? errors.get(activeRow.id)?.[activePos!.col] : undefined;
  const activeBasis = activeRow && activeColumn ? shownBasis(activeColumn, activeRow.original) : undefined;
  const canDuplicate = duplicateRow !== undefined;
  const rowActions = useMemo(
    () => (readOnly ? null : { duplicate: canDuplicate, fixed }),
    [readOnly, canDuplicate, fixed],
  );
  // Row buttons call the latest handlers through refs, so memoised rows keep stable props.
  const duplicateAtRef = useRef(duplicateAt);
  const deleteAtRef = useRef(deleteAt);
  const moveRowRef = useRef(moveRow);
  const putBackRef = useRef((_index: number, _col: number) => {});
  const onRowHoverRef = useRef(props.onRowHover);
  useLayoutEffect(() => {
    duplicateAtRef.current = duplicateAt;
    deleteAtRef.current = deleteAt;
    moveRowRef.current = moveRow;
    putBackRef.current = (index, col) => {
      const column = columns[col];
      if (!column) return;
      setCell(index, column, { ok: true, value: null });
      focusCell({ row: index, col });
    };
    onRowHoverRef.current = props.onRowHover;
  });
  const handlers = useMemo<RowHandlers>(
    () => ({
      duplicate: (i) => duplicateAtRef.current(i),
      remove: (i) => deleteAtRef.current(i),
      move: (i, by) => moveRowRef.current(i, by),
      putBack: (i, col) => putBackRef.current(i, col),
      hover: (id) => onRowHoverRef.current?.(id),
    }),
    [],
  );

  const actionsWidth = props.rowAction
    ? ROW_ACTION_WIDTH
    : props.keepOrder
      ? COPY_DELETE_WIDTH
      : ACTIONS_WIDTH;
  const totalWidth =
    columns.reduce((w, c) => w + (c.width ?? DEFAULT_WIDTH), 0) + (readOnly ? 0 : actionsWidth);
  const pins = useMemo(() => pinnedAt(columns), [columns]);
  const tabbable: CellPos = activePos ?? { row: 0, col: 0 };

  return (
    <div
      className={`${styles.root} ${props.className ?? ''}`}
      data-schedule=""
      data-density={props.density ?? 'default'}
    >
      {/* An empty table has no focusable cell; if its box still scrolls, the box itself must be reachable (axe
          scrollable-region-focusable). With rows, the grid's own roving tab stop does that. */}
      <div
        className={styles.scroller}
        tabIndex={rows.length === 0 ? 0 : undefined}
        style={pins.width === undefined ? undefined : { scrollPaddingInlineEnd: pins.width }}
      >
        <table
          ref={tableRef}
          role="grid"
          aria-label={label}
          aria-rowcount={rows.length + 1}
          aria-colcount={props.columns.length + (readOnly ? 0 : 1)}
          aria-readonly={readOnly || undefined}
          className={styles.grid}
          // Widths are set through the CSSOM (React's style prop), which the strict CSP allows.
          style={{ width: '100%', minWidth: totalWidth }}
          onKeyDown={onKeyDown}
          onCopy={onCopy}
          onPaste={onPaste}
          onMouseDown={onMouseDown}
          onDoubleClick={onDoubleClick}
          onFocus={onFocus}
        >
          <colgroup>
            {columns.map((c) => (
              <col key={c.id} style={{ width: colWidth(c) }} />
            ))}
            {!readOnly && <col style={{ width: actionsWidth }} />}
            {/* Filler: takes the spare width so the header and row lines run to the edge. */}
            <col />
          </colgroup>
          <thead>
            <tr aria-rowindex={1}>
              {columns.map((c, i) => (
                <th
                  key={c.id}
                  scope="col"
                  aria-colindex={places[i]! + 1}
                  className={styles.th}
                  data-pinned={pins.ends[i] !== undefined || undefined}
                  style={pins.ends[i] === undefined ? undefined : { insetInlineEnd: pins.ends[i] }}
                  data-align={columnAlign(c)}
                  title={c.description}
                >
                  <span className={styles.thLabel}>{c.header}</span>
                  {c.unit && <span className={styles.thUnit}>{c.unit}</span>}
                </th>
              ))}
              {!readOnly && (
                <th scope="col" aria-colindex={props.columns.length + 1} className={styles.th}>
                  <span className="visually-hidden">{t('table.rowActions')}</span>
                </th>
              )}
              <th role="presentation" className={styles.th} />
            </tr>
          </thead>
          <tbody>
            {modelRows.map((r, i) => {
              const isActiveRow = activePos?.row === i;
              return (
                <Row<R>
                  key={r.id}
                  uid={uid}
                  row={r.original}
                  rowId={r.id}
                  index={i}
                  last={i === modelRows.length - 1}
                  columns={columns}
                  places={places}
                  count={props.columns.length}
                  ends={pins.ends}
                  errors={errors.get(r.id) ?? NO_ERRORS}
                  activeCol={isActiveRow ? activePos!.col : -1}
                  tabbableCol={tabbable.row === i ? tabbable.col : -1}
                  highlighted={props.highlightRowId === r.id}
                  tone={props.rowTone?.(r.original)}
                  editor={
                    isActiveRow && editing && activeColumn ? (
                      <CellEditor
                        label={activeColumn.header}
                        initialText={editing.text}
                        mode={editing.mode}
                        options={activeColumn.kind === 'select' ? (activeColumn.options ?? []) : undefined}
                        suggestions={activeColumn.suggestions}
                        error={editing.error ?? activeError}
                        errorId={`${uid}-msg`}
                        align={columnAlign(activeColumn)}
                        onExit={onEditorExit}
                        onBlurCommit={onEditorBlur}
                      />
                    ) : null
                  }
                  actions={rowActions}
                  rowAction={
                    props.rowAction ? props.rowAction(r.original) : props.fixedRows ? 'reset' : 'delete'
                  }
                  handlers={handlers}
                />
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className={styles.empty}>
            <p>{props.emptyHint ?? t('table.empty')}</p>
            {props.pasteBox && createRow && (
              <button type="button" className={styles.button} onClick={() => setBoxOpen(true)}>
                <ClipboardPaste aria-hidden="true" />
                {t('paste.fromExcel')}
              </button>
            )}
            {createRow && (
              <button
                type="button"
                className={`${styles.button} ${styles.primary}`}
                onClick={() => insertRow(0)}
              >
                <Plus aria-hidden="true" />
                {t('table.addRow')}
              </button>
            )}
          </div>
        )}
      </div>

      <div className={styles.status}>
        <span className="num">
          {plural(rows.length, 'table.rowCount.one', 'table.rowCount.other')}
          {/* In a section tab the workbench's strip counts, warnings apart from errors (ADR-0120). */}
          {!checks && errorCount > 0 && (
            <span className={styles.errorCount}>
              {' · '}
              {plural(errorCount, 'table.errorCount.one', 'table.errorCount.other')}
            </span>
          )}
        </span>
        {(hidden.length > 0 || all) && rows.length > 0 && (
          <button
            type="button"
            className={styles.link}
            title={
              all
                ? t('table.fewerColumnsTitle')
                : tf('table.moreColumnsTitle', { columns: hidden.map((c) => c.header).join(', ') })
            }
            onClick={toggle}
          >
            {all ? t('table.fewerColumns') : tf('table.moreColumns', { n: hidden.length })}
          </button>
        )}
        <div className={styles.message} aria-live="polite" id={`${uid}-msg`}>
          {editing?.error ??
            activeError ??
            (activeBasis ? `${t('table.basis')}: ${activeBasis}` : undefined) ??
            status?.text}
          {!editing && !activeError && !activeBasis && status?.forgetKey && (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                const key = status.forgetKey!;
                setMappings((m) => {
                  const next = new Map(m);
                  next.delete(key);
                  return next;
                });
                setStatus(null);
              }}
            >
              {t('paste.forgetMapping')}
            </button>
          )}
          {!editing && !activeError && !activeBasis && status?.details && (
            <ul className={styles.details}>
              {status.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
        </div>
        <span
          className={styles.shortcuts}
          title={t('table.shortcuts')}
          aria-label={t('table.shortcuts')}
          role="note"
        >
          <Keyboard aria-hidden="true" />
        </span>
        {props.pasteBox && createRow && rows.length > 0 && (
          <button type="button" className={styles.button} onClick={() => setBoxOpen(true)}>
            <ClipboardPaste aria-hidden="true" />
            {t('paste.fromExcel')}
          </button>
        )}
        {createRow && rows.length > 0 && (
          <button
            type="button"
            className={styles.button}
            title={t('table.addRowTitle')}
            onClick={() => insertRow(activePos ? activePos.row + 1 : rows.length)}
          >
            <Plus aria-hidden="true" />
            {t('table.addRow')}
          </button>
        )}
      </div>

      {boxOpen && props.pasteBox && (
        <PasteBox
          {...props.pasteBox}
          onClose={() => setBoxOpen(false)}
          onNext={(text) => {
            setBoxOpen(false);
            const cells = parseTsv(text);
            // After the window has closed: the next one takes the focus from the page, not from this one.
            if (cells.length > 0) setTimeout(() => pasteBlock(cells, false));
          }}
        />
      )}

      {pending && (
        <PasteDialog
          tableLabel={label}
          columns={pasteColumns}
          grid={pending.grid}
          initial={pending.mapping}
          startColumnId={pending.startColumnId}
          overwriteFrom={pending.overwriteFrom}
          canAppend={createRow !== undefined}
          question={props.pasteQuestion}
          onApply={onPasteApply}
          onCancel={onPasteCancel}
          container={pending.container}
        />
      )}
    </div>
  );
}

/** The basis shown on a cell: of a computed one, and of a typed one while its value is marked as worked out. */
const shownBasis = <R,>(column: Column<R>, row: R): string | undefined => {
  const basis = column.kind === 'computed' || column.mark?.(row) ? column.basis?.(row) : undefined;
  return basis === undefined ? undefined : plainBasis(basis);
};

const ACTIONS_WIDTH = 168;
/** One labelled button (`rowAction`). */
const ROW_ACTION_WIDTH = 92;
/** Copy and delete (`keepOrder`). */
const COPY_DELETE_WIDTH = 108;
const noChange = (): void => {};
const DEFAULT_WIDTH = 96;

/** Head padding (10 px each side) plus a hair, so a head word never meets the column rule. */
const HEAD_PAD = 22;

/**
 * Column width: the declared width, but never narrower than the head's longest word set in the style's label type
 * (`--label-char-w` is that style's capital advance), so heads wrap between words and are never cut with an ellipsis.
 */
function colWidth(c: { width?: number; header: unknown }): string | number {
  const w = c.width ?? DEFAULT_WIDTH;
  if (typeof c.header !== 'string') return w;
  const longest = c.header.split(/\s+/).reduce((m, word) => Math.max(m, word.length), 0);
  if (longest === 0) return w;
  return `max(${w}px, calc(var(--label-char-w) * ${longest} + ${HEAD_PAD}px))`;
}

/** Where the pinned columns stop at the right edge: each leaves room for the pinned ones after it. */
function pinnedAt<R>(columns: readonly Column<R>[]): {
  ends: (string | undefined)[];
  width: string | undefined;
} {
  let after: string[] = [];
  const sum = () => (after.length === 0 ? '0px' : `calc(${after.join(' + ')})`);
  const ends = [...columns].reverse().map((c) => {
    if (!c.pinned) return undefined;
    const end = sum();
    const w = colWidth(c);
    after = [...after, typeof w === 'number' ? `${w}px` : w];
    return end;
  });
  return { ends: ends.reverse(), width: after.length === 0 ? undefined : sum() };
}

/** Where the active column is now; a column that has gone leaves its neighbour active. */
function columnIndex<R>(columns: readonly Column<R>[], active: Active): number {
  const i = columns.findIndex((c) => c.id === active.columnId);
  return i >= 0 ? i : Math.max(0, Math.min(active.col, columns.length - 1));
}

const NO_ERRORS: (string | undefined)[] = [];

// ── one row ──────────────────────────────────────────────────────────────────────────────────

interface RowHandlers {
  duplicate: (index: number) => void;
  remove: (index: number) => void;
  move: (index: number, by: -1 | 1) => void;
  putBack: (index: number, col: number) => void;
  hover: (rowId: string | undefined) => void;
}

interface RowProps<R> {
  uid: string;
  row: R;
  rowId: string;
  index: number;
  last: boolean;
  columns: readonly Column<R>[];
  /** Place of each shown column among all columns of the table. */
  places: readonly number[];
  /** Number of all columns, shown or not. */
  count: number;
  /** Distance from the right edge of each pinned column. */
  ends: readonly (string | undefined)[];
  errors: readonly (string | undefined)[];
  /** Column of the active cell when it is in this row, else -1. */
  activeCol: number;
  /** Column that takes Tab focus into the grid when it is in this row, else -1. */
  tabbableCol: number;
  highlighted: boolean;
  tone: RowTone | undefined;
  editor: ReactNode;
  /** Null in a read-only grid: no actions cell. */
  actions: { duplicate: boolean; fixed: boolean } | null;
  /** The row's own button. */
  rowAction: 'delete' | 'reset' | undefined;
  handlers: RowHandlers;
}

/**
 * A table cell that washes in the accent when the text it shows changes after an edit (UI-DESIGN §3, `.td`, the
 * wash of `styles/motion.css`). `shown` is the displayed text, undefined while the cell is being edited.
 */
function WashTd({ shown, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { shown: string | undefined }) {
  const wash = useChangeWash(shown);
  return <td data-wash={wash} {...rest} />;
}

function cellText<R>(c: Column<R>, row: R): string {
  return c.kind === 'checkbox' ? String(c.get(row) === true) : formatCell(c, row);
}

function RowView<R>(p: RowProps<R>) {
  const { row, index, columns, errors, activeCol } = p;
  return (
    <tr
      aria-rowindex={index + 2}
      className={styles.tr}
      data-active={activeCol >= 0 || undefined}
      data-highlighted={p.highlighted || undefined}
      data-tone={p.tone}
      onMouseEnter={() => p.handlers.hover(p.rowId)}
      onMouseLeave={() => p.handlers.hover(undefined)}
    >
      {columns.map((c, col) => {
        const error = errors[col];
        const isActive = col === activeCol;
        const editing = isActive && p.editor !== null;
        const computed = c.kind === 'computed';
        const basis = shownBasis(c, row);
        const mark = c.mark?.(row);
        const tipId = `${p.uid}-tip-${index}-${col}`;
        const tip = error ?? basis;
        const own = c.own?.(row);
        return (
          <WashTd
            key={c.id}
            shown={editing ? undefined : cellText(c, row)}
            role="gridcell"
            aria-colindex={p.places[col]! + 1}
            data-cell={`${index}:${p.places[col]}`}
            data-pinned={p.ends[col] !== undefined || undefined}
            style={p.ends[col] === undefined ? undefined : { insetInlineEnd: p.ends[col] }}
            data-align={columnAlign(c)}
            data-kind={c.kind}
            data-active={isActive || undefined}
            data-editing={editing || undefined}
            data-flip={p.last && index > 0 ? true : undefined}
            tabIndex={col === p.tabbableCol && !editing ? 0 : -1}
            aria-invalid={error ? true : undefined}
            aria-readonly={!isEditable(c, row) || undefined}
            data-own={own ? true : undefined}
            aria-describedby={tip && !editing ? tipId : undefined}
            className={`${styles.td} ${error ? styles.invalid : ''} ${c.kind === 'number' || computed ? 'num' : ''}`}
          >
            {own?.was !== undefined && !editing && (
              <button
                type="button"
                tabIndex={-1}
                className={styles.was}
                aria-label={tf('table.putBack', { value: own.was, column: c.header })}
                title={tf('table.putBack', { value: own.was, column: c.header })}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  p.handlers.putBack(index, col);
                }}
              >
                {tf('table.was', { value: own.was })}
              </button>
            )}
            {editing ? (
              p.editor
            ) : c.kind === 'checkbox' ? (
              <span className={styles.check} data-checked={c.get(row) === true || undefined}>
                {c.get(row) === true && <Check aria-hidden="true" />}
                <span className="visually-hidden">{formatCell(c, row)}</span>
              </span>
            ) : (
              <span className={styles.text} data-empty={formatCell(c, row) === EMPTY_TEXT || undefined}>
                {formatCell(c, row)}
              </span>
            )}
            {mark && !editing && (
              <span className={styles.mark}>
                <span aria-hidden="true">{mark.sign}</span>
                <span className="visually-hidden"> {mark.label}</span>
              </span>
            )}
            {c.action && !editing && (c.action.available?.(row) ?? true) && (
              <button
                type="button"
                tabIndex={-1}
                className={styles.cellAction}
                data-icon={c.action.icon}
                data-active={c.action.active?.(row) || undefined}
                aria-label={(c.action.active?.(row) && c.action.activeLabel) || c.action.label}
                title={(c.action.active?.(row) && c.action.activeLabel) || c.action.label}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  c.action!.run(row);
                }}
              >
                {c.action.icon === 'open' ? (
                  <ExternalLink aria-hidden="true" />
                ) : (
                  <Calculator aria-hidden="true" />
                )}
              </button>
            )}
            {tip && !editing && (
              <span id={tipId} role="tooltip" className={error ? styles.tipError : styles.tip}>
                {error ?? `${t('table.basis')}: ${basis}`}
              </span>
            )}
          </WashTd>
        );
      })}
      {p.actions && (
        <td role="gridcell" aria-colindex={p.count + 1} className={styles.actions}>
          <span className={styles.actionBar}>
            {p.actions.duplicate && (
              <button
                type="button"
                tabIndex={-1}
                className={styles.iconButton}
                aria-label={t('table.duplicateRow')}
                title={t('table.duplicateRow')}
                onClick={() => p.handlers.duplicate(index)}
              >
                <Copy aria-hidden="true" />
              </button>
            )}
            {!p.actions.fixed && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  className={styles.iconButton}
                  aria-label={t('table.moveUp')}
                  title={t('table.moveUp')}
                  disabled={index === 0}
                  onClick={() => p.handlers.move(index, -1)}
                >
                  <ArrowUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  className={styles.iconButton}
                  aria-label={t('table.moveDown')}
                  title={t('table.moveDown')}
                  disabled={p.last}
                  onClick={() => p.handlers.move(index, 1)}
                >
                  <ArrowDown aria-hidden="true" />
                </button>
              </>
            )}
            {/* Destructive actions are never icon-only (UI-DESIGN §3). */}
            {p.rowAction && (
              <button
                type="button"
                tabIndex={-1}
                className={styles.deleteButton}
                title={t(p.rowAction === 'reset' ? 'table.resetRowTitle' : 'table.deleteRowTitle')}
                onClick={() => p.handlers.remove(index)}
              >
                {p.rowAction === 'reset' ? <RotateCcw aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                {t(p.rowAction === 'reset' ? 'table.resetRow' : 'table.deleteRow')}
              </button>
            )}
          </span>
        </td>
      )}
      <td role="presentation" className={styles.filler} />
    </tr>
  );
}

/** Re-render a row only when something it shows changed; messages compare by value. */
function sameRowProps<R>(a: RowProps<R>, b: RowProps<R>): boolean {
  return (
    a.row === b.row &&
    a.index === b.index &&
    a.last === b.last &&
    a.columns === b.columns &&
    a.activeCol === b.activeCol &&
    a.tabbableCol === b.tabbableCol &&
    a.highlighted === b.highlighted &&
    a.tone === b.tone &&
    a.editor === b.editor &&
    a.actions === b.actions &&
    a.rowAction === b.rowAction &&
    a.handlers === b.handlers &&
    sameErrors(a.errors, b.errors)
  );
}

const Row = memo(RowView, sameRowProps) as typeof RowView;
