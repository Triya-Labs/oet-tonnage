// What the section tables know and the kernel does not (PRD Q31, ADR-0120): cells whose value a column refuses,
// and pasted cells that could not be read. Tables report here while they are mounted; the workbench adds the
// reports to the kernel's diagnostics in one list. Session state only, nothing of it is saved.
import type { Equipment } from '@oet/tonnage-core';
import { createContext } from 'react';
import { create } from 'zustand';
import type { EditorTab } from './project';

/** A cell that shows an error in its table. */
export interface CellCheck {
  rowId: string;
  row: number;
  columnId: string;
  column: string;
  message: string;
}

/** A pasted cell that was not understood and kept its earlier (or default) value. */
export interface UnreadCell {
  rowId: string;
  columnId: string;
  column: string;
  text: string;
}

export interface TableChecks {
  equipmentId: string;
  tab: EditorTab;
  /** The rows the cells were checked against (`tabData`); a report from a closed tab counts only while they stand. */
  data: readonly unknown[];
  cells: readonly CellCheck[];
  unread: readonly UnreadCell[];
}

/** The parts of an equipment a tab edits. */
export function tabData(e: Equipment, tab: EditorTab): readonly unknown[] {
  switch (tab) {
    case 'elements':
    case 'custom':
    case 'exchanger':
    case 'tank':
      return [e.body, e.liquids];
    case 'insulation':
      return [e.insulation, e.lining];
    case 'settings':
      return [e.settingsOverride, e.formDefaultsOverride, e.allowanceOverride];
    default:
      return [e[tab]];
  }
}

export const sameData = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

interface ChecksState {
  tables: Readonly<Record<string, TableChecks>>;
  reportCells: (scope: ChecksScope, table: string, cells: readonly CellCheck[]) => void;
  /** After a paste: `written` cells were filled, so what was unread in them before is settled. */
  reportPaste: (
    scope: ChecksScope,
    table: string,
    written: readonly { rowId: string; columnId: string }[],
    unread: readonly UnreadCell[],
  ) => void;
  /** The user typed in the cell, or accepted the value it kept. */
  settle: (equipmentId: string, rowId: string, columnId: string) => void;
}

export interface ChecksScope {
  equipment: Equipment;
  tab: EditorTab;
}

/** Set around a section tab; tables outside one (dialogs, the library) report nothing. */
export const ChecksContext = createContext<ChecksScope | null>(null);

const keyOf = (s: ChecksScope, table: string) => `${s.equipment.id}|${s.tab}|${table}`;

const sameCells = (a: readonly CellCheck[], b: readonly CellCheck[]) =>
  a.length === b.length &&
  a.every((x, i) => {
    const y = b[i]!;
    return x.rowId === y.rowId && x.row === y.row && x.columnId === y.columnId && x.message === y.message;
  });

export const useChecksStore = create<ChecksState>()((set) => ({
  tables: {},
  reportCells: (scope, table, cells) =>
    set((s) => {
      const key = keyOf(scope, table);
      const old = s.tables[key];
      const data = tabData(scope.equipment, scope.tab);
      if (!old && cells.length === 0) return s;
      if (old && sameCells(old.cells, cells) && sameData(old.data, data)) return s;
      const next = {
        equipmentId: scope.equipment.id,
        tab: scope.tab,
        data,
        cells,
        unread: old?.unread ?? [],
      };
      return { tables: { ...s.tables, [key]: next } };
    }),
  reportPaste: (scope, table, written, unread) =>
    set((s) => {
      const key = keyOf(scope, table);
      const old = s.tables[key];
      if (!old && unread.length === 0) return s;
      const filled = new Set(written.map((w) => `${w.rowId}|${w.columnId}`));
      const kept = (old?.unread ?? []).filter((u) => !filled.has(`${u.rowId}|${u.columnId}`));
      const next = {
        equipmentId: scope.equipment.id,
        tab: scope.tab,
        data: old?.data ?? tabData(scope.equipment, scope.tab),
        cells: old?.cells ?? [],
        unread: [...kept, ...unread],
      };
      return { tables: { ...s.tables, [key]: next } };
    }),
  settle: (equipmentId, rowId, columnId) =>
    set((s) => {
      let changed = false;
      const tables = Object.fromEntries(
        Object.entries(s.tables).map(([key, t]) => {
          if (t.equipmentId !== equipmentId) return [key, t];
          const unread = t.unread.filter((u) => u.rowId !== rowId || u.columnId !== columnId);
          if (unread.length === t.unread.length) return [key, t];
          changed = true;
          return [key, { ...t, unread }];
        }),
      );
      return changed ? { tables } : s;
    }),
}));
