// PDF reports (PRD §19, ADR-0004): per-equipment A4 report, project summary and project MTO, drawn with jsPDF +
// jspdf-autotable in the subset Inter font. Layout only: every number is the kernel's (KERNEL §19), rounded by
// units/. Deterministic: creation date and file id come from the report, so the same report gives the same bytes.
import { sha256Hex, unitLabel, utf8, type EquipmentReport, type ProjectReport } from '@oet/tonnage-core';
import { jsPDF } from 'jspdf';
import { autoTable, type CellHookData } from 'jspdf-autotable';
import { t } from '../../app/i18n';
import { tf } from '../../components/table/text';
import { costNote, type CostPage } from '../cost';
import { drawTankSketch, tankSketchBoxHeight } from './tank-sketch';
import {
  appendixTables,
  bomTables,
  cellText,
  num,
  diagnosticsTable,
  equipmentHeaderTable,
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
} from '../tables';
import { tankHydrotestTable, tankTables } from '../tank-tables';

/** TTF bytes of the two report fonts (src/reports/pdf/fonts, ADR-0004). */
export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

const FONT = 'Inter';
const MARGIN = 14; // mm
const TOP = 24; // first content line below the running header, mm
const BOTTOM = 16; // space kept for the footer, mm
const TEXT = 8; // body font size, pt
const MUTED: [number, number, number] = [96, 104, 112];
const RULE: [number, number, number] = [208, 213, 219];
const HEAD_FILL: [number, number, number] = [238, 241, 244];

function binary(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

interface Running {
  /** Left of the running header, e.g. `V-101 — Equipment weight report`. */
  title: string;
  /** Right of the running header, e.g. the doc number and rev. */
  right: string;
  /** Footer left line(s). */
  footer: string;
}

class Writer {
  readonly doc: jsPDF;
  y = TOP;
  readonly width: number;
  readonly height: number;

  constructor(
    fonts: PdfFonts,
    date: string,
    fileId: string,
    readonly running: Running,
  ) {
    this.doc = new jsPDF({
      unit: 'mm',
      format: 'a4',
      orientation: 'portrait',
      compress: true,
      putOnlyUsedFonts: true,
    });
    this.doc.addFileToVFS('Inter-Regular.ttf', binary(fonts.regular));
    this.doc.addFont('Inter-Regular.ttf', FONT, 'normal');
    this.doc.addFileToVFS('Inter-Bold.ttf', binary(fonts.bold));
    this.doc.addFont('Inter-Bold.ttf', FONT, 'bold');
    this.doc.setFont(FONT, 'normal');
    this.doc.setCreationDate(new Date(Date.parse(date) || 0));
    this.doc.setFileId(fileId);
    this.doc.setProperties({ title: running.title, creator: 'Tonnage', subject: t('report.estimate') });
    this.width = this.doc.internal.pageSize.getWidth();
    this.height = this.doc.internal.pageSize.getHeight();
  }

  /** Start a new page when fewer than `mm` remain. */
  need(mm: number): void {
    if (this.y + mm > this.height - BOTTOM) {
      this.doc.addPage();
      this.y = TOP;
    }
  }

  heading(text: string, size = 11): void {
    this.need(18);
    this.doc.setFont(FONT, 'bold');
    this.doc.setFontSize(size);
    this.doc.setTextColor(20, 24, 28);
    this.doc.text(text, MARGIN, this.y + 4);
    this.y += size >= 11 ? 8 : 6;
  }

  note(text: string): void {
    this.doc.setFont(FONT, 'normal');
    this.doc.setFontSize(TEXT - 0.5);
    this.doc.setTextColor(...MUTED);
    const lines = this.doc.splitTextToSize(text, this.width - 2 * MARGIN) as string[];
    this.need(lines.length * 3.5 + 2);
    this.doc.text(lines, MARGIN, this.y + 3);
    this.y += lines.length * 3.5 + 2;
  }

  table(tb: ReportTable, opts: { keyValue?: boolean; widths?: Record<number, number> } = {}): void {
    // Keep a small table whole: start a new page when its first rows would not fit.
    this.need(Math.min(tb.rows.length, 10) * 5.5 + 14);
    if (tb.title) this.heading(tb.title, 9);
    const numeric = new Set(tb.numeric ?? []);
    const showHead = !opts.keyValue && tb.columns.some((c) => c !== '');
    const columnStyles: Record<number, { halign?: 'right'; cellWidth?: number; fontStyle?: 'bold' }> = {};
    for (const i of numeric) columnStyles[i] = { halign: 'right' };
    for (const [i, w] of Object.entries(opts.widths ?? {}))
      columnStyles[Number(i)] = { ...columnStyles[Number(i)], cellWidth: w };
    if (opts.keyValue) columnStyles[0] = { ...columnStyles[0], cellWidth: 34, fontStyle: 'bold' };
    const rows = tb.rows;
    autoTable(this.doc, {
      startY: this.y,
      margin: { left: MARGIN, right: MARGIN, top: TOP, bottom: BOTTOM },
      head: showHead ? [tb.columns] : [],
      body: rows.map((r) => tb.columns.map((_, i) => cellText(r[i]))),
      theme: 'plain',
      styles: {
        font: FONT,
        fontSize: TEXT - 0.5,
        cellPadding: { top: 0.9, bottom: 0.9, left: 1.2, right: 1.2 },
        textColor: [20, 24, 28],
        lineColor: RULE,
        lineWidth: { bottom: 0.1 },
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: { font: FONT, fontStyle: 'bold', fillColor: HEAD_FILL, textColor: [20, 24, 28] },
      columnStyles,
      didParseCell: (data: CellHookData) => {
        if (data.section !== 'body') {
          if (numeric.has(data.column.index)) data.cell.styles.halign = 'right';
          return;
        }
        const cell = rows[data.row.index]?.[data.column.index];
        if (cell && typeof cell === 'object' && cell.style && cell.style !== 'plain')
          data.cell.styles.fontStyle = 'bold';
      },
    });
    this.y = (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
  }

  /** A cost page (ADR-0092): its own page, headed "Cost (estimate)", the note, then the cost tables. */
  costPage(cost: CostPage): void {
    this.doc.addPage();
    this.y = TOP;
    this.heading(t('cost.title'));
    this.note(costNote(cost.currency));
    for (const tb of cost.tables) this.table(tb);
  }

  /** Running header and footer on every page, with page x of n. */
  finish(): Uint8Array {
    const n = this.doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      this.doc.setPage(p);
      this.doc.setDrawColor(...RULE);
      this.doc.setLineWidth(0.2);
      this.doc.setFont(FONT, 'bold');
      this.doc.setFontSize(9);
      this.doc.setTextColor(20, 24, 28);
      this.doc.text(this.running.title, MARGIN, 12);
      this.doc.setFont(FONT, 'normal');
      this.doc.text(this.running.right, this.width - MARGIN, 12, { align: 'right' });
      this.doc.line(MARGIN, 15, this.width - MARGIN, 15);
      this.doc.line(MARGIN, this.height - 12, this.width - MARGIN, this.height - 12);
      this.doc.setFontSize(6.5);
      this.doc.setTextColor(...MUTED);
      const footer = this.doc.splitTextToSize(this.running.footer, this.width - 2 * MARGIN - 30) as string[];
      this.doc.text(footer.slice(0, 2), MARGIN, this.height - 8.5);
      this.doc.text(`${p} / ${n}`, this.width - MARGIN, this.height - 8.5, { align: 'right' });
    }
    return new Uint8Array(this.doc.output('arraybuffer'));
  }
}

/** 32 hex characters for the PDF file id: from the content hash, else from a hash of the given text. */
function fileId(hash: string | undefined, fallback: string): string {
  const hex = hash?.startsWith('sha256-') ? hash.slice(7) : sha256Hex(utf8(fallback));
  return hex.slice(0, 32).toUpperCase();
}

function versionsText(v: [string, string][]): string {
  return v.length ? v.map(([n, x]) => `${n} ${x}`).join(', ') : t('report.none');
}

export interface EquipmentPdfOptions {
  /** The cost page (after the MTO), present only when the report carries a rate card. */
  cost?: CostPage;
  /** Elevation sketch drawn by the caller (M3.3 sketch module); left out when absent. */
  drawSketch?: (doc: jsPDF, box: { x: number; y: number; width: number; height: number }) => void;
}

/**
 * Per-equipment A4 report (PRD §19): header, sketch (when given), weight summary with liquids, BOM by section
 * with subtotals, nozzle schedule, insulation, MTO, diagnostics and appendix. Returns the PDF bytes.
 */
export function equipmentPdf(
  rep: EquipmentReport,
  ctx: ReportContext,
  fonts: PdfFonts,
  options: EquipmentPdfOptions = {},
): Uint8Array {
  const h = rep.header;
  const w = new Writer(fonts, h.date, fileId(h.contentHash, `${h.tag}|${h.date}`), {
    title: `${h.tag} — ${t('report.equipmentReport')}`,
    right: `${h.docNumber} · ${t('report.field.rev')} ${h.rev}${h.working ? ` (${t('report.working')})` : ''}`,
    footer: `Tonnage ${h.appVersion} · ${t('report.estimate')} · ${t('report.field.datasets')}: ${versionsText(h.datasetVersions)} · ${h.contentHash ?? ''}`,
  });
  w.table(equipmentHeaderTable(rep), { keyValue: true });
  const tank = rep.tank;
  if (options.drawSketch) {
    w.need(80);
    options.drawSketch(w.doc, { x: MARGIN, y: w.y, width: w.width - 2 * MARGIN, height: 75 });
    w.y += 80;
  } else if (tank) {
    // Tank elevation from the kernel's sketch geometry (ADR-0072, ADR-0079), to scale in the box.
    const width = w.width - 2 * MARGIN;
    const height = tankSketchBoxHeight(tank.equipmentId, tank.sketch, width);
    w.heading(t('report.tank.elevation'));
    w.need(height + 14);
    drawTankSketch(w.doc, { x: MARGIN, y: w.y, width, height }, tank.equipmentId, tank.sketch);
    w.y += height + 2;
    w.note(
      `${tf('report.tank.sketchDims', {
        d: cellText(num(tank.diameterMm, 'length', ctx)),
        h: cellText(num(tank.shellHeightMm, 'length', ctx)),
        overall: cellText(num(tank.overallHeightMm, 'length', ctx)),
        unit: unitLabel('length', ctx.system),
      })}. ${t('report.tank.sketchNote')}`,
    );
  }
  w.heading(t('report.weightsPerUnit'));
  w.table({ ...weightsTable(rep.weights, 'totalMass', ctx), title: '' });
  if (tank) {
    const hydro = tankHydrotestTable(rep, ctx);
    if (hydro) {
      w.need(40);
      w.table(hydro, { keyValue: true });
    }
  }
  if (rep.liquids.length) w.table(liquidsTable(rep, ctx));
  if (tank) {
    w.heading(t('report.tank.sections'));
    for (const tb of tankTables(rep, ctx))
      w.table(tb, tb.columns.every((c) => c === '') ? { keyValue: true } : {});
  }
  w.heading(t('report.sheet.bom'));
  const basisWidth = { 5: 70 };
  for (const tb of bomTables(rep, ctx)) {
    w.table(tb, { widths: basisWidth });
    if (tb.title === t('report.section.nozzles') && rep.nozzles.length) w.table(nozzleTable(rep, ctx));
    if (tb.title === t('report.section.insulation') && rep.insulation.length)
      w.table(insulationTable(rep, ctx));
  }
  w.heading(t('report.sheet.mto'));
  w.table(mtoFamilyTable(rep.mto, ctx));
  w.table(mtoSpecTable(rep.mto, ctx));
  if (options.cost) w.costPage(options.cost);
  w.heading(t('report.diagnostics'));
  w.table({ ...diagnosticsTable(rep), title: '' }, { widths: { 0: 18, 1: 44 } });
  for (const tb of appendixTables(rep)) w.table(tb);
  return w.finish();
}

function projectRunning(rep: ProjectReport, title: string): Running {
  const h = rep.header;
  return {
    title: `${h.projectName} — ${title}`,
    right: h.date.slice(0, 10),
    footer: `Tonnage ${h.appVersion} · ${t('report.estimate')} · ${t('report.field.datasets')}: ${versionsText(h.datasetVersions)}`,
  };
}

/** Project summary (PRD §19): equipment list with five weights × qty, totals by sub-category, soft items. */
export function projectSummaryPdf(
  rep: ProjectReport,
  ctx: ReportContext,
  fonts: PdfFonts,
  cost?: CostPage,
): Uint8Array {
  const w = new Writer(
    fonts,
    rep.header.date,
    fileId(undefined, `${rep.header.projectName}|summary|${rep.header.date}`),
    projectRunning(rep, t('report.projectSummary')),
  );
  w.table(projectHeaderTable(rep), { keyValue: true });
  w.table(projectEquipmentTable(rep, ctx));
  w.table(subCategoryTable(rep, ctx));
  w.table(softItemsTable(rep, ctx));
  if (rep.diagnostics.length) w.table(diagnosticsTable(rep), { widths: { 0: 18, 1: 44 } });
  if (cost) w.costPage(cost);
  return w.finish();
}

/** Project MTO (PRD §19): by family × form (manager view) and by spec × form × size (procurement view). */
export function projectMtoPdf(rep: ProjectReport, ctx: ReportContext, fonts: PdfFonts): Uint8Array {
  const w = new Writer(
    fonts,
    rep.header.date,
    fileId(undefined, `${rep.header.projectName}|mto|${rep.header.date}`),
    projectRunning(rep, t('report.projectMto')),
  );
  w.table(projectHeaderTable(rep), { keyValue: true });
  w.table(mtoFamilyTable(rep.mto, ctx));
  w.table(mtoSpecTable(rep.mto, ctx));
  return w.finish();
}
