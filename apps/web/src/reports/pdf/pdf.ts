// PDF reports (PRD §19, ADR-0004, ADR-0102): per-equipment A4 report, project summary and project MTO, drawn with
// jsPDF + jspdf-autotable in the Drafting sheet style (ADR-0100): a framed sheet, a drawing title block, ruled
// schedules and IBM Plex subsets, whatever style the app shows (`theme.ts` hard-codes the palette). Layout only:
// every number is the kernel's (KERNEL §19), rounded by units/. Deterministic: creation date and file id come from
// the report, so the same report gives the same bytes.
import { sha256Hex, unitLabel, utf8, type EquipmentReport, type ProjectReport } from '@oet/tonnage-core';
import { jsPDF } from 'jspdf';
import { autoTable, type CellHookData } from 'jspdf-autotable';
import { t } from '../../app/i18n';
import { tf } from '../../components/table/text';
import { costNote, type CostPage } from '../cost';
import { drawSketchFrame, drawTankSketch, SKETCH_STRIP, tankSketchBoxHeight } from './tank-sketch';
import {
  appendixTables,
  bomTables,
  cellText,
  num,
  diagnosticsTable,
  equipmentHeaderTable,
  equipmentTitleBlock,
  omitRows,
  projectTitleBlock,
  TITLE_BLOCK_EQUIPMENT,
  TITLE_BLOCK_PROJECT,
  type TitleCell,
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
import { DRAFTING, LINE } from '../theme';

/** TTF bytes of the four report fonts (src/reports/pdf/fonts, ADR-0102): Plex Sans and Plex Mono, regular and semibold. */
export interface PdfFonts {
  sans: Uint8Array;
  sansBold: Uint8Array;
  mono: Uint8Array;
  monoBold: Uint8Array;
}

const SANS = 'PlexSans';
const MONO = 'PlexMono';
const FRAME = 9; // sheet frame inset from the page edge, mm
const MARGIN = 14; // content margin, mm
const FIRST_TOP = 13; // first line of page 1 (the title block sits there; no running header on sheet 1)
const TOP = 22; // first content line on later sheets, below the running header, mm
const BOTTOM = 24; // space kept for the title strip, mm
const STRIP = 8; // height of the title strip at the foot of every sheet, mm
const TEXT = 8; // body font size, pt
const BLOCK_H = 13; // title block height, mm
const INK = DRAFTING.ink;
const FAINT = DRAFTING.faint;
const RULE = DRAFTING.rule;
const HEAD_FILL = DRAFTING.sunken;

function binary(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

/** Plex Mono has no Greek or shapes: a string with them is set in Plex Sans instead (UI-DESIGN §3). */
export function monoCovers(text: string): boolean {
  return !/[Ͱ-Ͽ■-◿]/.test(text);
}

interface Running {
  /** Left of the running header on sheets after the first, e.g. `V-101 — Equipment weight report`. */
  title: string;
  /** Right of the running header, e.g. the doc number and rev. */
  right: string;
  /** Left cell of the title strip, e.g. the app version, `Estimate`, datasets and the content hash. */
  footer: string;
  /** Caption above the title block on sheet 1, e.g. `Equipment weight report`. */
  caption: string;
}

/** `Finished (kg)` → label `Finished`, unit `kg`; a head without a trailing unit keeps the whole text as the label. */
export function splitHead(column: string): { label: string; unit?: string } {
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(column);
  return m && m[1] ? { label: m[1], unit: m[2] ?? '' } : { label: column };
}

class Writer {
  readonly doc: jsPDF;
  y = FIRST_TOP;
  section = 0;
  readonly width: number;
  readonly height: number;
  private readonly headText = new WeakMap<
    object,
    { label: string[]; unit: string | undefined; done: boolean }
  >();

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
    const add = (file: string, bytes: Uint8Array, name: string, style: 'normal' | 'bold'): void => {
      this.doc.addFileToVFS(file, binary(bytes));
      this.doc.addFont(file, name, style);
    };
    add('PlexSans-Regular.ttf', fonts.sans, SANS, 'normal');
    add('PlexSans-SemiBold.ttf', fonts.sansBold, SANS, 'bold');
    add('PlexMono-Regular.ttf', fonts.mono, MONO, 'normal');
    add('PlexMono-SemiBold.ttf', fonts.monoBold, MONO, 'bold');
    this.doc.setFont(SANS, 'normal');
    this.doc.setCreationDate(new Date(Date.parse(date) || 0));
    this.doc.setFileId(fileId);
    this.doc.setProperties({ title: running.title, creator: 'Tonnage', subject: t('report.estimate') });
    this.width = this.doc.internal.pageSize.getWidth();
    this.height = this.doc.internal.pageSize.getHeight();
  }

  /** Set the font for `text`: Plex Mono when `mono` and the text is covered, else Plex Sans. */
  font(text: string, mono: boolean, bold = false): void {
    this.doc.setFont(mono && monoCovers(text) ? MONO : SANS, bold ? 'bold' : 'normal');
  }

  /** Start a new page when fewer than `mm` remain. */
  need(mm: number): void {
    if (this.y + mm > this.height - BOTTOM) {
      this.doc.addPage();
      this.y = TOP;
    }
  }

  /**
   * Section heading. Level 1 is a numbered sheet-style heading (`01  WEIGHTS PER UNIT`, number in the accent);
   * level 2 (a table's own title) is a short semibold caps line.
   */
  heading(text: string, size = 11): void {
    const level1 = size >= 11;
    // Keep a heading with the first rows of what follows it.
    this.need(level1 ? 32 : 18);
    this.doc.setFontSize(level1 ? 8.5 : 7);
    let x = MARGIN;
    if (level1) {
      this.section += 1;
      const n = String(this.section).padStart(2, '0');
      this.doc.setFont(MONO, 'bold');
      this.doc.setTextColor(...DRAFTING.accent);
      this.doc.text(n, x, this.y + 4);
      x += 7;
    }
    this.doc.setFont(SANS, 'bold');
    this.doc.setTextColor(...INK);
    this.doc.text(text.toUpperCase(), x, this.y + 4, { charSpace: level1 ? 0.3 : 0.2 });
    this.y += level1 ? 7 : 6;
  }

  note(text: string): void {
    this.doc.setFont(SANS, 'normal');
    this.doc.setFontSize(TEXT - 0.5);
    this.doc.setTextColor(...FAINT);
    const lines = this.doc.splitTextToSize(text, this.width - 2 * MARGIN) as string[];
    this.need(lines.length * 3.5 + 2);
    this.doc.text(lines, MARGIN, this.y + 3);
    this.y += lines.length * 3.5 + 2;
  }

  /** The drawing title block (ADR-0100): one framed row of cells, each a small capital label over its value. */
  titleBlock(cells: readonly TitleCell[]): void {
    const doc = this.doc;
    const total = this.width - 2 * MARGIN;
    const sum = cells.reduce((a, c) => a + c.width, 0);
    // Caption above the block: sheet title left, the estimate flag right.
    doc.setFont(SANS, 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...FAINT);
    doc.text(`TONNAGE · ${this.running.caption.toUpperCase()}`, MARGIN, this.y + 2.5, { charSpace: 0.25 });
    doc.text(t('report.estimate').toUpperCase(), this.width - MARGIN - 0.25, this.y + 2.5, {
      align: 'right',
      charSpace: 0.25,
    });
    const top = this.y + 4;
    let x = MARGIN;
    cells.forEach((c, i) => {
      const w = (c.width / sum) * total;
      const inner = w - 3.6;
      doc.setFont(SANS, 'bold');
      doc.setFontSize(5.2);
      doc.setTextColor(...FAINT);
      doc.text(c.label.toUpperCase(), x + 1.8, top + 3.2, { charSpace: 0.2, maxWidth: inner });
      doc.setTextColor(...INK);
      if (c.kind === 'maturity') {
        const pad = 1.4;
        const diamond = 1.3;
        doc.setFont(SANS, 'bold');
        doc.setFontSize(6.3);
        const tw = doc.getTextWidth(c.value);
        const bw = Math.min(inner, tw + 2 * pad + diamond * 2 + 1.2);
        doc.setDrawColor(...INK);
        doc.setLineWidth(LINE.head);
        doc.rect(x + 1.8, top + 5.2, bw, 4.4);
        const cx = x + 1.8 + pad + diamond;
        const cy = top + 7.4;
        doc.setFillColor(...INK);
        doc.lines(
          [
            [diamond, diamond],
            [-diamond, diamond],
            [-diamond, -diamond],
          ],
          cx,
          cy - diamond,
          [1, 1],
          'F',
          true,
        );
        doc.text(c.value, cx + diamond + 1.2, cy + 0.9, { maxWidth: inner });
      } else if (c.kind === 'tag' || c.kind === 'mono') {
        const bold = c.kind === 'tag';
        this.font(c.value, true, bold);
        const max = c.kind === 'tag' ? 14 : 7.5;
        // Shrink to fit the cell: mono is 0.6 em wide, 1 pt = 0.3528 mm.
        const mmPerPt = 0.6 * 0.3528;
        const fit = inner / (Math.max(1, c.value.length) * mmPerPt);
        if (fit >= 5.5) {
          doc.setFontSize(Math.min(max, fit));
          doc.text(c.value, x + 1.8, top + (c.kind === 'tag' ? 10.4 : 8.6));
        } else {
          // Too long even at 5.5 pt (e.g. a doc. no. built from a long project name): wrap onto two lines, cut with an ellipsis.
          const per = Math.max(1, Math.floor(inner / (5.5 * mmPerPt)));
          const lines = [c.value.slice(0, per), c.value.slice(per, 2 * per)];
          if (c.value.length > 2 * per) lines[1] = `${lines[1]!.slice(0, -1)}…`;
          doc.setFontSize(5.5);
          doc.text(lines, x + 1.8, top + 7.4, { lineHeightFactor: 1.2 });
        }
      } else {
        doc.setFont(SANS, 'normal');
        doc.setFontSize(8.5);
        let lines = doc.splitTextToSize(c.value, inner) as string[];
        if (lines.length > 1) {
          doc.setFontSize(7.2);
          lines = (doc.splitTextToSize(c.value, inner) as string[]).slice(0, 2);
        }
        doc.text(lines, x + 1.8, top + (lines.length > 1 ? 7.4 : 8.6), { lineHeightFactor: 1.15 });
      }
      x += w;
      if (i < cells.length - 1) {
        doc.setDrawColor(...DRAFTING.ruleStrong);
        doc.setLineWidth(LINE.head);
        doc.line(x, top, x, top + BLOCK_H);
      }
    });
    doc.setDrawColor(...INK);
    doc.setLineWidth(LINE.frame);
    doc.rect(MARGIN, top, total, BLOCK_H);
    this.y = top + BLOCK_H + 5;
  }

  /**
   * A ruled schedule (ADR-0100): 0.5 mm ink rule on top, 0.25 mm under the head, hairlines between rows, a closing
   * 0.25 mm rule; column heads in capitals with the unit on its own mono line; numbers right-aligned in mono; `—`
   * in faint ink where a number does not apply.
   */
  table(tb: ReportTable, opts: { keyValue?: boolean; widths?: Record<number, number> } = {}): void {
    // Keep a small table whole: start a new page when its first rows would not fit.
    this.need(Math.min(tb.rows.length, 10) * 5.5 + 14);
    if (tb.title) this.heading(tb.title, 9);
    const doc = this.doc;
    const numeric = new Set(tb.numeric ?? []);
    const showHead = !opts.keyValue && tb.columns.some((c) => c !== '');
    const columnStyles: Record<number, { halign?: 'right'; cellWidth?: number; fontStyle?: 'bold' }> = {};
    for (const i of numeric) columnStyles[i] = { halign: 'right' };
    for (const [i, w] of Object.entries(opts.widths ?? {}))
      columnStyles[Number(i)] = { ...columnStyles[Number(i)], cellWidth: w };
    if (opts.keyValue) columnStyles[0] = { ...columnStyles[0], cellWidth: 34 };
    const rows = tb.rows;
    const lastRow = rows.length - 1;
    const headCells = this.headText;
    autoTable(doc, {
      startY: this.y,
      margin: { left: MARGIN, right: MARGIN, top: TOP, bottom: BOTTOM },
      head: showHead ? [tb.columns] : [],
      body: rows.map((r) => tb.columns.map((_, i) => cellText(r[i]))),
      theme: 'plain',
      styles: {
        font: SANS,
        fontSize: TEXT - 0.5,
        cellPadding: { top: 0.9, bottom: 0.9, left: 1.2, right: 1.2 },
        textColor: INK,
        lineColor: RULE,
        lineWidth: { bottom: LINE.hair },
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: {
        font: SANS,
        fontStyle: 'bold',
        fontSize: 6,
        fillColor: HEAD_FILL,
        textColor: INK,
        cellPadding: { top: 1.1, bottom: 1, left: 1.2, right: 1.2 },
      },
      columnStyles,
      didParseCell: (data: CellHookData) => {
        const col = data.column.index;
        if (data.section === 'head') {
          if (numeric.has(col)) data.cell.styles.halign = 'right';
          const { label, unit } = splitHead(tb.columns[col] ?? '');
          data.cell.text = unit === undefined ? [label.toUpperCase()] : [label.toUpperCase(), unit || ' '];
          headCells.set(data.cell, { label: [], unit, done: false });
          return;
        }
        if (data.section !== 'body') return;
        const cell = rows[data.row.index]?.[col];
        const text = cellText(cell);
        const boldRow = !!(cell && typeof cell === 'object' && cell.style && cell.style !== 'plain');
        if (boldRow) data.cell.styles.fontStyle = 'bold';
        if (opts.keyValue && col === 0) {
          data.cell.text = data.cell.text.map((x) => x.toUpperCase());
          data.cell.styles.fontSize = 6.3;
          data.cell.styles.textColor = FAINT;
          data.cell.styles.fontStyle = 'bold';
          return;
        }
        if (numeric.has(col)) {
          data.cell.styles.halign = 'right';
          if (text === '') {
            data.cell.text = ['—'];
            data.cell.styles.textColor = FAINT;
          }
          if (monoCovers(text)) data.cell.styles.font = MONO;
        } else if (/^sha256-[0-9a-f]+$/.test(text)) data.cell.styles.font = MONO;
      },
      willDrawCell: (data: CellHookData) => {
        // Heads are drawn in didDrawCell (label caps, unit on its own mono line).
        if (data.section === 'head') {
          const lines = data.cell.text;
          const entry = headCells.get(data.cell);
          // The head row is drawn again on every page it repeats on: read the wrapped lines the first time only.
          if (entry && !entry.done) {
            entry.done = true;
            const unit = entry.unit === undefined ? undefined : lines[lines.length - 1];
            entry.label = entry.unit === undefined ? [...lines] : lines.slice(0, -1);
            entry.unit = unit;
          }
          data.cell.text = [];
        }
      },
      didDrawCell: (data: CellHookData) => {
        const { cell } = data;
        doc.setDrawColor(...INK);
        const top = cell.y;
        const bottom = cell.y + cell.height;
        if (data.section === 'head') {
          const entry = headCells.get(cell);
          const right = cell.styles.halign === 'right';
          const x = right ? cell.x + cell.width - cell.padding('right') : cell.x + cell.padding('left');
          const align = right ? ('right' as const) : ('left' as const);
          doc.setFont(SANS, 'bold');
          doc.setFontSize(6);
          doc.setTextColor(...INK);
          let y = top + cell.padding('top') + 1.9;
          for (const line of entry?.label ?? []) {
            doc.text(line, x, y, { align });
            y += 2.4;
          }
          if (entry?.unit && entry.unit.trim()) {
            doc.setFont(MONO, 'normal');
            doc.setFontSize(5.6);
            doc.setTextColor(...FAINT);
            doc.text(entry.unit, x, y, { align });
          }
          doc.setLineWidth(LINE.schedule);
          doc.line(cell.x, top, cell.x + cell.width, top);
          doc.setLineWidth(LINE.head);
          doc.line(cell.x, bottom, cell.x + cell.width, bottom);
        } else if (data.section === 'body') {
          if (!showHead && data.row.index === 0) {
            doc.setLineWidth(LINE.schedule);
            doc.line(cell.x, top, cell.x + cell.width, top);
          }
          if (data.row.index === lastRow) {
            doc.setLineWidth(LINE.head);
            doc.line(cell.x, bottom, cell.x + cell.width, bottom);
          }
        }
      },
    });
    this.y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
  }

  /** A cost page (ADR-0092): its own page, headed "Cost (estimate)", the note, then the cost tables. */
  costPage(cost: CostPage): void {
    this.doc.addPage();
    this.y = TOP;
    this.heading(t('cost.title'));
    this.note(costNote(cost.currency));
    for (const tb of cost.tables) this.table(tb);
  }

  /** On every sheet: the frame, a running header after sheet 1, and the title strip with `Sheet p / n`. */
  finish(): Uint8Array {
    const doc = this.doc;
    const n = doc.getNumberOfPages();
    const w = this.width;
    const h = this.height;
    const left = FRAME;
    const right = w - FRAME;
    const stripTop = h - FRAME - STRIP;
    const sheetCell = 26;
    for (let p = 1; p <= n; p++) {
      doc.setPage(p);
      if (p > 1) {
        doc.setFont(SANS, 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...INK);
        doc.text(this.running.title, MARGIN, 14.5);
        this.font(this.running.right, true);
        doc.setFontSize(7);
        doc.text(this.running.right, w - MARGIN, 14.5, { align: 'right' });
        doc.setDrawColor(...INK);
        doc.setLineWidth(LINE.head);
        doc.line(MARGIN, 17, w - MARGIN, 17);
      }
      doc.setDrawColor(...INK);
      doc.setLineWidth(LINE.frame);
      doc.rect(left, FRAME, right - left, h - 2 * FRAME);
      doc.line(left, stripTop, right, stripTop);
      doc.setDrawColor(...DRAFTING.ruleStrong);
      doc.setLineWidth(LINE.head);
      doc.line(right - sheetCell, stripTop, right - sheetCell, h - FRAME);
      doc.setFont(SANS, 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...FAINT);
      const footer = doc.splitTextToSize(this.running.footer, right - left - sheetCell - 7) as string[];
      doc.text(footer.slice(0, 3), left + 3, stripTop + 2.8, { lineHeightFactor: 1.2 });
      doc.setFont(SANS, 'bold');
      doc.setFontSize(5.2);
      doc.text(t('report.sheetNo').toUpperCase(), right - sheetCell + 2, stripTop + 2.9, { charSpace: 0.2 });
      doc.setFont(MONO, 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      doc.text(
        `${String(p).padStart(2, '0')} / ${String(n).padStart(2, '0')}`,
        right - sheetCell + 2,
        stripTop + 6.4,
      );
    }
    return new Uint8Array(doc.output('arraybuffer'));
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
    caption: t('report.equipmentReport'),
  });
  w.titleBlock(equipmentTitleBlock(rep));
  w.table(omitRows(equipmentHeaderTable(rep), TITLE_BLOCK_EQUIPMENT), { keyValue: true });
  const tank = rep.tank;
  if (options.drawSketch) {
    w.need(80);
    options.drawSketch(w.doc, { x: MARGIN, y: w.y, width: w.width - 2 * MARGIN, height: 75 });
    w.y += 80;
  } else if (tank) {
    // Tank elevation from the kernel's sketch geometry (ADR-0072, ADR-0079), to scale in a framed box.
    const width = w.width - 2 * MARGIN;
    const height = tankSketchBoxHeight(tank.equipmentId, tank.sketch, width);
    w.heading(t('report.tank.elevation'));
    w.need(height + SKETCH_STRIP + 14);
    const box = drawSketchFrame(
      w.doc,
      { x: MARGIN, y: w.y, width, height: height + SKETCH_STRIP },
      { view: t('report.tank.elevation'), tag: h.tag, scale: t('report.scaleNts') },
      { sans: SANS, mono: MONO },
    );
    drawTankSketch(w.doc, box, tank.equipmentId, tank.sketch);
    w.y += height + SKETCH_STRIP + 2;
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
    caption: title,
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
  w.titleBlock(projectTitleBlock(rep));
  w.table(omitRows(projectHeaderTable(rep), TITLE_BLOCK_PROJECT), { keyValue: true });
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
  w.titleBlock(projectTitleBlock(rep));
  w.table(omitRows(projectHeaderTable(rep), TITLE_BLOCK_PROJECT), { keyValue: true });
  w.table(mtoFamilyTable(rep.mto, ctx));
  w.table(mtoSpecTable(rep.mto, ctx));
  return w.finish();
}
