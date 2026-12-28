// Project rules in the data book (ADR-0127): nozzle projection, allowances and cost rates. They live in the project's
// settings, so "this project" writes there; "all my projects" keeps starting values, which a new project copies.
import {
  CATEGORIES,
  COST_BUNDLE_CLASS,
  EQUIPMENT_TYPES,
  MATERIAL_FORMS,
  MATURITIES,
  canonicalJson,
  datasetKey,
  type Maturity,
  type MaterialForm,
  type RateCard,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import type { SelectOption } from '../components/table';
import type { StartingValues } from '../library/model';
import { defaultSettings } from '../store/defaults';
import { layerOf, withLayer, type BookData, type BookScope } from './layers';
import { readPipeSize, sizeNumber } from './pipeSizeText';
import type { BookChange, BookColumn, BookRow, BookTable, BookValue } from './table';

type Projection = NonNullable<StartingValues['projectionTable']>;
type Allowances = NonNullable<StartingValues['allowanceMatrix']>;
type Rules = StartingValues & { projectionTable: Projection; allowanceMatrix: Allowances };

const { projectionTable, allowanceMatrix } = defaultSettings();
const BUILT_IN: Rules = { projectionTable, allowanceMatrix };

/** The values a scope starts from: for a project the starting values of all projects. */
const under = (data: BookData, scope: BookScope): Rules =>
  scope === 'all' ? BUILT_IN : { ...BUILT_IN, ...data.all.rules };
/** A project holds its own rules from the day it is made, so rates it does not have are not shown as if it had them. */
const rulesOf = (data: BookData, scope: BookScope): Rules => ({
  ...BUILT_IN,
  ...layerOf(data, scope).rules,
});

/** Writes one rule. A project always holds its rules; the starting values keep only what is not built in. */
function withRule<K extends keyof StartingValues>(
  data: BookData,
  scope: BookScope,
  key: K,
  value: StartingValues[K],
): BookData {
  const layer = layerOf(data, scope);
  const { [key]: _drop, ...rest } = layer.rules ?? {};
  const asBuilt = scope === 'all' && canonicalJson(value ?? null) === canonicalJson(BUILT_IN[key] ?? null);
  return withLayer(data, scope, {
    ...layer,
    rules: value === undefined || asBuilt ? rest : { ...rest, [key]: value },
  });
}

const fill = (c: BookColumn): BookChange => ({
  ok: false,
  column: c.id,
  message: t('dataBook.error.fill', { column: c.header }),
});
const gap = (columns: readonly BookColumn[], cells: Readonly<Record<string, BookValue>>) =>
  columns.find((c) => (c.key || c.required) && !c.optional && (cells[c.id] ?? null) === null);

// ── nozzle projection ──────────────────────────────────────────────────────────────────────────

const sizeLabel = (nps: number): string => {
  const k = datasetKey('pipe.b36', [nps, 'STD']);
  return k.ok ? k.key.split('|')[0]! : String(nps);
};

const PROJECTION_COLUMNS: readonly BookColumn[] = [
  {
    id: 'upTo',
    header: t('dataBook.col.npsUpTo'),
    kind: 'text',
    key: true,
    width: 170,
    read: readPipeSize,
    show: (v) => `${v ?? ''}"`,
  },
  {
    id: 'projection',
    header: t('dataBook.col.projection'),
    description: t('dataBook.col.projectionHint'),
    kind: 'thickness',
    required: true,
    width: 200,
  },
];

export function projectionBook(): BookTable {
  const steps = (data: BookData, scope: BookScope) => rulesOf(data, scope).projectionTable;
  const write = (data: BookData, scope: BookScope, rows: Projection) =>
    withRule(
      data,
      scope,
      'projectionTable',
      [...rows].sort((a, b) => a.maxNps - b.maxNps),
    );
  const table: BookTable = {
    id: 'rules.projection',
    name: t('dataBook.projection.name'),
    title: t('dataBook.projection.title'),
    source: t('dataBook.projection.source'),
    columns: PROJECTION_COLUMNS,
    starting: true,
    rows: (data, scope) =>
      steps(data, scope).map((r): BookRow => {
        const upTo = sizeLabel(r.maxNps);
        const base = BUILT_IN.projectionTable.find((b) => b.maxNps === r.maxNps);
        return {
          id: String(r.maxNps),
          cells: { upTo, projection: r.projectionMm },
          builtin: base ? { upTo, projection: base.projectionMm } : {},
          ...(base ? {} : { added: scope }),
        };
      }),
    set: (data, scope, row, column, value, newId) => {
      if (column === 'upTo') {
        if (row.added !== scope || value === row.cells['upTo']) return { ok: true, data };
        return table.add!(table.remove!(data, scope, row), scope, { ...row.cells, [column]: value }, newId);
      }
      const nps = Number(row.id);
      const back = under(data, scope).projectionTable.find((r) => r.maxNps === nps)?.projectionMm;
      const next = value ?? back;
      if (typeof next !== 'number') return fill(PROJECTION_COLUMNS[1]!);
      return {
        ok: true,
        data: write(
          data,
          scope,
          steps(data, scope).map((r) => (r.maxNps === nps ? { ...r, projectionMm: next } : r)),
        ),
      };
    },
    add: (data, scope, cells) => {
      const missing = gap(PROJECTION_COLUMNS, cells);
      if (missing) return fill(missing);
      const maxNps = sizeNumber(String(cells['upTo']));
      const rows = steps(data, scope);
      if (rows.some((r) => r.maxNps === maxNps))
        return { ok: false, column: 'upTo', message: t('dataBook.error.limit') };
      return {
        ok: true,
        data: write(data, scope, [...rows, { maxNps, projectionMm: Number(cells['projection']) }]),
      };
    },
    remove: (data, scope, row) => {
      const rest = steps(data, scope).filter((r) => String(r.maxNps) !== row.id);
      return rest.length > 0 ? write(data, scope, rest) : table.reset(data, scope);
    },
    reset: (data, scope) => withRule(data, scope, 'projectionTable', under(data, scope).projectionTable),
  };
  return table;
}

// ── allowances ─────────────────────────────────────────────────────────────────────────────────

const toPercent = (fraction: number): number => Math.round(fraction * 1e6) / 1e4;
const toFraction = (percent: number): number => Math.round(percent * 1e4) / 1e6;

const ALLOWANCE_COLUMNS: readonly BookColumn[] = [
  { id: 'item', header: t('dataBook.col.weightOf'), kind: 'text', key: true, width: 200 },
  ...MATURITIES.map((m): BookColumn => ({
    id: m,
    header: `${t(`maturity.${m}`)}, %`,
    kind: 'percent',
    zero: true,
    width: 140,
  })),
];

export function allowanceBook(): BookTable {
  const cells = (row: Allowances[(typeof CATEGORIES)[number]], id: string): Record<string, BookValue> => ({
    item: t(`settings.category.${id}` as StringKey),
    ...Object.fromEntries(MATURITIES.map((m) => [m, toPercent(row[m])])),
  });
  return {
    id: 'rules.allowance',
    name: t('dataBook.allowance.name'),
    title: t('dataBook.allowance.title'),
    source: t('dataBook.allowance.source'),
    columns: ALLOWANCE_COLUMNS,
    starting: true,
    rows: (data, scope) => {
      const now = rulesOf(data, scope).allowanceMatrix;
      return CATEGORIES.map((c) => ({
        id: c,
        cells: cells(now[c], c),
        builtin: cells(BUILT_IN.allowanceMatrix[c], c),
      }));
    },
    set: (data, scope, row, column, value) => {
      const c = CATEGORIES.find((x) => x === row.id);
      const m = MATURITIES.find((x) => x === column);
      if (!c || !m) return { ok: true, data };
      if (typeof value === 'number' && value > 100)
        return { ok: false, column, message: t('dataBook.error.percent') };
      const now = rulesOf(data, scope).allowanceMatrix;
      const next =
        typeof value === 'number' ? toFraction(value) : under(data, scope).allowanceMatrix[c][m as Maturity];
      return {
        ok: true,
        data: withRule(data, scope, 'allowanceMatrix', { ...now, [c]: { ...now[c], [m]: next } }),
      };
    },
    reset: (data, scope) => withRule(data, scope, 'allowanceMatrix', under(data, scope).allowanceMatrix),
  };
}

// ── cost rates ─────────────────────────────────────────────────────────────────────────────────

type Block = 'material' | 'fabrication' | 'extras';
interface RateSpec<R> {
  block: Block;
  columns: readonly BookColumn[];
  rowsOf: (card: RateCard) => readonly R[];
  put: (card: RateCard, rows: readonly R[]) => RateCard;
  toCells: (r: R) => Record<string, BookValue>;
  /** `was`: the row being changed. */
  fromCells: (cells: Readonly<Record<string, BookValue>>, newId: () => string, was?: R) => R;
  key: (r: R) => string;
}

const CURRENCY: BookColumn = {
  id: 'currency',
  header: t('dataBook.col.currency'),
  description: t('dataBook.col.currencyHint'),
  kind: 'text',
  ownRowsOnly: true,
  width: 110,
};
const EMPTY = (currency: string): RateCard => ({ currency, material: [], fabrication: [], extras: [] });
const isEmpty = (c: RateCard) => c.material.length + c.fabrication.length + c.extras.length === 0;

/** One block of the rate card. Every row is the user's own: Tonnage has no prices. */
function rateBook<R>(spec: RateSpec<R>): BookTable {
  const columns = [...spec.columns, CURRENCY];
  const card = (data: BookData, scope: BookScope) => rulesOf(data, scope).rateCard;
  const ids = (rows: readonly R[]): string[] => {
    const seen = new Map<string, number>();
    return rows.map((r) => {
      const k = spec.key(r);
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      return n === 0 ? k : `${k}#${n}`;
    });
  };
  const rowsIn = (c: RateCard | undefined) => (c ? spec.rowsOf(c) : []);
  const taken = (rows: readonly R[], r: R) => rows.some((x) => spec.key(x) === spec.key(r));
  const twice: BookChange = { ok: false, column: columns[0]!.id, message: t('dataBook.error.exists') };
  return {
    id: `rates.${spec.block}`,
    name: t(`dataBook.cost.${spec.block}`),
    title: t(`dataBook.cost.${spec.block}Title`),
    source: t(`dataBook.cost.${spec.block}Source`),
    columns,
    starting: true,
    prices: true,
    rows: (data, scope) => {
      const c = card(data, scope);
      const rows = rowsIn(c);
      const names = ids(rows);
      return rows.map((r, i) => ({
        id: names[i]!,
        cells: { ...spec.toCells(r), currency: c!.currency },
        builtin: {},
        added: scope,
      }));
    },
    set: (data, scope, row, column, value, newId) => {
      const c = card(data, scope);
      const col = columns.find((x) => x.id === column);
      if (!c || !col) return { ok: true, data };
      if (column === CURRENCY.id)
        return typeof value === 'string'
          ? { ok: true, data: withRule(data, scope, 'rateCard', { ...c, currency: value }) }
          : fill(CURRENCY);
      if (value === null && gap([col], {})) return fill(col);
      const rows = spec.rowsOf(c);
      const at = ids(rows).indexOf(row.id);
      if (at < 0) return { ok: true, data };
      const next = spec.fromCells({ ...row.cells, [column]: value }, newId, rows[at]);
      if (
        taken(
          rows.filter((_, i) => i !== at),
          next,
        )
      )
        return twice;
      return {
        ok: true,
        data: withRule(
          data,
          scope,
          'rateCard',
          spec.put(
            c,
            rows.map((r, i) => (i === at ? next : r)),
          ),
        ),
      };
    },
    add: (data, scope, cells, newId) => {
      const missing = gap(spec.columns, cells);
      if (missing) return fill(missing);
      const now = card(data, scope);
      const typed = typeof cells['currency'] === 'string' ? cells['currency'] : undefined;
      const currency = typed ?? now?.currency;
      if (!currency) return fill(CURRENCY);
      const c = { ...(now ?? EMPTY(currency)), currency };
      const rows = spec.rowsOf(c);
      const next = spec.fromCells(cells, newId);
      if (taken(rows, next)) return twice;
      return { ok: true, data: withRule(data, scope, 'rateCard', spec.put(c, [...rows, next])) };
    },
    remove: (data, scope, row) => {
      const c = card(data, scope);
      if (!c) return data;
      const rows = spec.rowsOf(c);
      const at = ids(rows).indexOf(row.id);
      const next = spec.put(
        c,
        rows.filter((_, i) => i !== at),
      );
      // With the last rate gone there are no costs: the reports leave out their cost pages.
      return withRule(data, scope, 'rateCard', isEmpty(next) ? undefined : next);
    },
    reset: (data, scope) => {
      const c = card(data, scope);
      if (!c) return data;
      const base = under(data, scope).rateCard;
      const next = spec.put(c, rowsIn(base));
      return withRule(data, scope, 'rateCard', isEmpty(next) ? base : next);
    },
  };
}

const select = (
  id: string,
  header: StringKey,
  options: readonly SelectOption[],
  more: Partial<BookColumn> = {},
) => ({ id, header: t(header), kind: 'text', width: 190, options, key: true, ...more }) satisfies BookColumn;
const ratePerKg: BookColumn = {
  id: 'ratePerKg',
  header: t('dataBook.col.ratePerKg'),
  kind: 'number',
  zero: true,
  required: true,
  width: 130,
};

export interface RateChoices {
  families: readonly SelectOption[];
  grades: readonly SelectOption[];
}

export function costBooks({ families, grades }: RateChoices): BookTable[] {
  const family = select('familyId', 'dataBook.col.material', families);
  return [
    rateBook<RateCard['material'][number]>({
      block: 'material',
      columns: [
        family,
        select(
          'form',
          'dataBook.col.form',
          MATERIAL_FORMS.map((f) => ({ value: f, label: t(`dataBook.form.${f}` as StringKey) })),
          { width: 120 },
        ),
        select('specId', 'dataBook.col.gradeIfAny', grades, {
          blank: t('dataBook.cost.anyGrade'),
          optional: true,
        }),
        ratePerKg,
      ],
      rowsOf: (c) => c.material,
      put: (c, material) => ({ ...c, material: [...material] }),
      toCells: (r) => ({
        familyId: r.familyId,
        form: r.form,
        specId: r.specId ?? null,
        ratePerKg: r.ratePerKg,
      }),
      fromCells: (c) => ({
        familyId: String(c['familyId']),
        form: c['form'] as MaterialForm,
        ...(c['specId'] ? { specId: String(c['specId']) } : {}),
        ratePerKg: Number(c['ratePerKg']),
      }),
      key: (r) => [r.familyId, r.form, r.specId ?? ''].join('|'),
    }),
    rateBook<RateCard['fabrication'][number]>({
      block: 'fabrication',
      columns: [
        select(
          'equipmentClass',
          'dataBook.col.equipment',
          [
            ...EQUIPMENT_TYPES.map((c) => ({ value: c as string, label: t(`type.${c}` as StringKey) })),
            { value: COST_BUNDLE_CLASS, label: t('rates.class.bundle') },
          ],
          { width: 220 },
        ),
        family,
        ratePerKg,
      ],
      rowsOf: (c) => c.fabrication,
      put: (c, fabrication) => ({ ...c, fabrication: [...fabrication] }),
      toCells: (r) => ({ ...r }),
      fromCells: (c) => ({
        equipmentClass: String(c['equipmentClass']),
        familyId: String(c['familyId']),
        ratePerKg: Number(c['ratePerKg']),
      }),
      key: (r) => `${r.equipmentClass}|${r.familyId}`,
    }),
    rateBook<RateCard['extras'][number]>({
      block: 'extras',
      columns: [
        { id: 'label', header: t('dataBook.col.item'), kind: 'text', key: true, width: 240 },
        select(
          'kind',
          'dataBook.col.extraKind',
          (['lump', 'percent'] as const).map((k) => ({ value: k, label: t(`dataBook.cost.${k}`) })),
          { key: false, required: true, width: 170 },
        ),
        {
          id: 'value',
          header: t('dataBook.col.value'),
          description: t('dataBook.col.extraValueHint'),
          kind: 'number',
          zero: true,
          required: true,
          width: 120,
        },
        select(
          'scope',
          'dataBook.col.extraPer',
          (['equipment', 'project'] as const).map((k) => ({ value: k, label: t(`dataBook.cost.per.${k}`) })),
          { key: false, required: true, width: 160 },
        ),
      ],
      rowsOf: (c) => c.extras,
      put: (c, extras) => ({ ...c, extras: [...extras] }),
      toCells: (r) => ({
        label: r.label,
        kind: r.kind,
        value: r.kind === 'percent' ? toPercent(r.value) : r.value,
        scope: r.scope,
      }),
      fromCells: (c, newId, was) => ({
        id: was?.id ?? newId(),
        label: String(c['label']),
        kind: c['kind'] as 'lump' | 'percent',
        value: c['kind'] === 'percent' ? toFraction(Number(c['value'])) : Number(c['value']),
        scope: c['scope'] as 'equipment' | 'project',
      }),
      key: (r) => r.label.trim().toLowerCase(),
    }),
  ];
}
