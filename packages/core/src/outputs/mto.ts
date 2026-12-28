// Material take-off groupings (docs/KERNEL.md §19.2, PRD §14 and §19.5, ADR-0029): family × form for managers,
// spec × form × size for procurement. Sums of the kernel's per-primitive masses; nothing is re-weighed.
import { fmtDim } from '../geometry/format';
import type { Equipment } from '../model/equipment';
import type { EquipmentResult, EvaluatedLine, Primitive } from '../model/lines';
import { MATERIAL_FORMS, type Category, type MaterialForm } from '../model/scalars';

/** Line categories left out of the MTO: liquids and test water are not material; anchor bolts are civil supply. */
export const MTO_EXCLUDED_CATEGORIES: readonly Category[] = ['liquid', 'test-water', 'anchor-bolt'];

/** Stock size printed in the procurement view: plate thickness, pipe NPS × schedule, tube OD × wall, section. */
export interface StockSize {
  thicknessMm?: number;
  nps?: number;
  schedule?: string;
  odMm?: number;
  wallMm?: number;
  designation?: string;
}

interface Masses {
  /** Σ finished mass, kg. */
  finishedKg: number;
  /** Σ (ordered ?? finished) mass, kg. */
  orderedKg: number;
  /** Σ ordered × scrap fraction of the form, kg. */
  scrapKg: number;
  /** ordered + scrap, kg: what procurement buys. */
  procurementKg: number;
}

export interface MtoFamilyRow extends Masses {
  familyId: string;
  form: MaterialForm;
}

export interface MtoSpecRow extends Masses, StockSize {
  specId: string;
  specName: string;
  familyId: string;
  form: MaterialForm;
  /** Σ length of pipe, tube, section and coil primitives, m (absent for other kinds). */
  lengthM?: number;
}

export interface Mto {
  /** Manager view, sorted by family id then form (PRD §14 order of forms). */
  byFamily: MtoFamilyRow[];
  /** Procurement view, sorted by spec name, form, then size (thickness, NPS, schedule, OD, wall, designation). */
  bySpec: MtoSpecRow[];
  /** Finished mass of MTO-eligible primitives with no material (rate items such as insulation, loose weights), kg. */
  unassignedKg: number;
}

export interface MtoOptions {
  /** Scrap/offcut fraction per form (resolved settings `scrapPct`); missing forms count 0. */
  scrapPct?: Partial<Record<MaterialForm, number>>;
  /** Multiplier for every mass (the equipment `qty` in a project roll-up). Default 1. */
  multiplier?: number;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : typeof v === 'number' ? String(v) : undefined;

/** `Round 24`, `Flat 50 × 10`, `Box 100 × 60 × 5`: what a bar is bought as. */
function barSize(p: Primitive['params']): string | undefined {
  const shape = str(p['shape']);
  const dims = ['d', 'w', 'h', 't'].flatMap((k) => num(p[k]) ?? []);
  if (shape === undefined || dims.length === 0) return undefined;
  return `${shape[0]!.toUpperCase()}${shape.slice(1)} ${dims.map(fmtDim).join(' × ')}`;
}

/**
 * Stock size of one primitive for the procurement view (KERNEL §19.2), from its evaluated params (mm):
 * plate form → `t`, or for a solid `volume` (dished head) the nominal thickness of the source element; pipe
 * form → `nps` + `schedule` (pipe, coil); tube form → `od` + `wall`; a rolled section → `designation`; a bar → its
 * shape and sizes (`Round 24`, `Flat 50 × 10`). Other forms have no size. Non-numeric (unresolved) params are ignored.
 */
export function stockSize(
  primitive: Pick<Primitive, 'kind' | 'params'>,
  form: MaterialForm,
  line: Pick<EvaluatedLine, 'source' | 'sourceId'>,
  equipment?: Pick<Equipment, 'body'>,
): StockSize {
  const p = primitive.params;
  // A bar or a rolled section keeps its size whatever material it is made of.
  if (form === 'plate' || form === 'section') {
    const d =
      primitive.kind === 'bar'
        ? barSize(p)
        : primitive.kind === 'section' || form === 'section'
          ? str(p['designation'])
          : undefined;
    if (d !== undefined) return { designation: d };
  }
  switch (form) {
    case 'plate': {
      const t = num(p['t']);
      if (t !== undefined) return { thicknessMm: t };
      if (
        primitive.kind === 'volume' &&
        line.source === 'elements' &&
        equipment &&
        'elements' in equipment.body
      ) {
        const el = equipment.body.elements.find((e) => e.id === line.sourceId);
        if (el) return { thicknessMm: el.thickness };
      }
      return {};
    }
    case 'pipe': {
      const out: StockSize = {};
      const nps = num(p['nps']);
      const sch = str(p['schedule']);
      if (nps !== undefined) out.nps = nps;
      if (sch !== undefined) out.schedule = sch;
      return out;
    }
    case 'tube': {
      const out: StockSize = {};
      const od = num(p['od']);
      const wall = num(p['wall']);
      if (od !== undefined) out.odMm = od;
      if (wall !== undefined) out.wallMm = wall;
      return out;
    }
    default:
      return {};
  }
}

const SIZE_KEYS = ['thicknessMm', 'nps', 'schedule', 'odMm', 'wallMm', 'designation'] as const;
const sizeKey = (s: StockSize): string => SIZE_KEYS.map((k) => s[k] ?? '').join('|');
const formIndex = (f: MaterialForm): number => MATERIAL_FORMS.indexOf(f);

function cmpOpt(a: number | string | undefined, b: number | string | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : 1;
}

function addMasses(into: Masses, from: Masses): void {
  into.finishedKg += from.finishedKg;
  into.orderedKg += from.orderedKg;
  into.scrapKg += from.scrapKg;
  into.procurementKg += from.procurementKg;
}

function sortMto(byFamily: MtoFamilyRow[], bySpec: MtoSpecRow[]): void {
  byFamily.sort((a, b) => cmpOpt(a.familyId, b.familyId) || formIndex(a.form) - formIndex(b.form));
  bySpec.sort(
    (a, b) =>
      cmpOpt(a.specName, b.specName) ||
      cmpOpt(a.specId, b.specId) ||
      formIndex(a.form) - formIndex(b.form) ||
      SIZE_KEYS.reduce((c, k) => c || cmpOpt(a[k], b[k]), 0),
  );
}

/**
 * Material take-off of one evaluated equipment (KERNEL §19.2, PRD §19.5). Every primitive with a resolved
 * material on a line whose category is not in `MTO_EXCLUDED_CATEGORIES` contributes its signed finished mass
 * and ordered mass (`orderedKg ?? finishedKg`, as the line's ordered mass) to its family × form row and its
 * spec × form × size row; scrap = ordered × `scrapPct[form]`; procurement = ordered + scrap. Hole primitives
 * (negative qty) reduce their row, as they reduce the line. Primitives without a material add to
 * `unassignedKg`. All masses × `multiplier`. Pure.
 */
export function equipmentMto(
  equipment: Pick<Equipment, 'body'> | undefined,
  result: Pick<EquipmentResult, 'lines' | 'primitives'>,
  options: MtoOptions = {},
): Mto {
  const k = options.multiplier ?? 1;
  const lines = new Map(result.lines.map((l) => [l.id, l]));
  const fam = new Map<string, MtoFamilyRow>();
  const spec = new Map<string, MtoSpecRow>();
  let unassignedKg = 0;
  for (const pr of result.primitives ?? []) {
    const line = lines.get(pr.lineId);
    if (!line || MTO_EXCLUDED_CATEGORIES.includes(line.category)) continue;
    const m = pr.material;
    if (!m) {
      unassignedKg += pr.finishedKg * k;
      continue;
    }
    const ordered = pr.orderedKg ?? pr.finishedKg;
    const scrap = ordered * (options.scrapPct?.[m.form] ?? 0);
    const masses: Masses = {
      finishedKg: pr.finishedKg * k,
      orderedKg: ordered * k,
      scrapKg: scrap * k,
      procurementKg: (ordered + scrap) * k,
    };
    const fk = `${m.familyId}|${m.form}`;
    let f = fam.get(fk);
    if (!f) {
      f = { familyId: m.familyId, form: m.form, finishedKg: 0, orderedKg: 0, scrapKg: 0, procurementKg: 0 };
      fam.set(fk, f);
    }
    addMasses(f, masses);
    const input = line.primitives.find((p) => p.id === pr.id);
    const size = input ? stockSize(input, m.form, line, equipment) : {};
    const sk = `${m.specId}|${m.form}|${sizeKey(size)}`;
    let s = spec.get(sk);
    if (!s) {
      s = {
        specId: m.specId,
        specName: m.specName,
        familyId: m.familyId,
        form: m.form,
        ...size,
        finishedKg: 0,
        orderedKg: 0,
        scrapKg: 0,
        procurementKg: 0,
      };
      spec.set(sk, s);
    }
    addMasses(s, masses);
    if (pr.lengthM !== undefined) s.lengthM = (s.lengthM ?? 0) + pr.lengthM * k;
  }
  const byFamily = [...fam.values()];
  const bySpec = [...spec.values()];
  sortMto(byFamily, bySpec);
  return { byFamily, bySpec, unassignedKg };
}

/** Sum several take-offs (a project MTO from equipment MTOs already × qty), rows merged by the same keys. Pure. */
export function mergeMto(list: readonly Mto[]): Mto {
  const fam = new Map<string, MtoFamilyRow>();
  const spec = new Map<string, MtoSpecRow>();
  let unassignedKg = 0;
  for (const mto of list) {
    unassignedKg += mto.unassignedKg;
    for (const r of mto.byFamily) {
      const key = `${r.familyId}|${r.form}`;
      const f = fam.get(key);
      if (f) addMasses(f, r);
      else fam.set(key, { ...r });
    }
    for (const r of mto.bySpec) {
      const key = `${r.specId}|${r.form}|${sizeKey(r)}`;
      const s = spec.get(key);
      if (!s) {
        spec.set(key, { ...r });
        continue;
      }
      addMasses(s, r);
      if (r.lengthM !== undefined) s.lengthM = (s.lengthM ?? 0) + r.lengthM;
    }
  }
  const byFamily = [...fam.values()];
  const bySpec = [...spec.values()];
  sortMto(byFamily, bySpec);
  return { byFamily, bySpec, unassignedKg };
}
