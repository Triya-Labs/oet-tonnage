// XLSX and CSV reports (PRD §19 other formats, ADR-0004): per-equipment workbook, project roll-up workbook,
// project MTO workbook and the flat BOM CSV. Layout only; every number comes from the kernel's report models.
import type { EquipmentReport, ProjectReport } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import {
  appendixTables,
  cellText,
  diagnosticsTable,
  equipmentHeaderTable,
  flatBomTable,
  insulationTable,
  liquidsTable,
  mtoFamilyTable,
  mtoSpecTable,
  nozzleTable,
  projectEquipmentTable,
  projectHeaderTable,
  softItemsTable,
  subCategoryTable,
  weightsTable,
  type ReportContext,
  type ReportTable,
} from './tables';
import { costNote, type CostPage } from './cost';
import { writeXlsx, type Cell, type Sheet } from './xlsx/writer';

/** A cost sheet: title, the estimate note, then the cost tables (ADR-0092). */
function costSheet(currency: string, tables: readonly ReportTable[]): Sheet {
  return {
    name: t('cost.sheet'),
    rows: [[{ v: t('cost.title'), style: 'title' }], [costNote(currency)], [], ...stackTables(tables)],
  };
}

/** Stack tables on one sheet: optional title row, bold header row, rows, one blank row between tables. */
export function stackTables(tables: readonly ReportTable[]): Cell[][] {
  const rows: Cell[][] = [];
  tables.forEach((tb, i) => {
    if (i > 0) rows.push([]);
    if (tb.title) rows.push([{ v: tb.title, style: 'title' }]);
    if (tb.columns.some((c) => c !== ''))
      rows.push(tb.columns.map((c) => ({ v: c, style: 'bold' as const })));
    rows.push(...tb.rows);
  });
  return rows;
}

/** A sheet holding exactly one table with a frozen header row. */
function tableSheet(name: string, tb: ReportTable): Sheet {
  return {
    name,
    rows: [tb.columns.map((c) => ({ v: c, style: 'bold' as const })), ...tb.rows],
    freezeRows: 1,
  };
}

function equipmentSummaryRows(rep: EquipmentReport, ctx: ReportContext): Cell[][] {
  const tables = [
    equipmentHeaderTable(rep),
    weightsTable(rep.weights, 'totalMass', ctx, t('report.weightsPerUnit')),
  ];
  if (rep.liquids.length) tables.push(liquidsTable(rep, ctx));
  if (rep.insulation.length) tables.push(insulationTable(rep, ctx));
  return [
    [{ v: `${t('report.equipmentReport')} — ${rep.header.tag}`, style: 'title' }],
    [],
    ...stackTables(tables),
  ];
}

/** Sheets of the per-equipment workbook (PRD §19): Summary, BOM, Nozzles, MTO, Notes. */
export function equipmentSheets(rep: EquipmentReport, ctx: ReportContext, cost?: CostPage): Sheet[] {
  const sheets: Sheet[] = [
    { name: t('report.sheet.summary'), rows: equipmentSummaryRows(rep, ctx), widths: [24, 18, 18, 18] },
    tableSheet(t('report.sheet.bom'), flatBomTable(rep, ctx)),
  ];
  if (rep.nozzles.length) sheets.push(tableSheet(t('report.sheet.nozzles'), nozzleTable(rep, ctx)));
  sheets.push({
    name: t('report.sheet.mto'),
    rows: stackTables([mtoFamilyTable(rep.mto, ctx), mtoSpecTable(rep.mto, ctx)]),
  });
  if (cost) sheets.push(costSheet(cost.currency, cost.tables));
  sheets.push({
    name: t('report.sheet.notes'),
    rows: stackTables([diagnosticsTable(rep), ...appendixTables(rep)]),
  });
  return sheets;
}

/** Per-equipment workbook (`.xlsx` bytes). Deterministic for the same report. */
export function equipmentWorkbook(rep: EquipmentReport, ctx: ReportContext, cost?: CostPage): Uint8Array {
  return writeXlsx(equipmentSheets(rep, ctx, cost), {
    title: `${rep.header.tag} ${t('report.equipmentReport')}`,
    date: rep.header.date,
    creator: 'Tonnage',
  });
}

/**
 * Project roll-up workbook (PRD §19): Summary (equipment list with five weights × qty, totals by
 * sub-category, soft items), one sheet per equipment (weights and flat BOM), and the project MTO.
 */
export function projectWorkbook(
  rep: ProjectReport,
  equipment: readonly EquipmentReport[],
  ctx: ReportContext,
  cost?: { project: CostPage; equipment: readonly (readonly ReportTable[] | undefined)[] },
): Uint8Array {
  const summary: Sheet = {
    name: t('report.sheet.summary'),
    rows: [
      [{ v: `${t('report.projectSummary')} — ${rep.header.projectName}`, style: 'title' }],
      [],
      ...stackTables([
        projectHeaderTable(rep),
        projectEquipmentTable(rep, ctx),
        subCategoryTable(rep, ctx),
        softItemsTable(rep, ctx),
      ]),
    ],
  };
  const perEquipment: Sheet[] = equipment.map((e, i) => ({
    name: e.header.tag,
    rows: stackTables([
      weightsTable(e.weights, 'totalMass', ctx, `${e.header.tag} — ${t('report.weightsPerUnit')}`),
      { ...flatBomTable(e, ctx), title: t('report.sheet.bom') },
      ...(cost?.equipment[i] ?? []),
    ]),
  }));
  const costSheets = cost ? [costSheet(cost.project.currency, cost.project.tables)] : [];
  return writeXlsx([summary, ...costSheets, ...perEquipment, ...mtoSheets(rep, ctx)], {
    title: `${rep.header.projectName} ${t('report.projectSummary')}`,
    date: rep.header.date,
    creator: 'Tonnage',
  });
}

function mtoSheets(rep: ProjectReport, ctx: ReportContext): Sheet[] {
  return [
    tableSheet(t('report.sheet.mtoManager'), mtoFamilyTable(rep.mto, ctx)),
    tableSheet(t('report.sheet.mtoProcurement'), mtoSpecTable(rep.mto, ctx)),
  ];
}

/** Project MTO workbook (PRD §19): manager view (family × form) and procurement view (spec × form × size). */
export function projectMtoWorkbook(rep: ProjectReport, ctx: ReportContext): Uint8Array {
  return writeXlsx(mtoSheets(rep, ctx), {
    title: `${rep.header.projectName} ${t('report.projectMto')}`,
    date: rep.header.date,
    creator: 'Tonnage',
  });
}

/** One CSV field (RFC 4180): quoted when it holds a comma, quote, CR or LF, or leading/trailing space. */
export function csvField(s: string): string {
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Flat BOM as CSV (PRD §19): one row per line of every given equipment, with a tag column; numbers rounded
 * per the project rounding table without thousands separators; CRLF line ends; UTF-8 BOM first so Excel
 * reads it as UTF-8 (Ø, ×, ρ in basis strings).
 */
export function bomCsv(reports: readonly EquipmentReport[], ctx: ReportContext): string {
  const tables = reports.map((r) => flatBomTable(r, ctx, true));
  const columns = tables[0]?.columns ?? flatBomTable(emptyReportShape, ctx, true).columns;
  const lines = [columns.map(csvField).join(',')];
  for (const tb of tables)
    for (const row of tb.rows) lines.push(row.map((c) => csvField(cellText(c, false))).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

const emptyReportShape = { sections: [], header: { tag: '' } } as unknown as EquipmentReport;
