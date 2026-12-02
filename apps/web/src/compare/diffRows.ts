// Columns and rows of the diff tables (PRD §18, ADR-0033, ADR-0094): per-bucket weights, changed lines and the cost
// delta, from the kernel's `EquipmentDiff` / `CostDiff`; nothing is computed here. Lifted out of the revisions
// dialog; `DiffTables.tsx` renders them.
import type { Bucket, CostDiff, EquipmentDiff, ProjectCostDiff } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { localizeLabel } from '../app/lineLabel';
import { computedColumn, type Column } from '../components/table';
import { WEIGHT_KINDS } from '../workbench/weights';
import { item, mass, money, signed, signedMoney, type Fmt } from './format';

export interface WeightRow {
  id: Bucket;
  label: string;
  a: number;
  b: number;
  delta: number;
  /** Change of the modelled part alone (the allowance is the rest). */
  modelled: number;
  basis: string;
}

export interface LineRow {
  id: string;
  kind: 'added' | 'removed' | 'changed';
  label: string;
  category: string;
  a: number | undefined;
  b: number | undefined;
  delta: number;
  fields: string;
  basisA: string | undefined;
  basisB: string | undefined;
}

export interface CostRow {
  id: string;
  label: string;
  a: number;
  b: number;
  delta: number;
  basis: string;
}

const start = <T>(c: Column<T>): Column<T> => ({ ...c, align: 'start' });

/** Box height for a read-only grid of `n` ≥ 1 rows: header (two lines) + dense rows (≤ max) + status strip. */
export function gridHeight(n: number, max: number): number {
  return 46 + 28 * Math.min(n, max) + 36;
}

export function weightColumns(f: Fmt): Column<WeightRow>[] {
  return [
    start(
      computedColumn<WeightRow>({
        id: 'weight',
        header: t('rev.col.weight'),
        width: 120,
        get: (r) => r.label,
        basis: () => undefined,
      }),
    ),
    computedColumn<WeightRow>({
      id: 'from',
      header: t('rev.col.from'),
      width: 92,
      get: (r) => mass(r.a, f),
      basis: () => undefined,
    }),
    computedColumn<WeightRow>({
      id: 'to',
      header: t('rev.col.to'),
      width: 92,
      get: (r) => mass(r.b, f),
      basis: () => undefined,
    }),
    computedColumn<WeightRow>({
      id: 'delta',
      header: t('rev.col.delta'),
      width: 100,
      get: (r) => signed(r.delta, 'summaryMass', f),
      basis: (r) => r.basis,
    }),
    computedColumn<WeightRow>({
      id: 'modelled',
      header: t('rev.col.modelled'),
      width: 100,
      get: (r) => signed(r.modelled, 'summaryMass', f),
      basis: () => undefined,
    }),
  ];
}

export function lineColumns(f: Fmt): Column<LineRow>[] {
  return [
    start(
      computedColumn<LineRow>({
        id: 'change',
        header: t('rev.col.change'),
        width: 88,
        get: (r) => t(`rev.change.${r.kind}`),
        basis: () => undefined,
      }),
    ),
    start(
      computedColumn<LineRow>({
        id: 'line',
        header: t('rev.col.line'),
        width: 220,
        get: (r) => localizeLabel(r.label, f.system, f.rounding),
        basis: () => undefined,
      }),
    ),
    start(
      computedColumn<LineRow>({
        id: 'category',
        header: t('rev.col.category'),
        width: 120,
        get: (r) => r.category,
        basis: () => undefined,
      }),
    ),
    computedColumn<LineRow>({
      id: 'from',
      header: t('rev.col.from'),
      width: 96,
      get: (r) => item(r.a, f),
      basis: (r) => r.basisA,
    }),
    computedColumn<LineRow>({
      id: 'to',
      header: t('rev.col.to'),
      width: 96,
      get: (r) => item(r.b, f),
      basis: (r) => r.basisB,
    }),
    computedColumn<LineRow>({
      id: 'delta',
      header: t('rev.col.delta'),
      width: 96,
      get: (r) => signed(r.delta, 'itemMass', f),
      basis: () => undefined,
    }),
    start(
      computedColumn<LineRow>({
        id: 'fields',
        header: t('rev.col.fields'),
        width: 200,
        get: (r) => r.fields,
        basis: () => undefined,
      }),
    ),
  ];
}

export function costColumns(currency: string): Column<CostRow>[] {
  return [
    start(
      computedColumn<CostRow>({
        id: 'cost',
        header: t('compare.col.cost'),
        width: 140,
        get: (r) => r.label,
        basis: () => undefined,
      }),
    ),
    computedColumn<CostRow>({
      id: 'from',
      header: t('rev.col.from'),
      width: 120,
      get: (r) => money(r.a, currency),
      basis: () => undefined,
    }),
    computedColumn<CostRow>({
      id: 'to',
      header: t('rev.col.to'),
      width: 120,
      get: (r) => money(r.b, currency),
      basis: () => undefined,
    }),
    computedColumn<CostRow>({
      id: 'delta',
      header: t('rev.col.delta'),
      width: 120,
      get: (r) => signedMoney(r.delta, currency),
      basis: (r) => r.basis,
    }),
  ];
}

/** Weight rows of the five weights from the kernel's per-bucket deltas (totals, with the split in the basis). */
export function weightRows(
  weights: EquipmentDiff['weights'],
  from: string,
  to: string,
  f: Fmt,
  titleKey: StringKey = 'rev.compare.weights',
): WeightRow[] {
  return WEIGHT_KINDS.map((k) => ({
    id: k.id,
    label: t(k.label),
    a: weights[k.id].a.total,
    b: weights[k.id].b.total,
    delta: weights[k.id].delta.total,
    modelled: weights[k.id].delta.modelled,
    basis: `${t(titleKey, { from, to })}: ${signed(weights[k.id].delta.modelled, 'summaryMass', f)} modelled, ${signed(weights[k.id].delta.allowance, 'summaryMass', f)} allowance`,
  }));
}

export function lineRows(diff: EquipmentDiff): LineRow[] {
  return diff.lines.map((l) => ({
    id: l.lineId,
    kind: l.kind,
    label: l.kind === 'removed' ? l.a.label : l.b.label,
    category: l.kind === 'removed' ? l.a.category : l.b.category,
    a: l.kind === 'added' ? undefined : l.a.finishedKg,
    b: l.kind === 'removed' ? undefined : l.b.finishedKg,
    delta: l.deltaKg,
    fields: l.kind === 'changed' ? l.fields.map((x) => t(`rev.field.${x}`)).join(', ') : '—',
    basisA: l.kind === 'added' ? undefined : l.a.basis,
    basisB: l.kind === 'removed' ? undefined : l.b.basis,
  }));
}

const BLOCKS = ['material', 'fabrication', 'extras', 'total'] as const;

export function costRows(cost: CostDiff, from: string, to: string): CostRow[] {
  return BLOCKS.map((id) => {
    const d = cost[id];
    return {
      id,
      label: t(`compare.cost.${id}`),
      a: d.a.total,
      b: d.b.total,
      delta: d.delta.total,
      basis: `${t('compare.cost.title', { from, to })}: ${signedMoney(d.delta.modelled, cost.currency)} modelled, ${signedMoney(d.delta.allowance, cost.currency)} uncertainty`,
    };
  });
}

/** Rows of a project cost delta: Σ equipment × qty, project-scope extras, total. */
export function projectCostRows(cost: ProjectCostDiff, from: string, to: string): CostRow[] {
  return (['equipmentTotal', 'extras', 'total'] as const).map((id) => {
    const d = cost[id];
    return {
      id,
      label: t(`compare.projectCost.${id}`),
      a: d.a.total,
      b: d.b.total,
      delta: d.delta.total,
      basis: `${t('compare.projectCost.title', { from, to })}: ${signedMoney(d.delta.modelled, cost.currency)} modelled, ${signedMoney(d.delta.allowance, cost.currency)} uncertainty`,
    };
  });
}
