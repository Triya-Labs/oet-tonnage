// Support size tables of the data book (ADR-0123, ADR-0124): the lookup tables inside the built-in supports. Either
// Tonnage's general sizes with single cells changed, or the company's own table, started from the general sizes or blank.
// A row serves vessels up to its limit; the kernel keys the same row on where it starts (KERNEL §15.8).
import type { LookupTable, Part, SizeTable } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { layerOf, sameValue, withLayer, type BookData, type BookLayer, type BookScope } from './layers';
import type { BookColumn, BookRow, BookTable, BookValue } from './table';

/** Rows start this far above the limit of the row before, mm (as the built-in tables do). */
const STEP = 0.001;
export const LIMIT = 'upTo';

type Row = SizeTable['rows'][number];

/** A row by the limit it serves up to; `null`: and larger. */
interface LimitRow {
  upTo: number | null;
  values: Record<string, number>;
  sections: Record<string, string>;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

const limits = (rows: readonly Row[], last?: number): LimitRow[] =>
  rows.map((r, i) => ({
    upTo: rows[i + 1] ? round(rows[i + 1]!.key - STEP) : (last ?? null),
    values: { ...r.values },
    sections: { ...r.sections },
  }));

/** Rows in order of their limit, keyed as the kernel looks them up, and the limit of the last one. */
function keyed(rows: readonly LimitRow[]): Pick<SizeTable, 'rows' | 'upTo'> {
  const sorted = [...rows].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  const last = sorted.at(-1)?.upTo;
  return {
    rows: sorted.map((r, i) => ({
      key: i === 0 ? 0 : round(sorted[i - 1]!.upTo! + STEP),
      values: r.values,
      ...(Object.keys(r.sections).length > 0 ? { sections: r.sections } : {}),
    })),
    ...(last === null || last === undefined ? {} : { upTo: last }),
  };
}

const ownOf = (layer: BookLayer, name: string) => layer.sizes.find((s) => s.table === name);

const withSizes = (data: BookData, scope: BookScope, name: string, next: SizeTable | undefined): BookData => {
  const layer = layerOf(data, scope);
  const sizes = layer.sizes.filter((s) => s.table !== name);
  return withLayer(data, scope, { ...layer, sizes: next ? [...sizes, next] : sizes });
};

/** Single changed sizes laid over a table. */
const over = (rows: readonly Row[], changes: SizeTable | undefined): Row[] =>
  rows.map((r) => {
    const c = changes?.rows.find((x) => x.key === r.key);
    return c
      ? { key: r.key, values: { ...r.values, ...c.values }, sections: { ...r.sections, ...c.sections } }
      : r;
  });

export interface SizeSpec {
  id: string;
  name: string;
  title: string;
  source: string;
  part: Part;
  /** Lookup table in the part. */
  table: string;
  /** The limit column and then one column per size. */
  columns: readonly BookColumn[];
  /** Sizes that go with a typed one (a leg is a steel section or a pipe). */
  along?: (column: string, value: BookValue) => Readonly<Record<string, number>>;
}

export function sizeTable(spec: SizeSpec): BookTable {
  const name = spec.table;
  const builtin: LookupTable = spec.part.tables!.find((x) => x.name === name)!;
  /** The standard file of the project that has this table; the last one read wins, as in the kernel (KERNEL §15.6). */
  const standardOf = (data: BookData, scope: BookScope) =>
    scope === 'all'
      ? undefined
      : data.standards
          ?.filter((p) => p.tables.some((x) => x.name === name && x.keyInput === builtin.keyInput))
          .at(-1);
  const generalOf = (data: BookData, scope: BookScope): LookupTable =>
    standardOf(data, scope)?.tables.find((x) => x.name === name) ?? builtin;
  const sectionNames = new Set((spec.part.sections ?? []).map((s) => s.name));

  const get = (r: LimitRow | Row, column: string): BookValue =>
    (sectionNames.has(column) ? r.sections?.[column] : r.values[column]) ?? null;
  const put = <R extends { values: Record<string, number>; sections?: Record<string, string> | undefined }>(
    r: R,
    column: string,
    value: BookValue | undefined,
  ): R => {
    const values = { ...r.values };
    const sections = { ...r.sections };
    if (value === null || value === undefined) {
      delete values[column];
      delete sections[column];
    } else if (sectionNames.has(column)) sections[column] = String(value);
    else values[column] = Number(value);
    const { sections: _s, ...rest } = { ...r, values };
    return (Object.keys(sections).length > 0 ? { ...rest, sections } : rest) as R;
  };

  /** The company table a scope uses, and the rows under single changes of the scope. */
  const seen = (data: BookData, scope: BookScope) => {
    const mine = ownOf(layerOf(data, scope), name);
    const all = scope === 'project' ? ownOf(data.all, name) : undefined;
    if (mine?.whole) return { state: 'own' as const, mine, rows: mine.rows, upTo: mine.upTo };
    if (all?.whole) return { state: 'all' as const, mine, rows: all.rows, upTo: all.upTo };
    const general = generalOf(data, scope);
    return { state: 'general' as const, mine, rows: over(general.rows, all), upTo: general.upTo };
  };

  const table: BookTable = {
    id: spec.id,
    name: spec.name,
    title: spec.title,
    source: spec.source,
    columns: spec.columns,
    rows: (data, scope) => {
      const { state, mine, rows, upTo } = seen(data, scope);
      const now = state === 'own' ? rows : over(rows, mine);
      const at = limits(now, upTo);
      const general = generalOf(data, scope);
      return now.map((r, i): BookRow => {
        const limit = at[i]!.upTo;
        const cells = (from: Row) =>
          Object.fromEntries([
            [LIMIT, limit],
            ...spec.columns.filter((c) => c.id !== LIMIT).map((c) => [c.id, get(from, c.id)]),
          ]) as Record<string, BookValue>;
        if (state === 'own') return { id: String(limit), cells: cells(r), builtin: cells(r), added: scope };
        const under = state === 'all' ? rows[i]! : general.rows[i]!;
        return { id: String(r.key), cells: cells(r), builtin: cells(under) };
      });
    },
    set: (data, scope, row, column, value, newId) => {
      const { state, mine, rows, upTo } = seen(data, scope);
      const extra = value === null ? {} : (spec.along?.(column, value) ?? {});
      if (state === 'own') {
        let next = limits(rows, upTo);
        const i = next.findIndex((r) => String(r.upTo) === row.id);
        if (i < 0) return { ok: true, data };
        if (column === LIMIT) {
          if (next.some((r, j) => j !== i && r.upTo === value))
            return { ok: false, column, message: t('dataBook.error.limit') };
          next = next.map((r, j) => (j === i ? { ...r, upTo: value as number | null } : r));
        } else {
          let r = put(next[i]!, column, value);
          for (const [c, v] of Object.entries(extra)) r = put(r, c, v);
          next = next.map((x, j) => (j === i ? { ...r, sections: r.sections ?? {} } : x));
        }
        const { upTo: _u, ...rest } = mine!;
        return { ok: true, data: withSizes(data, scope, name, { ...rest, ...keyed(next) }) };
      }
      if (column === LIMIT) return { ok: false, column, message: t('dataBook.error.companyFirst') };
      const key = Number(row.id);
      const under = rows.find((r) => r.key === key);
      if (!under) return { ok: true, data };
      const base = state === 'all' ? under : generalOf(data, scope).rows.find((r) => r.key === key)!;
      let changes: Row = mine?.rows.find((r) => r.key === key) ?? { key, values: {} };
      for (const [c, v] of Object.entries({ ...extra, [column]: value })) {
        const wanted = v ?? get(base, c);
        changes = put(changes, c, wanted === null || sameValue(wanted, get(under, c)) ? null : wanted);
      }
      const kept = [
        ...(mine?.rows.filter((r) => r.key !== key) ?? []),
        ...(Object.keys(changes.values).length + Object.keys(changes.sections ?? {}).length > 0
          ? [changes]
          : []),
      ].sort((a, b) => a.key - b.key);
      return {
        ok: true,
        data: withSizes(
          data,
          scope,
          name,
          kept.length > 0
            ? { ...(mine ?? { id: newId(), table: name, whole: false }), rows: kept }
            : undefined,
        ),
      };
    },
    canAdd: (data, scope) => seen(data, scope).state === 'own',
    add: (data, scope, cells, newId) => {
      const { mine, rows, upTo, state } = seen(data, scope);
      const limit = cells[LIMIT];
      if (state !== 'own') return { ok: false, message: t('dataBook.error.companyFirst') };
      if (typeof limit !== 'number')
        return {
          ok: false,
          column: LIMIT,
          message: t('dataBook.error.fill', { column: spec.columns[0]!.header }),
        };
      const now = limits(rows, upTo);
      if (now.some((r) => r.upTo === limit))
        return { ok: false, column: LIMIT, message: t('dataBook.error.limit') };
      let r: LimitRow = { upTo: limit, values: {}, sections: {} };
      for (const [c, v] of Object.entries(cells)) if (c !== LIMIT) r = { ...r, ...put(r, c, v) };
      const { upTo: _u, ...rest } = mine ?? { id: newId(), table: name, whole: true };
      return { ok: true, data: withSizes(data, scope, name, { ...rest, ...keyed([...now, r]) }) };
    },
    remove: (data, scope, row) => {
      const { mine, rows, upTo, state } = seen(data, scope);
      if (state !== 'own') return data;
      const next = limits(rows, upTo).filter((r) => String(r.upTo) !== row.id);
      const { upTo: _u, ...rest } = mine!;
      return withSizes(data, scope, name, next.length > 0 ? { ...rest, ...keyed(next) } : undefined);
    },
    reset: (data, scope) => withSizes(data, scope, name, undefined),
    company: {
      state: (data, scope) => seen(data, scope).state,
      standard: (data, scope) => standardOf(data, scope)?.name,
      share: (data, newId) => {
        const mine = ownOf(layerOf(data, 'project'), name);
        if (!mine) return data;
        const all = ownOf(data.all, name);
        const next: SizeTable =
          mine.whole || !all
            ? { ...mine, id: all?.id ?? newId() }
            : {
                ...all,
                rows: all.whole
                  ? over(all.rows, mine)
                  : [
                      ...over(all.rows, mine),
                      ...mine.rows.filter((r) => !all.rows.some((x) => x.key === r.key)),
                    ].sort((a, b) => a.key - b.key),
              };
        return withSizes(withSizes(data, 'all', name, next), 'project', name, undefined);
      },
      fill: (data, scope, cells, newId) => {
        const refused: { row: number; message: string }[] = [];
        const next: LimitRow[] = [];
        cells.forEach((typed, row) => {
          const upTo = typeof typed[LIMIT] === 'number' ? typed[LIMIT] : null;
          if (next.some((r) => r.upTo === upTo))
            return refused.push({ row, message: t('dataBook.error.limit') });
          let r: LimitRow = { upTo, values: {}, sections: {} };
          for (const [c, v] of Object.entries(typed)) if (c !== LIMIT) r = { ...r, ...put(r, c, v) };
          next.push(r);
        });
        if (next.length === 0) return { data, refused };
        const id = ownOf(layerOf(data, scope), name)?.id ?? newId();
        return {
          data: withSizes(data, scope, name, { id, table: name, whole: true, ...keyed(next) }),
          refused,
        };
      },
      start: (data, scope, from, newId) => {
        const { mine, rows, upTo, state } = seen(data, scope);
        const now = state === 'own' ? rows : over(rows, mine);
        return withSizes(data, scope, name, {
          id: mine?.id ?? newId(),
          table: name,
          whole: true,
          ...(upTo === undefined ? {} : { upTo }),
          rows: from === 'copy' ? now.map((r) => ({ ...r })) : now.map((r) => ({ key: r.key, values: {} })),
        });
      },
    },
  };
  return table;
}
