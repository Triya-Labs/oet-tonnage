// Report models (docs/KERNEL.md §19, PRD §17 and §19, ADR-0029): everything the per-equipment PDF/XLSX/CSV and
// the project summary/roll-up/MTO print, as plain data in SI (kg, m², m³, mm). Renderers in apps/web format and
// round with units/ and never recompute (ARCHITECTURE §5). Pure; never throws.
import type { EquipmentEvaluation } from '../evaluate/equipment';
import type { ProjectResult, SoftItem } from '../evaluate/project';
import { resolveSettings } from '../evaluate/settings';
import type { Equipment, EquipmentType } from '../model/equipment';
import type { Diagnostic, EquipmentResult, EvaluatedLine, PartUseResult, WeightTriple } from '../model/lines';
import type { ProjectDoc, Snapshot } from '../model/project';
import {
  BUCKETS,
  RULE_ROWS,
  type Bucket,
  type BucketFlags,
  type Category,
  type Maturity,
  type RuleRow,
  type UnitSystem,
} from '../model/scalars';
import type { EngineerProfile, ProjectSettings } from '../model/settings';
import { snapshotContentHash } from '../snapshots/index';
import {
  bomSections,
  insulationRows,
  nozzleSchedule,
  type BomSection,
  type InsulationRow,
  type NozzleScheduleRow,
} from './bom';
import { equipmentMto, mergeMto, type Mto } from './mto';
import { tankReport, type TankReport } from './tank';
import type { TankSketchStairRules } from '../evaluate/tank/sketch';

/** Fields a document number pattern may use (PRD §17). */
export interface DocNumberFields {
  /** `{PROJ}`: the project job no., else enquiry no., else name. */
  proj: string;
  /** `{AREA}`: the equipment unit/area; empty when not set. */
  area?: string;
  /** `{TAG}`. */
  tag: string;
  /** `{REV}`. */
  rev: string;
}

/**
 * Fill a document number pattern (PRD §17, KERNEL §19.3): `{PROJ}`, `{AREA}`, `{TAG}`, `{REV}` (case-sensitive)
 * are replaced; an empty field drops one separator next to it (`P-{AREA}-V1` → `P-V1`), so the number never
 * shows doubled or dangling `-`, `_`, `/` or `.` separators. Unknown placeholders are left as typed.
 */
export function documentNumber(pattern: string, fields: DocNumberFields): string {
  const values: Record<string, string> = {
    PROJ: fields.proj,
    AREA: fields.area ?? '',
    TAG: fields.tag,
    REV: fields.rev,
  };
  let s = pattern;
  for (const [key, value] of Object.entries(values)) {
    const token = `{${key}}`;
    if (value === '') {
      // Drop the placeholder with one separator after it, else with one before it.
      s = s.split(new RegExp(`${escapeRe(token)}[-_/.]`)).join('');
      s = s.split(new RegExp(`[-_/.]${escapeRe(token)}`)).join('');
    }
    s = s.split(token).join(value);
  }
  return s;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `{PROJ}` value: job no., else enquiry no., else project name. */
export function projectCode(project: Pick<ProjectDoc, 'jobNo' | 'enquiryNo' | 'name'>): string {
  return project.jobNo || project.enquiryNo || project.name;
}

/** The equipment's document number: its own `docNumber`, else the project pattern filled for `rev`. */
export function equipmentDocNumber(
  project: Pick<ProjectDoc, 'jobNo' | 'enquiryNo' | 'name' | 'docNumberPattern'>,
  equipment: Pick<Equipment, 'docNumber' | 'unitArea' | 'tag'>,
  rev: string,
): string {
  if (equipment.docNumber) return equipment.docNumber;
  const fields: DocNumberFields = { proj: projectCode(project), tag: equipment.tag, rev };
  if (equipment.unitArea !== undefined) fields.area = equipment.unitArea;
  return documentNumber(project.docNumberPattern, fields);
}

export interface ReportHeader {
  projectName: string;
  client?: string;
  enquiryNo?: string;
  jobNo?: string;
  unitSystem: UnitSystem;
  tag: string;
  service?: string;
  qty: number;
  type: EquipmentType;
  maturity: Maturity;
  designCode?: string;
  unitArea?: string;
  /** Revision label printed: the snapshot's, else the working rev. */
  rev: string;
  /** True when printed from the working state rather than an issued snapshot. */
  working: boolean;
  docNumber: string;
  preparedBy?: EngineerProfile;
  /** ISO date-time the report was generated (working) or the revision was issued (snapshot). */
  date: string;
  appVersion: string;
  /** Dataset name → version used, sorted by name. */
  datasetVersions: [string, string][];
  /**
   * Content hash (KERNEL §17.1): the snapshot's, or for the working state the hash a snapshot issued now would
   * carry; absent when the inputs do not validate.
   */
  contentHash?: string;
}

export interface LiquidRow {
  lineId: string;
  label: string;
  category: Category;
  /** Net liquid volume, m³. */
  volumeM3?: number;
  kg: number;
  buckets: BucketFlags;
}

export interface RuleRowInForce {
  row: RuleRow;
  buckets: BucketFlags;
}

export interface EquipmentReport {
  header: ReportHeader;
  /** Five weights per unit, kg (modelled, allowance, total). */
  weights: Record<Bucket, WeightTriple>;
  /** Exchangers: bundle weight per unit, kg, and its lines (PRD §9.6, §19.3; KERNEL §6.6). */
  bundle?: WeightTriple & { lineIds: string[] };
  /** Operating liquid and test water lines (PRD §19.3 liquid volumes). */
  liquids: LiquidRow[];
  sections: BomSection[];
  nozzles: NozzleScheduleRow[];
  insulation: InsulationRow[];
  /** Tanks only: course table, bottom, roof, structure, girders, access and the elevation geometry (KERNEL §19.5). */
  tank?: TankReport;
  /** Per unit (× 1). */
  mto: Mto;
  appendix: {
    parts: PartUseResult[];
    /** Quick-thickness helper lines per element (PRD §15). */
    helperLines: { elementId: string; component: string; calcLine: string }[];
    /** Rule matrix in force (project settings with the equipment's row overrides). */
    ruleMatrix: RuleRowInForce[];
    /** Allowance fraction in force per category present in the BOM, in category order of first line. */
    allowance: { category: Category; pct: number }[];
  };
  diagnostics: Diagnostic[];
}

export interface EquipmentReportOptions {
  appVersion: string;
  /** ISO date-time stamped on a working-state report. */
  generatedAt: string;
  preparedBy?: EngineerProfile;
  /** `rules.tank` stair rows (`tankSketchStairRules`) for the stairway's turns in a tank's elevation sketch. */
  stairRules?: TankSketchStairRules | undefined;
}

/** A report source: the working equipment with its evaluation, or an issued snapshot. */
export type EquipmentReportSource =
  { equipment: Equipment; evaluation: EquipmentEvaluation } | { snapshot: Snapshot };

function safeHash(content: Parameters<typeof snapshotContentHash>[0]): string | undefined {
  try {
    return snapshotContentHash(content);
  } catch {
    return undefined;
  }
}

function liquidRows(lines: readonly EvaluatedLine[]): LiquidRow[] {
  return lines
    .filter((l) => l.category === 'liquid' || l.category === 'test-water')
    .map((l) => {
      const row: LiquidRow = {
        lineId: l.id,
        label: l.label,
        category: l.category,
        kg: l.finishedKg,
        buckets: l.buckets,
      };
      if (l.volumeM3 !== undefined) row.volumeM3 = l.volumeM3;
      return row;
    });
}

function allowanceInForce(lines: readonly EvaluatedLine[]): { category: Category; pct: number }[] {
  const seen = new Map<Category, number>();
  for (const l of lines) if (!seen.has(l.category)) seen.set(l.category, l.allowancePct);
  return [...seen].map(([category, pct]) => ({ category, pct }));
}

/**
 * The per-equipment report model (KERNEL §19.3, PRD §19): header with doc number, rev, dataset versions and
 * content hash; five weights; liquids; BOM sections; nozzle schedule; insulation rows; MTO (with the
 * equipment's resolved scrap %); appendix (parts expanded, helper lines, rule matrix and allowance in force);
 * diagnostics. From an issued snapshot the rev, date, prepared-by, dataset versions and hash are the
 * snapshot's. Pure; never throws.
 */
export function equipmentReport(
  project: ProjectDoc,
  source: EquipmentReportSource,
  options: EquipmentReportOptions,
): EquipmentReport {
  let equipment: Equipment;
  let result: EquipmentResult;
  let projectSettings: ProjectSettings;
  let header: Pick<
    ReportHeader,
    'rev' | 'working' | 'date' | 'datasetVersions' | 'contentHash' | 'preparedBy'
  >;
  if ('snapshot' in source) {
    const s = source.snapshot;
    equipment = s.inputs;
    result = s.result;
    projectSettings = s.resolved.settings;
    header = {
      rev: s.rev,
      working: false,
      date: s.issuedAt,
      datasetVersions: sortedVersions(s.datasetVersions),
      contentHash: s.contentHash,
      preparedBy: s.preparedBy,
    };
  } else {
    equipment = source.equipment;
    result = source.evaluation.result;
    const r = source.evaluation.resolved;
    projectSettings = r.settings;
    header = {
      rev: equipment.workingRev,
      working: true,
      date: options.generatedAt,
      datasetVersions: sortedVersions(r.datasetVersions),
    };
    const hash = safeHash({
      inputs: equipment,
      resolved: { settings: r.settings, parts: r.parts, datasetRows: r.datasetRows },
      result,
    });
    if (hash !== undefined) header.contentHash = hash;
    if (options.preparedBy) header.preparedBy = options.preparedBy;
  }
  const settings = resolveSettings(projectSettings, equipment.settingsOverride);

  const full: ReportHeader = {
    projectName: project.name,
    unitSystem: project.unitSystem,
    tag: equipment.tag,
    qty: equipment.qty,
    type: equipment.type,
    maturity: equipment.maturity,
    docNumber: equipmentDocNumber(project, equipment, header.rev),
    appVersion: options.appVersion,
    ...header,
  };
  if (project.client !== undefined) full.client = project.client;
  if (project.enquiryNo !== undefined) full.enquiryNo = project.enquiryNo;
  if (project.jobNo !== undefined) full.jobNo = project.jobNo;
  if (equipment.service !== undefined) full.service = equipment.service;
  if (equipment.designCode !== undefined) full.designCode = equipment.designCode;
  if (equipment.unitArea !== undefined) full.unitArea = equipment.unitArea;

  const helperLines =
    'elements' in equipment.body
      ? equipment.body.elements.flatMap((e) =>
          e.thicknessFromHelper
            ? [
                {
                  elementId: e.id,
                  component: e.thicknessFromHelper.component,
                  calcLine: e.thicknessFromHelper.calcLine,
                },
              ]
            : [],
        )
      : [];

  const tank = tankReport(equipment, result, {
    settings,
    ...(options.stairRules ? { stairRules: options.stairRules } : {}),
  });

  return {
    header: full,
    weights: result.weights,
    ...(result.bundle ? { bundle: result.bundle } : {}),
    liquids: liquidRows(result.lines),
    sections: bomSections(result),
    nozzles: nozzleSchedule(equipment, result, settings),
    insulation: insulationRows(equipment, result),
    ...(tank ? { tank } : {}),
    mto: equipmentMto(equipment, result, { scrapPct: settings.scrapPct }),
    appendix: {
      parts: result.parts ?? [],
      helperLines,
      ruleMatrix: RULE_ROWS.map((row) => ({ row, buckets: settings.ruleMatrix[row] })),
      allowance: allowanceInForce(result.lines),
    },
    diagnostics: result.diagnostics,
  };
}

function sortedVersions(v: Record<string, string>): [string, string][] {
  return Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export interface ProjectEquipmentRow {
  equipmentId: string;
  tag: string;
  service?: string;
  type: EquipmentType;
  qty: number;
  maturity: Maturity;
  subCategoryId: string;
  subCategoryName?: string;
  rev: string;
  docNumber: string;
  /** Weights per unit, kg. */
  weights: Record<Bucket, WeightTriple>;
  /** Weights × qty, kg. */
  totals: Record<Bucket, WeightTriple>;
  /** Count of error diagnostics on the equipment (a partial weight never looks complete). */
  errors: number;
  warnings: number;
}

export interface ProjectReport {
  header: {
    projectName: string;
    client?: string;
    enquiryNo?: string;
    jobNo?: string;
    unitSystem: UnitSystem;
    date: string;
    appVersion: string;
    preparedBy?: EngineerProfile;
    /** Union of the equipment dataset versions; a dataset used at two versions lists both, sorted. */
    datasetVersions: [string, string][];
  };
  equipment: ProjectEquipmentRow[];
  /** Σ × qty, kg. */
  totals: Record<Bucket, WeightTriple>;
  subCategories: { subCategoryId: string; name?: string; weights: Record<Bucket, WeightTriple> }[];
  softItems: (SoftItem & { service?: string })[];
  /** Project MTO: equipment MTOs × qty, merged (each with its own resolved scrap %). */
  mto: Mto;
  diagnostics: Diagnostic[];
}

function scaled(w: Record<Bucket, WeightTriple>, k: number): Record<Bucket, WeightTriple> {
  const out = {} as Record<Bucket, WeightTriple>;
  for (const b of BUCKETS) {
    const t = w[b];
    out[b] = { modelled: t.modelled * k, allowance: t.allowance * k, total: t.total * k };
  }
  return out;
}

/**
 * The project summary / roll-up / MTO model (KERNEL §19.4, PRD §19 other formats): one row per equipment
 * (weights per unit and × qty, maturity, rev, doc number, diagnostic counts), project totals and sub-category
 * totals from `ProjectResult`, soft items, and the project MTO (each equipment's MTO × qty, merged).
 * Pure; never throws.
 */
export function projectReport(
  project: ProjectDoc,
  result: ProjectResult,
  options: EquipmentReportOptions,
): ProjectReport {
  const names = new Map(project.subCategories.map((s) => [s.id, s.name]));
  const versions = new Set<string>();
  const rows: ProjectEquipmentRow[] = [];
  const mtos: Mto[] = [];
  project.equipment.forEach((e, i) => {
    const ev = result.equipment[i];
    if (!ev) return;
    for (const [n, v] of Object.entries(ev.resolved.datasetVersions)) versions.add(`${n}\u0000${v}`);
    const row: ProjectEquipmentRow = {
      equipmentId: e.id,
      tag: e.tag,
      type: e.type,
      qty: e.qty,
      maturity: e.maturity,
      subCategoryId: e.subCategoryId,
      rev: e.workingRev,
      docNumber: equipmentDocNumber(project, e, e.workingRev),
      weights: ev.result.weights,
      totals: scaled(ev.result.weights, e.qty),
      errors: ev.result.diagnostics.filter((d) => d.severity === 'error').length,
      warnings: ev.result.diagnostics.filter((d) => d.severity === 'warning').length,
    };
    if (e.service !== undefined) row.service = e.service;
    const sub = names.get(e.subCategoryId);
    if (sub !== undefined) row.subCategoryName = sub;
    rows.push(row);
    const settings = resolveSettings(ev.resolved.settings, e.settingsOverride);
    mtos.push(equipmentMto(e, ev.result, { scrapPct: settings.scrapPct, multiplier: e.qty }));
  });
  const services = new Map(project.equipment.map((e) => [e.id, e.service]));
  const header: ProjectReport['header'] = {
    projectName: project.name,
    unitSystem: project.unitSystem,
    date: options.generatedAt,
    appVersion: options.appVersion,
    datasetVersions: [...versions].sort().map((s) => s.split('\u0000') as [string, string]),
  };
  if (project.client !== undefined) header.client = project.client;
  if (project.enquiryNo !== undefined) header.enquiryNo = project.enquiryNo;
  if (project.jobNo !== undefined) header.jobNo = project.jobNo;
  if (options.preparedBy) header.preparedBy = options.preparedBy;
  return {
    header,
    equipment: rows,
    totals: result.totals,
    subCategories: result.subCategories.map((s) => {
      const name = names.get(s.subCategoryId);
      return name === undefined ? { ...s } : { ...s, name };
    }),
    softItems: result.softItems.map((s) => {
      const service = services.get(s.equipmentId);
      return service === undefined ? { ...s } : { ...s, service };
    }),
    mto: mergeMto(mtos),
    diagnostics: result.diagnostics,
  };
}
