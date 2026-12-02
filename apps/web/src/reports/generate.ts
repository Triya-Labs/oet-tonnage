// Report generation entry (PRD §19, ADR-0004). The UI loads this module with a dynamic import, so jsPDF, the
// workbook writer and the fonts stay out of the initial bundle. Kernel report models in, file bytes out.
import {
  equipmentCost,
  equipmentReport,
  projectCode,
  projectCost,
  projectReport,
  snapshotCost,
  type EquipmentCost,
  type EngineerProfile,
  type ProjectDoc,
  type ProjectResult,
  type TankSketchStairRules,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { equipmentPdf, projectMtoPdf, projectSummaryPdf, type PdfFonts } from './pdf/pdf';
import { equipmentCostTables, projectCostTables, type CostPage } from './cost';
import type { ReportContext } from './tables';
import { bomCsv, equipmentWorkbook, projectMtoWorkbook, projectWorkbook } from './workbooks';

export const REPORT_KINDS = [
  'equipment-pdf',
  'equipment-xlsx',
  'bom-csv',
  'project-pdf',
  'project-xlsx',
  'project-mto-pdf',
  'project-mto-xlsx',
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export interface ReportRequest {
  project: ProjectDoc;
  result: ProjectResult;
  /** Equipment for `equipment-*` kinds; `bom-csv` lists this one, or every equipment when omitted. */
  equipmentId?: string;
  /**
   * An issued revision (PRD §17, ADR-0033): `equipment-pdf` / `equipment-xlsx` / `bom-csv` print that snapshot,
   * with its rev, issue date, prepared-by, dataset versions and content hash, instead of the working state.
   */
  snapshotId?: string | undefined;
  appVersion: string;
  /** ISO date-time stamped on working-state reports (the caller passes "now"). */
  generatedAt: string;
  preparedBy?: EngineerProfile;
  /** Family id → name from the `materials` dataset. */
  familyNames?: Readonly<Record<string, string>>;
  /** `rules.tank` stair rows for a tank's elevation (the stairway's turns); a spiral is a stand-in without them. */
  stairRules?: TankSketchStairRules | undefined;
  /**
   * "Strip cost data" (PRD §16, ADR-0092): leave the cost pages out. Without it a cost page is added exactly when the
   * project (or, for an issued revision, the snapshot) carries a rate card.
   */
  stripCost?: boolean | undefined;
}

const PDF = 'application/pdf';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CSV = 'text/csv;charset=utf-8';

/** A file name safe on Windows, macOS and Linux: reserved characters become `-`, runs collapse, ≤ 120 chars. */
export function safeFileName(base: string, ext: string): string {
  const cleaned = base
    // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 120);
  return `${cleaned || 'tonnage'}.${ext}`;
}

/** Fonts for PDFs: fetched from the app's own origin (precached by the service worker). */
export async function loadPdfFonts(): Promise<PdfFonts> {
  const urls = await Promise.all([
    import('./pdf/fonts/PlexSans-Regular.ttf?url'),
    import('./pdf/fonts/PlexSans-SemiBold.ttf?url'),
    import('./pdf/fonts/PlexMono-Regular.ttf?url'),
    import('./pdf/fonts/PlexMono-SemiBold.ttf?url'),
  ]);
  const get = async (url: string): Promise<Uint8Array> =>
    new Uint8Array(await (await fetch(url)).arrayBuffer());
  const [sans, sansBold, mono, monoBold] = await Promise.all(urls.map((m) => get(m.default)));
  return { sans: sans!, sansBold: sansBold!, mono: mono!, monoBold: monoBold! };
}

/**
 * Build one report file from a project and its evaluation (never recomputes, rules/web.md). Equipment kinds
 * need `equipmentId`; an unknown id is an error. `fonts` defaults to `loadPdfFonts` (injected in tests).
 */
export async function generateReport(
  kind: ReportKind,
  req: ReportRequest,
  fonts: () => Promise<PdfFonts> = loadPdfFonts,
): Promise<ReportFile> {
  const ctx: ReportContext = { system: req.project.unitSystem, rounding: req.project.settings.rounding };
  if (req.familyNames) ctx.familyNames = req.familyNames;
  const opts = {
    appVersion: req.appVersion,
    generatedAt: req.generatedAt,
    ...(req.stairRules ? { stairRules: req.stairRules } : {}),
  };
  const options = req.preparedBy ? { ...opts, preparedBy: req.preparedBy } : opts;
  const equipmentReports = (ids?: string[]) =>
    req.project.equipment.flatMap((e, i) => {
      const evaluation = req.result.equipment[i];
      if (!evaluation || (ids && !ids.includes(e.id))) return [];
      return [equipmentReport(req.project, { equipment: e, evaluation }, options)];
    });
  // Cost pages (ADR-0092): from the kernel's cost functions, only with a rate card and not stripped.
  const card = req.stripCost ? undefined : req.project.settings.rateCard;
  const costPage = (cost: EquipmentCost | undefined): CostPage | undefined =>
    cost ? { currency: cost.currency, tables: equipmentCostTables(cost, ctx) } : undefined;
  const workingCost = (equipmentId: string): EquipmentCost | undefined => {
    const i = req.project.equipment.findIndex((e) => e.id === equipmentId);
    const e = req.project.equipment[i];
    const evaluation = req.result.equipment[i];
    if (!card || !e || !evaluation) return undefined;
    return equipmentCost(e, evaluation.result, card, {
      scrapPct: e.settingsOverride?.scrapPct ?? req.project.settings.scrapPct,
    });
  };
  const snapshotOf = () => req.project.snapshots.find((s) => s.id === req.snapshotId);
  const code = projectCode(req.project);
  const snapshotReport = () => {
    const snapshot = req.project.snapshots.find((s) => s.id === req.snapshotId);
    if (!snapshot) throw new Error(`No issued revision ${req.snapshotId ?? ''}.`);
    return equipmentReport(req.project, { snapshot }, options);
  };

  if (kind === 'equipment-pdf' || kind === 'equipment-xlsx') {
    const [rep] = req.snapshotId
      ? [snapshotReport()]
      : equipmentReports(req.equipmentId ? [req.equipmentId] : []);
    if (!rep) throw new Error(`No evaluated equipment ${req.equipmentId ?? '(none given)'}.`);
    // An issued revision is priced with the card it froze; the working state with the project's.
    const snapshot = req.snapshotId ? snapshotOf() : undefined;
    const cost = costPage(
      snapshot ? (req.stripCost ? undefined : snapshotCost(snapshot)) : workingCost(req.equipmentId ?? ''),
    );
    return kind === 'equipment-pdf'
      ? {
          name: safeFileName(rep.header.docNumber, 'pdf'),
          mime: PDF,
          bytes: equipmentPdf(rep, ctx, await fonts(), cost ? { cost } : {}),
        }
      : {
          name: safeFileName(rep.header.docNumber, 'xlsx'),
          mime: XLSX,
          bytes: equipmentWorkbook(rep, ctx, cost),
        };
  }
  if (kind === 'bom-csv') {
    const reps = req.snapshotId
      ? [snapshotReport()]
      : equipmentReports(req.equipmentId ? [req.equipmentId] : undefined);
    const base = (req.equipmentId || req.snapshotId) && reps[0] ? reps[0].header.docNumber : code;
    return {
      name: safeFileName(`${base} ${t('report.sheet.bom')}`, 'csv'),
      mime: CSV,
      bytes: new TextEncoder().encode(bomCsv(reps, ctx)),
    };
  }
  const project = projectReport(req.project, req.result, options);
  const pc = card ? projectCost(req.project, req.result) : undefined;
  const projectPage: CostPage | undefined = pc
    ? { currency: pc.currency, tables: projectCostTables(pc, ctx) }
    : undefined;
  switch (kind) {
    case 'project-pdf':
      return {
        name: safeFileName(`${code} ${t('report.projectSummary')}`, 'pdf'),
        mime: PDF,
        bytes: projectSummaryPdf(project, ctx, await fonts(), projectPage),
      };
    case 'project-xlsx':
      return {
        name: safeFileName(`${code} ${t('report.projectSummary')}`, 'xlsx'),
        mime: XLSX,
        bytes: projectWorkbook(
          project,
          equipmentReports(),
          ctx,
          pc && projectPage
            ? {
                project: projectPage,
                equipment: pc.equipment.map((e) => equipmentCostTables(e.cost, ctx)),
              }
            : undefined,
        ),
      };
    case 'project-mto-pdf':
      return {
        name: safeFileName(`${code} ${t('report.sheet.mto')}`, 'pdf'),
        mime: PDF,
        bytes: projectMtoPdf(project, ctx, await fonts()),
      };
    case 'project-mto-xlsx':
      return {
        name: safeFileName(`${code} ${t('report.sheet.mto')}`, 'xlsx'),
        mime: XLSX,
        bytes: projectMtoWorkbook(project, ctx),
      };
  }
}

/** Save a generated file through a temporary object URL (works offline; no network). */
export function downloadReport(file: ReportFile): void {
  const blob = new Blob([file.bytes as BlobPart], { type: file.mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
