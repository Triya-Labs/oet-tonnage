// Which columns a table shows (ADR-0147): a column that says nothing in any row is left out, so the weight and the
// material stay on a small screen. "More columns" brings them all back until it is pressed again.
import { useMemo, useState } from 'react';
import { useUiStore } from '../../store/ui';
import { validateCell, type Column } from './columns';

const blank = <R>(c: Column<R>, row: R): boolean => {
  if (c.empty) return c.empty(row);
  const v = c.get(row);
  return v === null || v === '' || v === false;
};

/** True while the column has nothing to say: no row uses it, or it is optional and empty, and nothing is wrong in it. */
export function idle<R>(c: Column<R>, rows: readonly R[]): boolean {
  if (!c.optional && !c.used) return false;
  return rows.every(
    (row) =>
      blank(c, row) && (c.optional || c.used?.(row) === false) && validateCell(c, row, rows) === undefined,
  );
}

export interface ShownColumns<R> {
  columns: readonly Column<R>[];
  /** Place of each shown column among all columns. */
  places: readonly number[];
  hidden: readonly Column<R>[];
  /** The user asked for all columns. */
  all: boolean;
  toggle: () => void;
}

export function useShownColumns<R>(
  columns: readonly Column<R>[],
  rows: readonly R[],
  table: string,
  /** The equipment the table belongs to: what was shown for one says nothing about the next. */
  owner: string | undefined,
): ShownColumns<R> {
  const all = useUiStore((s) => s.allColumns.includes(table));
  const toggle = useUiStore((s) => s.toggleAllColumns);
  // An optional column that was in use stays while the table is open: emptying its last cell does not take it away.
  const [kept, setKept] = useState<{ owner: string | undefined; ids: readonly string[] }>({ owner, ids: [] });
  const ids = kept.owner === owner ? kept.ids : [];
  const shown = columns.filter((c) => all || ids.includes(c.id) || !idle(c, rows)).map((c) => c.id);
  const optional = shown.filter((id) => !all && columns.find((c) => c.id === id)?.optional);
  if (kept.owner !== owner || optional.some((id) => !ids.includes(id)))
    setKept({ owner, ids: [...new Set([...ids, ...optional])] });
  const key = shown.join('|');
  return useMemo(() => {
    const on = new Set(key.split('|'));
    const places = columns.flatMap((c, i) => (on.has(c.id) ? [i] : []));
    return {
      columns: places.length === columns.length ? columns : places.map((i) => columns[i]!),
      places,
      hidden: columns.filter((c) => !on.has(c.id)),
      all,
      toggle: () => toggle(table),
    };
  }, [columns, key, all, toggle, table]);
}
