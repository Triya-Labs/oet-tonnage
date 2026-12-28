// Sizes from a table (M9 step 7, ADR-0145): a part of one's own that comes in standard sizes, one row per vessel size, as
// company standards print them. Each row serves up to its limit; the kernel keys the same row on where it starts
// (KERNEL §15.8). Pure edits of `Part.tables`.
import type { BindingValues, LookupTable, Part, PartInput } from '@oet/tonnage-core';
import { labelOf, namedSizes, settle, type NamedSize } from './sheet';

/** A row starts this far above the limit of the row before, mm (as the built-in tables do). */
const STEP = 0.001;

export interface TableRow {
  id: string;
  /** Largest size the row serves, or the size itself in a table that is matched exactly; `null`: and larger. */
  limit: number | null;
  /** Where the next row starts as stored; dropped when the limit is typed, so other rows keep their exact limits. */
  bound?: number | undefined;
  values: Readonly<Record<string, number>>;
  sections?: Readonly<Record<string, string>> | undefined;
}

const near = (v: number) => Math.round(v * 100) / 100;

export function rowsOfTable(table: LookupTable): TableRow[] {
  return table.rows.map((r, i): TableRow => {
    const bound = table.rows[i + 1]?.key;
    const limit =
      table.mode === 'exact' ? r.key : bound === undefined ? (table.upTo ?? null) : near(bound - STEP);
    return {
      id: `k${r.key}`,
      limit,
      ...(table.mode === 'step' && bound !== undefined ? { bound } : {}),
      values: r.values,
      ...(r.sections ? { sections: r.sections } : {}),
    };
  });
}

/** The table with these rows, in order of size, or `undefined` when two rows have the same limit or none is left. */
export function withRows(table: LookupTable, rows: readonly TableRow[]): LookupTable | undefined {
  const at = (r: TableRow) => r.limit ?? Infinity;
  const sorted = [...rows].sort((a, b) => at(a) - at(b));
  if (sorted.length === 0 || sorted.some((r, i) => i > 0 && at(sorted[i - 1]!) === at(r))) return undefined;
  if (table.mode === 'exact' && sorted.some((r) => r.limit === null)) return undefined;
  const first = table.rows[0]!.key;
  const starts = first < at(sorted[0]!) ? first : 0;
  const { upTo: _u, ...rest } = table;
  const last = sorted.at(-1)!.limit;
  return {
    ...rest,
    ...(table.mode === 'step' && last !== null ? { upTo: last } : {}),
    rows: sorted.map((r, i) => {
      const before = sorted[i - 1];
      const key =
        table.mode === 'exact' ? r.limit! : before ? (before.bound ?? before.limit! + STEP) : starts;
      return { key, values: { ...r.values }, ...(r.sections ? { sections: { ...r.sections } } : {}) };
    }),
  };
}

/** A further row: the sizes of the last one, a step larger. */
export function nextRow(table: LookupTable): TableRow {
  const rows = rowsOfTable(table);
  const limits = rows.flatMap((r) => (r.limit === null ? [] : [r.limit]));
  const last = limits.at(-1) ?? 1000;
  const step = last - (limits.at(-2) ?? last * 0.75);
  return { id: 'new', limit: near(last + step), values: rows.at(-1)!.values };
}

/** Names of the sizes a table gives. */
export const columnsOf = (table: LookupTable): string[] => [
  ...new Set(table.rows.flatMap((r) => Object.keys(r.values))),
];

/** Sizes the part takes from any of its tables. */
export const fromTables = (part: Part): Set<string> => new Set((part.tables ?? []).flatMap(columnsOf));

const setTables = (part: Part, tables: LookupTable[]): Part => {
  const { tables: _t, ...rest } = part;
  return tables.length > 0 ? { ...rest, tables } : rest;
};
/** The part with that table changed or taken out; the vessel size it is picked by comes and goes with it. */
export const setTable = (
  part: Part,
  name: string,
  next: LookupTable | undefined,
  bindings: BindingValues,
): Part =>
  settle(
    setTables(
      part,
      (part.tables ?? []).flatMap((x) => (x.name === name ? (next ? [next] : []) : [x])),
    ),
    bindings,
  );

/** Own sizes a table can give: typed ones, not worked out by a formula nor read from the vessel. */
export const tableSizes = (part: Part): PartInput[] =>
  part.inputs.filter(
    (i) =>
      i.binding === undefined &&
      i.formula === undefined &&
      !(part.tables ?? []).some((x) => x.keyInput === i.name),
  );

/** Sizes a row can be picked by: the vessel's, or an own size that neither a table nor a formula gives. */
export function keyChoices(part: Part, bindings: BindingValues, tank: boolean): NamedSize[] {
  const given = fromTables(part);
  return namedSizes(part, bindings, tank).filter((n) => !n.input?.formula && !given.has(n.name));
}

const modeFor = (part: Part, key: string): LookupTable['mode'] => {
  const unit = part.inputs.find((i) => i.name === key)?.unit;
  return unit === undefined || unit === 'mm' || unit === 'kg' ? 'step' : 'exact';
};

/** Another size to pick the row by; the rows keep their sizes. `size` is what it is now. */
export function withKey(part: Part, table: LookupTable, key: string, size: number): LookupTable {
  const mode = modeFor(part, key);
  if (mode === table.mode) return { ...table, keyInput: key };
  // "And larger" has no size of its own to match.
  const rows = rowsOfTable(table).filter((r) => mode === 'step' || r.limit !== null);
  const last = { ...rowsOfTable(table).at(-1)!, limit: size };
  const next = { ...table, keyInput: key, mode };
  return (
    withRows(next, rows.length > 0 ? rows : [last]) ?? { ...next, rows: [{ ...table.rows[0]!, key: size }] }
  );
}

/** The table with a size added (every row starts with what it is now) or taken out. */
export function withColumn(table: LookupTable, name: string, value: number | undefined): LookupTable {
  return {
    ...table,
    rows: table.rows.map((r) => {
      const { [name]: _drop, ...values } = r.values;
      return { ...r, values: value === undefined ? values : { ...values, [name]: value } };
    }),
  };
}

/** A new table: every own size that is still free, in one row that serves this vessel. */
export function addTable(
  part: Part,
  bindings: BindingValues,
  now: (name: string) => number | undefined,
): Part {
  const given = fromTables(part);
  const columns = tableSizes(part).filter((i) => !given.has(i.name));
  const choices = keyChoices(part, bindings, false);
  // What is welded inside goes by the inside diameter, what is outside by the outside one.
  const first = part.category.endsWith('-internal') ? 'shell.ID' : 'shell.OD';
  const key =
    choices.find((n) => n.binding === first) ??
    choices.find((n) => n.binding !== undefined) ??
    // A part that is not on a vessel with a shell picks its row by one of its own sizes.
    choices.find((n) => columns.length > 1 && n.name === columns[0]!.name);
  if (!key || columns.length === 0) return part;
  const size = (key.binding && bindings[key.binding]) ?? now(key.name) ?? 1000;
  const mode = key.binding ? 'step' : modeFor(part, key.name);
  const names = new Set((part.tables ?? []).map((x) => x.name));
  let name = 'own_sizes';
  for (let n = 2; names.has(name); n++) name = `own_sizes_${n}`;
  const limit = Math.ceil(size / 100) * 100;
  const table: LookupTable = {
    name,
    keyInput: key.name,
    mode,
    ...(mode === 'step' ? { upTo: limit } : {}),
    rows: [
      {
        key: mode === 'step' ? 0 : size,
        values: Object.fromEntries(
          columns.filter((i) => i.name !== key.name).map((i) => [i.name, now(i.name) ?? i.default]),
        ),
      },
    ],
  };
  return settle(setTables(part, [...(part.tables ?? []), table]), bindings);
}

/** The part without the table; its sizes stay what they are now. */
export function dropTable(
  part: Part,
  name: string,
  now: (name: string) => number | undefined,
  bindings: BindingValues,
): Part {
  const table = part.tables?.find((x) => x.name === name);
  if (!table) return part;
  const given = new Set(columnsOf(table));
  const next = setTable(part, name, undefined, bindings);
  return {
    ...next,
    inputs: next.inputs.map((i) => (given.has(i.name) ? { ...i, default: now(i.name) ?? i.default } : i)),
  };
}

/** Name of the size a table picks its row by. */
export const keyLabel = (part: Part, table: LookupTable, choices: readonly NamedSize[]): string => {
  const input = part.inputs.find((i) => i.name === table.keyInput);
  return choices.find((c) => c.name === table.keyInput)?.label ?? (input ? labelOf(input) : table.keyInput);
};
