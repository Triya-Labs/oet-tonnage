// BOM sections, nozzle schedule and insulation rows for reports (docs/KERNEL.md §19, PRD §19.4, ADR-0029).
// Pure regrouping of an evaluated equipment: no weight is computed here, only summed for subtotals.
import type { Equipment } from '../model/equipment';
import type { EquipmentResult, EvaluatedLine } from '../model/lines';
import type { ProjectSettings } from '../model/settings';
import type { Bucket, BucketFlags, Category } from '../model/scalars';
import { projectionFor } from '../evaluate/nozzles';

/** BOM sections in PRD §19.4 order. */
export const BOM_SECTIONS = [
  'pressure',
  'nozzles',
  'supports',
  'internals',
  'externals',
  'piping',
  'platforms',
  'insulation',
  'lining',
  'loose',
  'liquids',
] as const;
export type BomSectionId = (typeof BOM_SECTIONS)[number];

/** Section of each line category (KERNEL §19.1). Anchor bolts are listed with supports (they land in no bucket). */
export const BOM_SECTION_OF: Readonly<Record<Category, BomSectionId>> = {
  pressure: 'pressure',
  nozzle: 'nozzles',
  bolting: 'nozzles',
  support: 'supports',
  'anchor-bolt': 'supports',
  'welded-internal': 'internals',
  tray: 'internals',
  packing: 'internals',
  'welded-external': 'externals',
  coil: 'piping',
  piping: 'piping',
  platform: 'platforms',
  insulation: 'insulation',
  fireproofing: 'insulation',
  lining: 'lining',
  loose: 'loose',
  liquid: 'liquids',
  'test-water': 'liquids',
};

export interface BomSection {
  id: BomSectionId;
  /** The section's lines in evaluation (builder) order. */
  lines: EvaluatedLine[];
  /** Σ line finished mass, kg (per unit). */
  finishedKg: number;
  /** Σ (line ordered mass ?? finished mass), kg (per unit). */
  orderedKg: number;
}

/**
 * Group an equipment's evaluated lines into BOM sections (KERNEL §19.1, PRD §19.4): sections in
 * `BOM_SECTIONS` order, only those with lines, lines kept in evaluation order, with finished and ordered
 * subtotals in kg per unit. Pure; the line weights are the kernel's, unchanged.
 */
export function bomSections(result: Pick<EquipmentResult, 'lines'>): BomSection[] {
  const by = new Map<BomSectionId, EvaluatedLine[]>();
  for (const line of result.lines) {
    const id = BOM_SECTION_OF[line.category] ?? 'loose';
    const list = by.get(id);
    if (list) list.push(line);
    else by.set(id, [line]);
  }
  const out: BomSection[] = [];
  for (const id of BOM_SECTIONS) {
    const lines = by.get(id);
    if (!lines) continue;
    let finishedKg = 0;
    let orderedKg = 0;
    for (const l of lines) {
      finishedKg += l.finishedKg;
      orderedKg += l.orderedKg ?? l.finishedKg;
    }
    out.push({ id, lines, finishedKg, orderedKg });
  }
  return out;
}

export interface BomSubtotal {
  id: BomSectionId;
  /** Σ finished mass of the section's lines that land in the bucket, kg (per unit). */
  kg: number;
  /** `kg` as a fraction of the bucket total (0 when the total is 0). */
  share: number;
}

export interface BomSubtotals {
  bucket: Bucket;
  /** Sections with a non-zero mass in the bucket, in `BOM_SECTIONS` order. */
  sections: BomSubtotal[];
  /** Σ line allowance of the bucket, kg (per unit): `weights[bucket].allowance`. */
  allowanceKg: number;
  allowanceShare: number;
  /** Modelled + allowance, kg (per unit): `weights[bucket].total`. */
  totalKg: number;
}

/**
 * One bucket's weight split by BOM section (live panel, UI-DESIGN §4): per section Σ finished mass of the lines
 * flagged for the bucket, the allowance on its own row, and shares of the bucket total. Uses the same sums as
 * `weightTriples` (KERNEL §9), so `Σ sections + allowance = total`. Pure; no new weight is computed.
 */
export function bomSubtotals(
  result: Pick<EquipmentResult, 'lines'>,
  bucket: Bucket = 'fabrication',
): BomSubtotals {
  const by = new Map<BomSectionId, number>();
  let allowanceKg = 0;
  let modelledKg = 0;
  for (const l of result.lines) {
    if (!l.buckets[bucket]) continue;
    const id = BOM_SECTION_OF[l.category] ?? 'loose';
    by.set(id, (by.get(id) ?? 0) + l.finishedKg);
    modelledKg += l.finishedKg;
    allowanceKg += l.finishedKg * l.allowancePct;
  }
  const totalKg = modelledKg + allowanceKg;
  const share = (kg: number): number => (totalKg > 0 ? kg / totalKg : 0);
  const sections: BomSubtotal[] = [];
  for (const id of BOM_SECTIONS) {
    const kg = by.get(id);
    if (kg === undefined || kg === 0) continue;
    sections.push({ id, kg, share: share(kg) });
  }
  return { bucket, sections, allowanceKg, allowanceShare: share(allowanceKg), totalKg };
}

/** Bucket flags as the compact code printed in BOM columns: `F E O SH SS`, `–` for none (KERNEL §19.1). */
export function bucketCode(flags: BucketFlags): string {
  const parts: string[] = [];
  if (flags.fabrication) parts.push('F');
  if (flags.empty) parts.push('E');
  if (flags.operating) parts.push('O');
  if (flags.shopHydro) parts.push('SH');
  if (flags.siteHydro) parts.push('SS');
  return parts.length ? parts.join(' ') : '–';
}

export interface NozzleScheduleRow {
  rowId: string;
  mark: string;
  /** What the nozzle is for, when given. */
  service?: string;
  qty: number;
  nps: number;
  cls: number;
  flangeType: Equipment['nozzles'][number]['flangeType'];
  facing?: Equipment['nozzles'][number]['facing'];
  schedule: string;
  /** Outside projection, mm: the row's, else the projection table's; absent when neither gives one. */
  projectionMm?: number;
  /** Pad as evaluated (`annulus` od × t, mm); absent when no pad was built. */
  pad?: { odMm: number; thicknessMm: number };
  blind: boolean;
  davit: boolean;
  /** Studs per nozzle and the stud note (`stud Ø20 × 110 mm`), when a bolting line was built. */
  bolting?: { studs: number; note?: string; kg: number };
  /** Nozzle line + bolting line finished mass, kg (all `qty`, per equipment unit). */
  kg: number;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/**
 * The nozzle schedule (PRD §19.4): one row per nozzle row, in row order, with the projection the builder
 * used (row value, else `projectionFor(settings.projectionTable, nps)`, mm), the evaluated pad (`:pad`
 * annulus od/t, mm), bolting (`:studs` count per nozzle, its note and the bolting line kg) and
 * weight = nozzle line + bolting line finished kg (KERNEL §19.1). `settings` are the resolved settings.
 */
export function nozzleSchedule(
  equipment: Pick<Equipment, 'nozzles'>,
  result: Pick<EquipmentResult, 'lines'>,
  settings: Pick<ProjectSettings, 'projectionTable'>,
): NozzleScheduleRow[] {
  const lines = new Map(result.lines.map((l) => [l.id, l]));
  return equipment.nozzles.map((row) => {
    const nozzle = lines.get(`${row.id}:nozzle`);
    const bolting = lines.get(`${row.id}:bolting`);
    const out: NozzleScheduleRow = {
      rowId: row.id,
      mark: row.mark,
      qty: row.qty,
      nps: row.nps,
      cls: row.cls,
      flangeType: row.flangeType,
      schedule: row.schedule,
      blind: row.blind,
      davit: row.davit,
      kg: (nozzle?.finishedKg ?? 0) + (bolting?.finishedKg ?? 0),
    };
    if (row.service !== undefined) out.service = row.service;
    if (row.facing !== undefined) out.facing = row.facing;
    const projection =
      row.flangeType === 'LWN'
        ? undefined
        : (row.projection ?? projectionFor(settings.projectionTable, row.nps));
    if (projection !== undefined) out.projectionMm = projection;
    const pad = nozzle?.primitives.find((p) => p.id === `${nozzle.id}:pad`);
    const od = num(pad?.params['od']);
    const t = num(pad?.params['t']);
    if (od !== undefined && t !== undefined) out.pad = { odMm: od, thicknessMm: t };
    if (bolting) {
      const studs = bolting.primitives.find((p) => p.id === `${bolting.id}:studs`);
      out.bolting = {
        studs: studs && row.qty > 0 ? studs.qty / row.qty : 0,
        kg: bolting.finishedKg,
      };
      if (studs?.note) out.bolting.note = studs.note;
    }
    return out;
  });
}

export interface InsulationRow {
  layerId: string;
  kind: 'hot' | 'cold';
  thicknessMm: number;
  densityKgM3: number;
  claddingKgPerM2: number;
  /** Fraction added to the area (0.1 = 10 %). */
  extraPct: number;
  /** Insulated area A, m², as the builder computed it (the `:insulation` area primitive). */
  areaM2: number;
  insulationKg: number;
  claddingKg: number;
  /** Line finished mass, kg. */
  kg: number;
}

/**
 * Insulation BOM rows (PRD §19.4: type, area m², thickness, density, cladding, kg), one per layer that has an
 * evaluated line, in layer order. Area and masses are read from the `:insulation` and `:cladding` primitives
 * (KERNEL §16.6); nothing is recomputed.
 */
export function insulationRows(
  equipment: Pick<Equipment, 'insulation'>,
  result: Pick<EquipmentResult, 'lines' | 'primitives'>,
): InsulationRow[] {
  const lines = new Map(result.lines.map((l) => [l.id, l]));
  const prims = new Map((result.primitives ?? []).map((p) => [p.id, p]));
  const out: InsulationRow[] = [];
  for (const layer of equipment.insulation) {
    const lineId = `${layer.id}:insulation`;
    const line = lines.get(lineId);
    if (!line) continue;
    const ins = line.primitives.find((p) => p.id === `${lineId}:insulation`);
    out.push({
      layerId: layer.id,
      kind: layer.kind,
      thicknessMm: layer.thickness,
      densityKgM3: layer.density,
      claddingKgPerM2: layer.claddingKgPerM2,
      extraPct: layer.extraPct,
      areaM2: num(ins?.params['areaM2']) ?? 0,
      insulationKg: prims.get(`${lineId}:insulation`)?.finishedKg ?? 0,
      claddingKg: prims.get(`${lineId}:cladding`)?.finishedKg ?? 0,
      kg: line.finishedKg,
    });
  }
  return out;
}
