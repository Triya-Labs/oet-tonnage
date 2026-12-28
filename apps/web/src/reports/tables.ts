// Report tables (PRD §19): the kernel's report models (KERNEL §19) laid out as titled tables of typed cells,
// shared by the XLSX, CSV and PDF renderers. Values are converted and rounded with core units/ (KERNEL §13);
// nothing here computes a weight (rules/web.md).
import {
  BUCKETS,
  bucketCode,
  display,
  unitLabel,
  type Bucket,
  type BomSection,
  type EquipmentReport,
  type MaterialForm,
  type Maturity,
  type MtoSpecRow,
  type ProjectReport,
  type Quantity,
  type RoundingTable,
  type UnitSystem,
  type WeightTriple,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { localizeLabel } from '../app/lineLabel';
import type { Cell, NumberCell, TextCell } from './xlsx/writer';

export interface ReportContext {
  system: UnitSystem;
  rounding?: RoundingTable;
  /** Material family id → display name (`materials` dataset); ids print as is when missing. */
  familyNames?: Readonly<Record<string, string>>;
}

export interface ReportTable {
  title?: string;
  columns: string[];
  rows: Cell[][];
  /** Columns holding numbers (right-aligned in PDF). */
  numeric?: number[];
}

const BUCKET_KEY: Record<Bucket, StringKey> = {
  fabrication: 'weight.fabrication',
  empty: 'weight.empty',
  operating: 'weight.operating',
  shopHydro: 'weight.shopHydro',
  siteHydro: 'weight.siteHydro',
};

/** A converted, rounded number cell (KERNEL §13.3); `null` for a missing value. */
export function num(
  si: number | undefined,
  q: Quantity,
  ctx: ReportContext,
  style?: NumberCell['style'],
): NumberCell | null {
  if (si === undefined) return null;
  const opts = ctx.rounding ? { rounding: ctx.rounding, fractions: false } : { fractions: false };
  const d = display(si, q, ctx.system, opts);
  const dot = d.text.indexOf('.');
  const cell: NumberCell = { v: d.value, decimals: dot < 0 ? 0 : d.text.length - dot - 1 };
  if (style) cell.style = style;
  return cell;
}

/** A fraction as a percent cell with one decimal (0.125 → 12.5). */
export function pct(fraction: number, style?: NumberCell['style']): NumberCell {
  const cell: NumberCell = { v: Math.round(fraction * 1000) / 10, decimals: 1 };
  if (style) cell.style = style;
  return cell;
}

export function bold(v: string): TextCell {
  return { v, style: 'bold' };
}

/** Column heading with its display unit: `Finished (kg)`. */
export function head(key: StringKey, q: Quantity | undefined, ctx: ReportContext): string {
  return q === undefined ? t(key) : `${t(key)} (${unitLabel(q, ctx.system)})`;
}

/** Text of a cell as printed (PDF, CSV): numbers with their decimals; `grouping` adds thousands commas. */
export function cellText(cell: Cell, grouping = true): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'string') return cell;
  if (typeof cell === 'number') return String(cell);
  if (typeof cell.v === 'string') return cell.v;
  if (!Number.isFinite(cell.v)) return '—';
  const { decimals } = cell as NumberCell;
  if (decimals === 'general') return String(cell.v);
  const fixed = cell.v.toFixed(decimals ?? 0);
  if (!grouping) return fixed;
  const [int, frac] = fixed.split('.') as [string, string | undefined];
  const sign = int.startsWith('-') ? '-' : '';
  const g = (sign ? int.slice(1) : int).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + g + (frac === undefined ? '' : `.${frac}`);
}

export const maturityText = (m: Maturity): string => t(`report.maturity.${m}` as StringKey);
const typeText = (type: string): string => t(`type.${type}` as StringKey);
const categoryText = (c: string): string => t(`settings.category.${c}` as StringKey);
export const formText = (f: MaterialForm): string => t(`report.form.${f}` as StringKey);
export const sectionText = (id: BomSection['id']): string => t(`report.section.${id}` as StringKey);
const yesNo = (b: boolean): string => t(b ? 'report.yes' : 'report.no');

/** Header block of an equipment report as label / value rows. */
export function equipmentHeaderTable(rep: EquipmentReport): ReportTable {
  const h = rep.header;
  const rows: Cell[][] = [];
  const add = (key: StringKey, v: string | number | undefined): void => {
    if (v !== undefined && v !== '') rows.push([bold(t(key)), v]);
  };
  add('report.field.project', h.projectName);
  add('report.field.client', h.client);
  add('report.field.enquiryNo', h.enquiryNo);
  add('report.field.jobNo', h.jobNo);
  add('report.field.tag', h.tag);
  add('report.field.service', h.service);
  add('report.field.qty', h.qty);
  add('report.field.type', h.type && typeText(h.type));
  add('report.field.maturity', maturityText(h.maturity));
  add('report.field.designCode', h.designCode);
  add('report.field.unitArea', h.unitArea);
  add('report.field.docNo', h.docNumber);
  add('report.field.rev', h.working ? `${h.rev} (${t('report.working')})` : h.rev);
  add('report.field.preparedBy', profileText(h.preparedBy));
  add('report.field.date', h.date.slice(0, 10));
  add('report.field.appVersion', h.appVersion);
  add('report.field.datasets', h.datasetVersions.map(([n, v]) => `${n} ${v}`).join(', ') || t('report.none'));
  add('report.field.contentHash', h.contentHash);
  return { columns: ['', ''], rows };
}

function profileText(p: { name: string; company?: string | undefined } | undefined): string | undefined {
  if (!p) return undefined;
  return p.company ? `${p.name}, ${p.company}` : p.name;
}

/** A title-block cell: a small capital label over its value. `width` is relative; the cells share the sheet width. */
export interface TitleCell {
  label: string;
  value: string;
  width: number;
  /** `tag`: large mono semibold; `mono`: mono; `maturity`: outlined tag with a diamond; default: Plex Sans. */
  kind?: 'tag' | 'mono' | 'maturity';
}

/** Header rows that the title block already shows (matched by their printed label). */
export const TITLE_BLOCK_EQUIPMENT: readonly StringKey[] = [
  'report.field.tag',
  'report.field.service',
  'report.field.qty',
  'report.field.type',
  'report.field.maturity',
  'report.field.docNo',
  'report.field.rev',
];
export const TITLE_BLOCK_PROJECT: readonly StringKey[] = [
  'report.field.project',
  'report.field.client',
  'report.field.enquiryNo',
  'report.field.jobNo',
  'report.field.date',
];

/** A header table without the rows whose label is one of `keys`. */
export function omitRows(tb: ReportTable, keys: readonly StringKey[]): ReportTable {
  const labels = new Set(keys.map((k) => t(k)));
  return { ...tb, rows: tb.rows.filter((r) => !labels.has(cellText(r[0]))) };
}

/** The equipment title block (ADR-0100, ADR-0102): tag, service, qty, maturity, rev, type, doc no. */
export function equipmentTitleBlock(rep: EquipmentReport): TitleCell[] {
  const h = rep.header;
  const rev = h.working ? `${t('report.field.rev')} (${t('report.working')})` : t('report.field.rev');
  return [
    { label: t('report.field.tag'), value: h.tag, width: 30, kind: 'tag' },
    { label: t('report.field.service'), value: h.service ?? '', width: 36 },
    { label: t('report.field.qty'), value: String(h.qty), width: 12, kind: 'mono' },
    { label: t('report.field.maturity'), value: maturityText(h.maturity), width: 30, kind: 'maturity' },
    { label: rev, value: h.rev, width: 20, kind: 'mono' },
    { label: t('report.field.type'), value: h.type ? typeText(h.type) : '', width: 30 },
    { label: t('report.field.docNo'), value: h.docNumber, width: 24, kind: 'mono' },
  ];
}

/** The project title block: project, client, enquiry and job numbers and the date (when given). */
export function projectTitleBlock(rep: ProjectReport): TitleCell[] {
  const h = rep.header;
  const cells: TitleCell[] = [
    { label: t('report.field.project'), value: h.projectName, width: 52 },
    { label: t('report.field.client'), value: h.client ?? '', width: 34 },
    { label: t('report.field.enquiryNo'), value: h.enquiryNo ?? '', width: 24, kind: 'mono' },
    { label: t('report.field.jobNo'), value: h.jobNo ?? '', width: 24, kind: 'mono' },
    { label: t('report.field.date'), value: h.date.slice(0, 10), width: 22, kind: 'mono' },
  ];
  return cells.filter((c) => c.value !== '' || c.label === t('report.field.project'));
}

/** Five weights as modelled / allowance / total rows. */
export function weightsTable(
  weights: Record<Bucket, WeightTriple>,
  q: Quantity,
  ctx: ReportContext,
  title = t('report.weights'),
): ReportTable {
  return {
    title,
    columns: [
      t('report.col.weight'),
      head('report.col.modelled', q, ctx),
      head('report.col.allowance', q, ctx),
      head('report.col.total', q, ctx),
    ],
    numeric: [1, 2, 3],
    rows: BUCKETS.map((b) => {
      const w = weights[b];
      return [
        t(BUCKET_KEY[b]),
        num(w.modelled, q, ctx),
        num(w.allowance, q, ctx),
        num(w.total, q, ctx, 'bold'),
      ];
    }),
  };
}

export function liquidsTable(rep: EquipmentReport, ctx: ReportContext): ReportTable {
  return {
    title: t('report.liquids'),
    columns: [
      t('report.col.item'),
      t('report.col.buckets'),
      head('report.col.volume', 'volume', ctx),
      head('report.col.weight', 'itemMass', ctx),
    ],
    numeric: [2, 3],
    rows: rep.liquids.map((l) => [
      localizeLabel(l.label, ctx.system, ctx.rounding),
      bucketCode(l.buckets),
      num(l.volumeM3, 'volume', ctx),
      num(l.kg, 'itemMass', ctx),
    ]),
  };
}

/** One BOM table per section (PRD §19.4), each closed by a subtotal row. */
export function bomTables(rep: EquipmentReport, ctx: ReportContext): ReportTable[] {
  return rep.sections.map((s) => ({
    title: sectionText(s.id),
    columns: [
      t('report.col.item'),
      t('report.col.buckets'),
      head('report.col.finished', 'itemMass', ctx),
      head('report.col.ordered', 'itemMass', ctx),
      t('report.col.allowancePct'),
      t('report.col.basis'),
    ],
    numeric: [2, 3, 4],
    rows: [
      ...s.lines.map((l) => [
        localizeLabel(l.label, ctx.system, ctx.rounding),
        bucketCode(l.buckets),
        num(l.finishedKg, 'itemMass', ctx),
        num(l.orderedKg ?? l.finishedKg, 'itemMass', ctx),
        pct(l.allowancePct),
        l.basis,
      ]),
      [
        bold(t('report.subtotal')),
        null,
        num(s.finishedKg, 'itemMass', ctx, 'bold'),
        num(s.orderedKg, 'itemMass', ctx, 'bold'),
        null,
        null,
      ],
    ],
  }));
}

/** The whole BOM as one flat table with a section column (XLSX sheet, CSV). */
export function flatBomTable(rep: EquipmentReport, ctx: ReportContext, withTag = false): ReportTable {
  const columns = [
    ...(withTag ? [t('report.field.tag')] : []),
    t('report.col.section'),
    t('report.col.line'),
    t('report.col.item'),
    t('report.col.category'),
    t('report.col.buckets'),
    head('report.col.finished', 'itemMass', ctx),
    head('report.col.ordered', 'itemMass', ctx),
    t('report.col.allowancePct'),
    head('report.col.area', 'area', ctx),
    head('report.col.volume', 'volume', ctx),
    t('report.col.basis'),
  ];
  const off = withTag ? 1 : 0;
  const rows: Cell[][] = [];
  for (const s of rep.sections)
    for (const l of s.lines)
      rows.push([
        ...(withTag ? [rep.header.tag] : []),
        sectionText(s.id),
        l.id,
        localizeLabel(l.label, ctx.system, ctx.rounding),
        l.category,
        bucketCode(l.buckets),
        num(l.finishedKg, 'itemMass', ctx),
        num(l.orderedKg ?? l.finishedKg, 'itemMass', ctx),
        pct(l.allowancePct),
        num(l.areaM2, 'area', ctx),
        num(l.volumeM3, 'volume', ctx),
        l.basis,
      ]);
  return { columns, rows, numeric: [5, 6, 7, 8, 9].map((i) => i + off) };
}

export function nozzleTable(rep: EquipmentReport, ctx: ReportContext): ReportTable {
  return {
    title: t('report.section.nozzles'),
    columns: [
      t('report.col.mark'),
      t('report.col.service'),
      t('report.field.qty'),
      t('report.col.nps'),
      t('report.col.rating'),
      t('report.col.flange'),
      t('report.col.schedule'),
      head('report.col.projection', 'length', ctx),
      `${t('report.col.pad')} (${unitLabel('length', ctx.system)})`,
      t('report.col.blind'),
      t('report.col.davit'),
      t('report.col.bolting'),
      head('report.col.weight', 'itemMass', ctx),
    ],
    numeric: [2, 7, 12],
    rows: rep.nozzles.map((n) => [
      n.mark,
      n.service ?? '',
      n.qty,
      `${n.nps}"`,
      n.cls,
      n.facing === undefined ? n.flangeType : `${n.flangeType} ${n.facing}`,
      n.schedule,
      num(n.projectionMm, 'length', ctx),
      n.pad
        ? `${cellText(num(n.pad.odMm, 'length', ctx))} × ${cellText(num(n.pad.thicknessMm, 'thickness', ctx))}`
        : t('report.none'),
      yesNo(n.blind),
      yesNo(n.davit),
      n.bolting ? `${n.bolting.studs} × ${n.bolting.note ?? ''}`.trim() : '',
      num(n.kg, 'itemMass', ctx),
    ]),
  };
}

export function insulationTable(rep: EquipmentReport, ctx: ReportContext): ReportTable {
  return {
    title: t('report.insulation'),
    columns: [
      t('report.col.type'),
      head('report.col.area', 'area', ctx),
      head('report.col.thickness', 'thickness', ctx),
      head('report.col.density', 'density', ctx),
      head('report.col.cladding', 'arealMass', ctx),
      head('report.col.insulation', 'itemMass', ctx),
      head('report.col.cladding', 'itemMass', ctx),
      head('report.col.weight', 'itemMass', ctx),
    ],
    numeric: [1, 2, 3, 4, 5, 6, 7],
    rows: rep.insulation.map((r) => [
      r.kind,
      num(r.areaM2, 'area', ctx),
      num(r.thicknessMm, 'thickness', ctx),
      num(r.densityKgM3, 'density', ctx),
      num(r.claddingKgPerM2, 'arealMass', ctx),
      num(r.insulationKg, 'itemMass', ctx),
      num(r.claddingKg, 'itemMass', ctx),
      num(r.kg, 'itemMass', ctx),
    ]),
  };
}

/** Stock size as printed: `t 12.0`, `NPS 6 SCH 40`, `OD 19.05 × 1.65`, `ISMC 100`. */
export function sizeText(r: MtoSpecRow, ctx: ReportContext): string {
  const parts: string[] = [];
  if (r.thicknessMm !== undefined) parts.push(`t ${cellText(num(r.thicknessMm, 'thickness', ctx))}`);
  if (r.nps !== undefined) parts.push(`NPS ${r.nps}`);
  if (r.schedule !== undefined) parts.push(`SCH ${r.schedule}`);
  if (r.odMm !== undefined)
    parts.push(
      `OD ${cellText(num(r.odMm, 'thickness', ctx))}${r.wallMm !== undefined ? ` × ${cellText(num(r.wallMm, 'thickness', ctx))}` : ''}`,
    );
  if (r.designation !== undefined) parts.push(r.designation);
  return parts.join(' ');
}

const familyText = (id: string, ctx: ReportContext): string => ctx.familyNames?.[id] ?? id;

/** Manager view: family × form (PRD §14). */
export function mtoFamilyTable(mto: EquipmentReport['mto'], ctx: ReportContext): ReportTable {
  const rows: Cell[][] = mto.byFamily.map((r) => [
    familyText(r.familyId, ctx),
    formText(r.form),
    num(r.finishedKg, 'itemMass', ctx),
    num(r.orderedKg, 'itemMass', ctx),
    num(r.scrapKg, 'itemMass', ctx),
    num(r.procurementKg, 'itemMass', ctx),
  ]);
  if (mto.unassignedKg !== 0)
    rows.push([t('report.unassigned'), null, num(mto.unassignedKg, 'itemMass', ctx), null, null, null]);
  return {
    title: t('report.mtoManager'),
    columns: [
      t('report.col.family'),
      t('report.col.form'),
      head('report.col.finished', 'itemMass', ctx),
      head('report.col.ordered', 'itemMass', ctx),
      head('report.col.scrap', 'itemMass', ctx),
      head('report.col.procurement', 'itemMass', ctx),
    ],
    numeric: [2, 3, 4, 5],
    rows,
  };
}

/** Procurement view: spec × form × size (plate list by thickness, pipe by NPS and schedule, …). */
export function mtoSpecTable(mto: EquipmentReport['mto'], ctx: ReportContext): ReportTable {
  return {
    title: t('report.mtoProcurement'),
    columns: [
      t('report.col.spec'),
      t('report.col.form'),
      t('report.col.size'),
      `${t('report.col.length')} (${ctx.system === 'metric' ? 'm' : 'ft'})`,
      head('report.col.finished', 'itemMass', ctx),
      head('report.col.ordered', 'itemMass', ctx),
      head('report.col.procurement', 'itemMass', ctx),
    ],
    numeric: [3, 4, 5, 6],
    rows: mto.bySpec.map((r) => [
      r.specName,
      formText(r.form),
      sizeText(r, ctx),
      r.lengthM === undefined ? null : lengthM(r.lengthM, ctx),
      num(r.finishedKg, 'itemMass', ctx),
      num(r.orderedKg, 'itemMass', ctx),
      num(r.procurementKg, 'itemMass', ctx),
    ]),
  };
}

/** Lengths of stock in m (or ft), two decimals; units/ has no metre quantity, so the mm display is scaled. */
function lengthM(m: number, ctx: ReportContext): NumberCell {
  const ftPerM = 1 / 0.3048;
  const v = ctx.system === 'metric' ? m : m * ftPerM;
  return { v: Math.round(v * 100) / 100, decimals: 2 };
}

export function diagnosticsTable(rep: Pick<EquipmentReport, 'diagnostics'>): ReportTable {
  return {
    title: t('report.diagnostics'),
    columns: [t('report.col.severity'), t('report.col.message')],
    rows: rep.diagnostics.length
      ? rep.diagnostics.map((d) => [t(`report.severity.${d.severity}`), d.message])
      : [[null, t('report.noDiagnostics')]],
  };
}

/** Appendix (PRD §19.7): parts expanded, quick-thickness lines, rule matrix and allowance in force. */
export function appendixTables(rep: EquipmentReport): ReportTable[] {
  const a = rep.appendix;
  const out: ReportTable[] = [];
  const lines = rep.sections.flatMap((s) => s.lines);
  /** The item in the BOM a line id or an element id belongs to: ids are ours, the engineer knows the item. */
  const item = (id: string): string =>
    lines.find((l) => l.id === id || l.id.startsWith(`${id}:`))?.label ?? t('report.none');
  if (a.parts.length)
    out.push({
      title: t('report.appendixParts'),
      columns: [t('report.col.item'), t('report.col.partVersion'), t('report.col.basis')],
      rows: a.parts.map((p) => [
        item(p.lineId),
        `${p.partVersion} (${t(`report.layer.${p.layer}`)})`,
        [
          p.inputs
            .map(
              (i) =>
                `${i.label ?? i.name} = ${i.value}${i.unit === 'none' || i.unit === 'count' ? '' : ` ${i.unit}`} (${t(`report.source.${i.source}`)})`,
            )
            .join(', '),
          ...p.basis,
        ]
          .filter(Boolean)
          .join('\n'),
      ]),
    });
  if (a.helperLines.length)
    out.push({
      title: t('report.appendixHelper'),
      columns: [t('report.col.item'), t('report.col.basis')],
      rows: a.helperLines.map((h) => [item(h.elementId), h.calcLine]),
    });
  out.push({
    title: t('report.appendixRules'),
    columns: [t('report.col.category'), t('report.col.buckets')],
    rows: a.ruleMatrix.map((r) => [categoryText(r.row), bucketCode(r.buckets)]),
  });
  out.push({
    title: t('report.appendixAllowance'),
    columns: [t('report.col.category'), t('report.col.allowancePct')],
    numeric: [1],
    rows: a.allowance.map((x) => [categoryText(x.category), pct(x.pct)]),
  });
  return out;
}

/** Project equipment list: five weights × qty in summary mass (t / sh tn), maturity, diagnostics counts. */
export function projectEquipmentTable(rep: ProjectReport, ctx: ReportContext): ReportTable {
  return {
    title: t('report.equipmentList'),
    columns: [
      t('report.field.tag'),
      t('report.field.service'),
      t('report.field.qty'),
      t('report.field.maturity'),
      t('report.field.subCategory'),
      t('report.field.rev'),
      ...BUCKETS.map((b) => head(BUCKET_KEY[b], 'summaryMass', ctx)),
      t('report.col.errors'),
      t('report.col.warnings'),
    ],
    numeric: [2, 6, 7, 8, 9, 10, 11, 12],
    rows: [
      ...rep.equipment.map((e) => [
        e.tag,
        e.service ?? '',
        e.qty,
        maturityText(e.maturity),
        e.subCategoryName ?? e.subCategoryId,
        e.rev,
        ...BUCKETS.map((b) => num(e.totals[b].total, 'summaryMass', ctx)),
        e.errors,
        e.warnings,
      ]),
      [
        bold(t('report.total')),
        null,
        null,
        null,
        null,
        null,
        ...BUCKETS.map((b) => num(rep.totals[b].total, 'summaryMass', ctx, 'bold')),
        null,
        null,
      ],
    ],
  };
}

export function subCategoryTable(rep: ProjectReport, ctx: ReportContext): ReportTable {
  return {
    title: t('report.subCategories'),
    columns: [t('report.field.subCategory'), ...BUCKETS.map((b) => head(BUCKET_KEY[b], 'summaryMass', ctx))],
    numeric: [1, 2, 3, 4, 5],
    rows: rep.subCategories.map((s) => [
      s.name ?? s.subCategoryId,
      ...BUCKETS.map((b) => num(s.weights[b].total, 'summaryMass', ctx)),
    ]),
  };
}

export function softItemsTable(rep: ProjectReport, ctx: ReportContext): ReportTable {
  return {
    title: t('report.softItems'),
    columns: [
      t('report.field.tag'),
      t('report.field.service'),
      t('report.field.maturity'),
      t('report.field.qty'),
      head('weight.fabrication', 'summaryMass', ctx),
    ],
    numeric: [3, 4],
    rows: rep.softItems.map((s) => [
      s.tag,
      s.service ?? '',
      maturityText(s.maturity),
      s.qty,
      num(s.fabricationKg, 'summaryMass', ctx),
    ]),
  };
}

export function projectHeaderTable(rep: ProjectReport): ReportTable {
  const h = rep.header;
  const rows: Cell[][] = [];
  const add = (key: StringKey, v: string | undefined): void => {
    if (v !== undefined && v !== '') rows.push([bold(t(key)), v]);
  };
  add('report.field.project', h.projectName);
  add('report.field.client', h.client);
  add('report.field.enquiryNo', h.enquiryNo);
  add('report.field.jobNo', h.jobNo);
  add('report.field.preparedBy', profileText(h.preparedBy));
  add('report.field.date', h.date.slice(0, 10));
  add('report.field.appVersion', h.appVersion);
  add('report.field.datasets', h.datasetVersions.map(([n, v]) => `${n} ${v}`).join(', ') || t('report.none'));
  return { columns: ['', ''], rows };
}
