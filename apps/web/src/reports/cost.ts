// Cost pages of the reports (PRD §16, §19, ADR-0092): the kernel's `EquipmentCost` and `ProjectCost` (KERNEL §19.6)
// laid out as report tables for the PDF and XLSX writers. A cost page exists only when the project (or the issued
// revision) carries a rate card and the export is not stripped; every table says "estimate". Layout only: every
// amount is the kernel's; nothing is re-priced here. Masses are kg because the rates are currency per kg, whatever
// the project's unit system.
import {
  COST_BUNDLE_CLASS,
  EQUIPMENT_TYPES,
  type CostTriple,
  type EquipmentCost,
  type ProjectCost,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { bold, formText, type ReportContext, type ReportTable } from './tables';
import type { Cell, NumberCell } from './xlsx/writer';

/** A cost in whole currency units (the label is in the column heading; nothing is converted). */
const money = (v: number, style?: NumberCell['style']): NumberCell => {
  const cell: NumberCell = { v: Math.round(v), decimals: 0 };
  if (style) cell.style = style;
  return cell;
};

const kg = (v: number): NumberCell => ({ v, decimals: 1 });

/** A rate with the decimals it needs (at most 4): 1.75, 12, 0.0625. */
const rate = (v: number): NumberCell => {
  const fixed = Number(v.toFixed(4)).toString();
  const dot = fixed.indexOf('.');
  return { v, decimals: dot < 0 ? 0 : fixed.length - dot - 1 };
};

const percent = (fraction: number): NumberCell => {
  const v = Math.round(fraction * 1000) / 10;
  return { v, decimals: Number.isInteger(v) ? 0 : 1 };
};

const family = (id: string, ctx: ReportContext): string => ctx.familyNames?.[id] ?? id;

const klass = (c: string): string =>
  c === COST_BUNDLE_CLASS
    ? t('rates.class.bundle')
    : (EQUIPMENT_TYPES as readonly string[]).includes(c)
      ? t(`type.${c}` as StringKey)
      : c;

const heads = (currency: string): string[] => [
  `${t('cost.col.modelled')} (${currency})`,
  `${t('cost.col.allowance')} (${currency})`,
  `${t('cost.col.total')} (${currency})`,
];

const triple = (c: CostTriple, style?: NumberCell['style']): Cell[] => [
  money(c.modelled, style),
  money(c.allowance, style),
  money(c.total, style),
];

/** A cost page as the writers take it: the tables and the currency label of the estimate note (ADR-0092). */
export interface CostPage {
  currency: string;
  tables: readonly ReportTable[];
}

/** The sentence every cost page opens with: what it is and what it is not. */
export const costNote = (currency: string): string => tf('cost.note', { currency });

const uncertaintyRow = (label: string, pct: number, n: number): Cell[] => [
  bold(label),
  ...Array.from({ length: n - 2 }, () => null),
  percent(pct),
];

/** The kernel names material families and equipment types by id; the report prints their names. */
const costMessage = (text: string, ctx: ReportContext): string =>
  text.replace(/(for |× |\()([a-z][a-z-]*)/g, (_, before: string, id: string) => {
    const name = klass(id);
    return `${before}${ctx.familyNames?.[id] ?? (name === id ? id : name)}`;
  });

/** The cost-diagnostics table: missing rates, unassigned mass, repeated card rows (nothing when there are none). */
function diagnosticsOf(
  items: readonly { severity: string; message: string }[],
  ctx: ReportContext,
): ReportTable[] {
  if (items.length === 0) return [];
  return [
    {
      title: t('cost.diagnostics'),
      columns: [t('report.col.severity'), t('report.col.message')],
      rows: items.map((d) => [t(`report.severity.${d.severity}` as StringKey), costMessage(d.message, ctx)]),
    },
  ];
}

/** Cost of one unit of an equipment: summary, material, fabrication and extras (KERNEL §19.6). */
export function equipmentCostTables(cost: EquipmentCost, ctx: ReportContext): ReportTable[] {
  const c = cost.currency;
  const summary: ReportTable = {
    title: t('cost.summaryPerUnit'),
    columns: ['', ...heads(c)],
    numeric: [1, 2, 3],
    rows: [
      [t('cost.material'), ...triple(cost.material.cost)],
      [t('cost.fabrication'), ...triple(cost.fabrication.cost)],
      [t('cost.extras'), ...triple(cost.extras.cost)],
      [bold(t('report.total')), ...triple(cost.total, 'bold')],
      uncertaintyRow(t('cost.uncertainty'), cost.uncertaintyPct, 4),
    ],
  };
  const tables: ReportTable[] = [summary];
  if (cost.material.rows.length)
    tables.push({
      title: t('cost.materialRates'),
      columns: [
        t('report.col.family'),
        t('report.col.form'),
        t('rates.col.spec'),
        `${t('cost.col.pricedKg')} (kg)`,
        `${t('rates.col.rate')} (${c}/kg)`,
        ...heads(c),
      ],
      numeric: [3, 4, 5, 6, 7],
      rows: cost.material.rows.map((r) => [
        family(r.familyId, ctx),
        formText(r.form),
        r.specId ?? '',
        kg(r.kg),
        rate(r.ratePerKg),
        ...triple(r.cost),
      ]),
    });
  if (cost.fabrication.rows.length)
    tables.push({
      title: t('cost.fabricationRates'),
      columns: [
        t('rates.col.class'),
        t('report.col.family'),
        `${t('cost.col.fabricationKg')} (kg)`,
        `${t('rates.col.rate')} (${c}/kg)`,
        ...heads(c),
      ],
      numeric: [2, 3, 4, 5, 6],
      rows: cost.fabrication.rows.map((r) => [
        klass(r.equipmentClass),
        family(r.familyId, ctx),
        kg(r.kg),
        rate(r.ratePerKg),
        ...triple(r.cost),
      ]),
    });
  if (cost.extras.rows.length) tables.push(extrasTable(cost.extras.rows, c, t('cost.extrasPerUnit')));
  tables.push(...diagnosticsOf(cost.diagnostics, ctx));
  return tables;
}

function extrasTable(rows: EquipmentCost['extras']['rows'], c: string, title: string): ReportTable {
  return {
    title,
    columns: [t('rates.col.label'), t('rates.col.kind'), `${t('rates.col.value')} (${c} / %)`, ...heads(c)],
    numeric: [2, 3, 4, 5],
    rows: rows.map((r) => [
      r.label,
      t(`rates.kind.${r.kind}` as StringKey),
      r.kind === 'percent' ? percent(r.value) : money(r.value),
      ...triple(r.cost),
    ]),
  };
}

/** Project roll-up (KERNEL §19.6): each equipment × qty, project extras, merged rates, the project total. */
export function projectCostTables(cost: ProjectCost, ctx: ReportContext): ReportTable[] {
  const c = cost.currency;
  const equipment: ReportTable = {
    title: t('cost.rollUp'),
    columns: [
      t('report.field.tag'),
      t('report.field.type'),
      t('report.field.qty'),
      `${t('cost.col.perUnit')} (${c})`,
      ...heads(c).map((h) => `${h} × ${t('report.field.qty')}`),
    ],
    numeric: [2, 3, 4, 5, 6],
    rows: [
      ...cost.equipment.map((e) => [
        e.tag,
        klass(e.type),
        e.qty,
        money(e.cost.total.total),
        ...triple(e.total),
      ]),
      [bold(t('cost.equipmentTotal')), null, null, null, ...triple(cost.equipmentTotal, 'bold')],
    ],
  };
  const tables: ReportTable[] = [equipment];
  if (cost.extras.rows.length) tables.push(extrasTable(cost.extras.rows, c, t('cost.extrasProject')));
  tables.push({
    title: t('cost.projectTotal'),
    columns: ['', ...heads(c)],
    numeric: [1, 2, 3],
    rows: [
      [bold(t('report.total')), ...triple(cost.total, 'bold')],
      uncertaintyRow(t('cost.uncertainty'), cost.uncertaintyPct, 4),
    ],
  });
  if (cost.material.length)
    tables.push({
      title: t('cost.materialRolled'),
      columns: [
        t('report.col.family'),
        t('report.col.form'),
        t('rates.col.spec'),
        `${t('cost.col.pricedKg')} (kg)`,
        `${t('rates.col.rate')} (${c}/kg)`,
        ...heads(c),
      ],
      numeric: [3, 4, 5, 6, 7],
      rows: cost.material.map((r) => [
        family(r.familyId, ctx),
        formText(r.form),
        r.specId ?? '',
        kg(r.kg),
        rate(r.ratePerKg),
        ...triple(r.cost),
      ]),
    });
  if (cost.fabrication.length)
    tables.push({
      title: t('cost.fabricationRolled'),
      columns: [
        t('rates.col.class'),
        t('report.col.family'),
        `${t('cost.col.fabricationKg')} (kg)`,
        `${t('rates.col.rate')} (${c}/kg)`,
        ...heads(c),
      ],
      numeric: [2, 3, 4, 5, 6],
      rows: cost.fabrication.map((r) => [
        klass(r.equipmentClass),
        family(r.familyId, ctx),
        kg(r.kg),
        rate(r.ratePerKg),
        ...triple(r.cost),
      ]),
    });
  tables.push(...diagnosticsOf(cost.diagnostics, ctx));
  return tables;
}
