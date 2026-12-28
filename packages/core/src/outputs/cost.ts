// Cost estimate from a rate card (docs/KERNEL.md §19.6, PRD §16, ADR-0090). The card is applied to the weights the
// evaluation already produced: material rates on ordered weight (+ scrap) by family × form with a spec-level
// override, fabrication rates on fabrication weight by equipment class × family, then lump sums and percentages per
// equipment or per project. Cost uncertainty is the cost of the allowance weight (allowance matrix, PRD §7). No rate
// card → no cost (`undefined`); the product ships no prices. Pure; nothing throws.
import { fmtSig } from '../geometry/format';
import type { Equipment, EquipmentType } from '../model/equipment';
import type { Diagnostic, EquipmentResult } from '../model/lines';
import { MATERIAL_FORMS, type MaterialForm } from '../model/scalars';
import type { RateCard } from '../model/settings';
import { MTO_EXCLUDED_CATEGORIES } from './mto';

/** Cost in the card's currency: on the modelled weight, on the allowance weight (the uncertainty), and their sum. */
export interface CostTriple {
  modelled: number;
  allowance: number;
  total: number;
}

/**
 * Fabrication classes a rate card can key on: every equipment type, plus `exchanger-bundle` for the bundle lines of
 * an exchanger (PRD §16 "exchanger bundle"). The rate card editor offers these.
 */
export const COST_BUNDLE_CLASS = 'exchanger-bundle';

/** One material rate row as applied: family × form (× spec when the card has a spec row). Masses kg. */
export interface CostMaterialRow {
  familyId: string;
  form: MaterialForm;
  /** Set when a spec-level row of the card priced this mass. */
  specId?: string;
  /** Σ ordered mass (ordered ?? finished), kg. */
  orderedKg: number;
  /** Σ ordered × scrap fraction of the form, kg. */
  scrapKg: number;
  /** Priced mass = ordered + scrap, kg (the MTO procurement kg). */
  kg: number;
  ratePerKg: number;
  cost: CostTriple;
  basis: string;
}

/** One fabrication rate row as applied: equipment class × family on fabrication weight. Masses kg. */
export interface CostFabricationRow {
  equipmentClass: string;
  familyId: string;
  /** Σ finished mass of the fabrication lines priced here, kg. */
  kg: number;
  /** Σ finished × allowance fraction of those lines, kg. */
  allowanceKg: number;
  ratePerKg: number;
  cost: CostTriple;
  basis: string;
}

/** A lump sum or percentage of the card as applied. */
export interface CostExtraRow {
  id: string;
  label: string;
  kind: 'lump' | 'percent';
  /** Lump: currency; percent: fraction. */
  value: number;
  /** Percent only: the subtotal it is taken on. */
  base?: CostTriple;
  cost: CostTriple;
}

export interface CostBlock<Row> {
  rows: Row[];
  cost: CostTriple;
}

/** Mass the card could not price, kg. */
export interface CostUnpriced {
  /** Material mass (ordered + scrap) with no rate for its family × form (or spec). */
  material: { familyId: string; form: MaterialForm; specId?: string; kg: number }[];
  /** Fabrication mass with no rate for its class × family, or with no family at all. */
  fabrication: { equipmentClass: string; familyId?: string; kg: number }[];
  /** Finished mass of MTO-eligible primitives without a material (insulation, loose weights), kg. */
  unassignedKg: number;
}

/** Cost of one unit of an equipment (KERNEL §19.6). */
export interface EquipmentCost {
  equipmentId: string;
  currency: string;
  /** The equipment class the fabrication rate is looked up with (the equipment type). */
  equipmentClass: string;
  material: CostBlock<CostMaterialRow>;
  fabrication: CostBlock<CostFabricationRow>;
  /** Equipment-scope extras: lumps, then percentages of material + fabrication + lumps. */
  extras: CostBlock<CostExtraRow>;
  /** material + fabrication + extras. */
  total: CostTriple;
  /** total.allowance ÷ total.modelled (0 when nothing is priced). */
  uncertaintyPct: number;
  unpriced: CostUnpriced;
  diagnostics: Diagnostic[];
}

export interface EquipmentCostOptions {
  /** Scrap/offcut fraction per form (the equipment's resolved `scrapPct`); missing forms count 0. */
  scrapPct?: Partial<Record<MaterialForm, number>>;
}

const zero = (): CostTriple => ({ modelled: 0, allowance: 0, total: 0 });
const triple = (modelled: number, allowance: number): CostTriple => ({
  modelled,
  allowance,
  total: modelled + allowance,
});
function addTo(into: CostTriple, t: CostTriple, k = 1): void {
  into.modelled += t.modelled * k;
  into.allowance += t.allowance * k;
  into.total += t.total * k;
}
const scaled = (t: CostTriple, k: number): CostTriple => triple(t.modelled * k, t.allowance * k);
const sum = (rows: readonly { cost: CostTriple }[], extra?: CostTriple): CostTriple => {
  const out = zero();
  for (const r of rows) addTo(out, r.cost);
  if (extra) addTo(out, extra);
  return out;
};
const formIndex = (f: MaterialForm): number => MATERIAL_FORMS.indexOf(f);
const cmp = (a: string | undefined, b: string | undefined): number =>
  a === b ? 0 : a === undefined ? -1 : b === undefined ? 1 : a < b ? -1 : 1;
const money = (n: number): string => fmtSig(n, 6);

function sortMaterial<T extends { familyId: string; form: MaterialForm; specId?: string }>(rows: T[]): T[] {
  return rows.sort(
    (a, b) => cmp(a.familyId, b.familyId) || formIndex(a.form) - formIndex(b.form) || cmp(a.specId, b.specId),
  );
}
function sortFabrication<T extends { equipmentClass: string; familyId?: string }>(rows: T[]): T[] {
  return rows.sort((a, b) => cmp(a.equipmentClass, b.equipmentClass) || cmp(a.familyId, b.familyId));
}

function materialBasis(r: Omit<CostMaterialRow, 'basis'>, currency: string): string {
  const name = `${r.familyId} ${r.form}${r.specId ? ` (${r.specId})` : ''}`;
  return `${name}: ${money(r.kg)} kg (ordered ${money(r.orderedKg)} + scrap ${money(r.scrapKg)}) × ${money(
    r.ratePerKg,
  )} ${currency}/kg = ${money(r.cost.modelled)} ${currency}`;
}
function fabricationBasis(r: Omit<CostFabricationRow, 'basis'>, currency: string): string {
  return `${r.equipmentClass}, ${r.familyId}: ${money(r.kg)} kg × ${money(r.ratePerKg)} ${currency}/kg = ${money(
    r.cost.modelled,
  )} ${currency}`;
}

/**
 * Lumps, then percentages of `subtotal + Σ lumps` (percentages do not compound). A lump carries no allowance; a
 * percentage takes the same fraction of the base's allowance.
 */
function applyExtras(extras: RateCard['extras'], subtotal: CostTriple): CostBlock<CostExtraRow> {
  const rows: CostExtraRow[] = [];
  const base = triple(subtotal.modelled, subtotal.allowance);
  for (const x of extras) {
    if (x.kind !== 'lump') continue;
    const cost = triple(x.value, 0);
    rows.push({ id: x.id, label: x.label, kind: x.kind, value: x.value, cost });
    addTo(base, cost);
  }
  for (const x of extras) {
    if (x.kind !== 'percent') continue;
    rows.push({
      id: x.id,
      label: x.label,
      kind: x.kind,
      value: x.value,
      base: { ...base },
      cost: scaled(base, x.value),
    });
  }
  return { rows, cost: sum(rows) };
}

/**
 * Cost of one unit of an equipment from a rate card (KERNEL §19.6, PRD §16, ADR-0090), in the card's currency:
 *
 * - **Material.** Every primitive with a material on a line the MTO takes (not liquid, test water or anchor bolts)
 *   is priced on `ordered × (1 + scrapPct[form])` kg (`ordered = orderedKg ?? finishedKg`, signed: holes subtract,
 *   as in the MTO) at the card's row for its family × form × spec, else family × form without a spec. Allowance =
 *   that cost × the line's `allowancePct`. No row → unpriced with `cost.material-rate-missing` (warning).
 *   Primitives without a material are `unpriced.unassignedKg` (`cost.unassigned-mass`, info).
 * - **Fabrication.** Lines in the fabrication bucket, at their finished kg (allowance = finished × allowancePct),
 *   priced at the card's row for equipment class (= `equipment.type`) × main family (the family with the largest
 *   Σ finished kg of materialed primitives on those lines; a tie goes to the first family id). With a `bundle` in
 *   the result and an `exchanger-bundle` row for the bundle's main family, the bundle lines are priced apart at
 *   that class. No row → `cost.fabrication-rate-missing`; no family → `cost.fabrication-family-missing` (warnings).
 * - **Extras** with scope `equipment`: lumps per unit, then percentages of material + fabrication + lumps.
 *
 * Returns `undefined` without a rate card. Masses kg; first matching card row wins (`rateCardIssues` flags repeats).
 */
export function equipmentCost(
  equipment: Pick<Equipment, 'type'>,
  result: Pick<EquipmentResult, 'equipmentId' | 'lines' | 'primitives' | 'bundle'>,
  rateCard: RateCard | undefined,
  options: EquipmentCostOptions = {},
): EquipmentCost | undefined {
  if (!rateCard) return undefined;
  const currency = rateCard.currency;
  const diagnostics: Diagnostic[] = [];
  const lines = new Map(result.lines.map((l) => [l.id, l]));
  const sourceId = result.equipmentId;

  // Material.
  type MatAcc = {
    familyId: string;
    form: MaterialForm;
    specId?: string;
    orderedKg: number;
    scrapKg: number;
    m: number;
    a: number;
    rate?: number;
  };
  const mat = new Map<string, MatAcc>();
  let unassignedKg = 0;
  for (const pr of result.primitives ?? []) {
    const line = lines.get(pr.lineId);
    if (!line || MTO_EXCLUDED_CATEGORIES.includes(line.category)) continue;
    const m = pr.material;
    if (!m) {
      unassignedKg += pr.finishedKg;
      continue;
    }
    const specRow = rateCard.material.find(
      (r) => r.familyId === m.familyId && r.form === m.form && r.specId === m.specId,
    );
    const famRow =
      specRow ??
      rateCard.material.find((r) => r.familyId === m.familyId && r.form === m.form && r.specId === undefined);
    // An unpriced mass is reported per spec only when the family × form has rows for other specs.
    const specId = specRow
      ? m.specId
      : famRow === undefined && rateCard.material.some((r) => r.familyId === m.familyId && r.form === m.form)
        ? m.specId
        : undefined;
    const key = `${famRow ? 'p' : 'u'}|${m.familyId}|${m.form}|${specId ?? ''}`;
    let acc = mat.get(key);
    if (!acc) {
      acc = { familyId: m.familyId, form: m.form, orderedKg: 0, scrapKg: 0, m: 0, a: 0 };
      if (specId !== undefined) acc.specId = specId;
      if (famRow) acc.rate = famRow.ratePerKg;
      mat.set(key, acc);
    }
    const ordered = pr.orderedKg ?? pr.finishedKg;
    const scrap = ordered * (options.scrapPct?.[m.form] ?? 0);
    acc.orderedKg += ordered;
    acc.scrapKg += scrap;
    if (famRow) {
      const c = (ordered + scrap) * famRow.ratePerKg;
      acc.m += c;
      acc.a += c * line.allowancePct;
    }
  }
  const materialRows: CostMaterialRow[] = [];
  const unpricedMaterial: CostUnpriced['material'] = [];
  for (const acc of mat.values()) {
    const kg = acc.orderedKg + acc.scrapKg;
    const id = {
      familyId: acc.familyId,
      form: acc.form,
      ...(acc.specId !== undefined ? { specId: acc.specId } : {}),
    };
    if (acc.rate === undefined) {
      unpricedMaterial.push({ ...id, kg });
      continue;
    }
    const row = {
      ...id,
      orderedKg: acc.orderedKg,
      scrapKg: acc.scrapKg,
      kg,
      ratePerKg: acc.rate,
      cost: triple(acc.m, acc.a),
    };
    materialRows.push({ ...row, basis: materialBasis(row, currency) });
  }
  sortMaterial(materialRows);
  sortMaterial(unpricedMaterial);
  for (const u of unpricedMaterial) {
    diagnostics.push({
      severity: 'warning',
      code: 'cost.material-rate-missing',
      message: `No material rate for ${u.familyId} ${u.form}${u.specId ? ` (${u.specId})` : ''}: ${money(u.kg)} kg is not priced.`,
      sourceId,
      path: 'rateCard.material',
    });
  }
  if (unassignedKg !== 0) {
    diagnostics.push({
      severity: 'info',
      code: 'cost.unassigned-mass',
      message: `${money(unassignedKg)} kg has no material (insulation, loose weights) and no material rate; price it with an extra.`,
      sourceId,
    });
  }

  // Fabrication.
  const fabLines = result.lines.filter((l) => l.buckets.fabrication);
  const bundleIds = new Set(result.bundle?.lineIds ?? []);
  const mainFamily = (ids: ReadonlySet<string>): string | undefined => {
    const byFamily = new Map<string, number>();
    for (const pr of result.primitives ?? []) {
      if (!pr.material || !ids.has(pr.lineId)) continue;
      byFamily.set(pr.material.familyId, (byFamily.get(pr.material.familyId) ?? 0) + pr.finishedKg);
    }
    let best: [string, number] | undefined;
    for (const [f, kg] of [...byFamily].sort((a, b) => cmp(a[0], b[0])))
      if (kg > 0 && (!best || kg > best[1])) best = [f, kg];
    return best?.[0];
  };
  const fabRate = (cls: string, familyId: string | undefined) =>
    familyId === undefined
      ? undefined
      : rateCard.fabrication.find((r) => r.equipmentClass === cls && r.familyId === familyId);
  const groups: { cls: string; ids: Set<string> }[] = [];
  const bundleLines = fabLines.filter((l) => bundleIds.has(l.id));
  const bundleFamily = bundleLines.length ? mainFamily(new Set(bundleLines.map((l) => l.id))) : undefined;
  if (bundleLines.length && fabRate(COST_BUNDLE_CLASS, bundleFamily)) {
    groups.push({
      cls: equipment.type,
      ids: new Set(fabLines.filter((l) => !bundleIds.has(l.id)).map((l) => l.id)),
    });
    groups.push({ cls: COST_BUNDLE_CLASS, ids: new Set(bundleLines.map((l) => l.id)) });
  } else {
    groups.push({ cls: equipment.type, ids: new Set(fabLines.map((l) => l.id)) });
  }
  const fabricationRows: CostFabricationRow[] = [];
  const unpricedFabrication: CostUnpriced['fabrication'] = [];
  for (const g of groups) {
    let kg = 0;
    let allowanceKg = 0;
    for (const l of fabLines) {
      if (!g.ids.has(l.id)) continue;
      kg += l.finishedKg;
      allowanceKg += l.finishedKg * l.allowancePct;
    }
    if (kg === 0) continue;
    const familyId = mainFamily(g.ids);
    const row = fabRate(g.cls, familyId);
    if (familyId === undefined) {
      unpricedFabrication.push({ equipmentClass: g.cls, kg });
      diagnostics.push({
        severity: 'warning',
        code: 'cost.fabrication-family-missing',
        message: `${money(kg)} kg of fabrication weight (${g.cls}) has no material, so no fabrication rate could be looked up.`,
        sourceId,
      });
      continue;
    }
    if (!row) {
      unpricedFabrication.push({ equipmentClass: g.cls, familyId, kg });
      diagnostics.push({
        severity: 'warning',
        code: 'cost.fabrication-rate-missing',
        message: `No fabrication rate for ${g.cls} × ${familyId}: ${money(kg)} kg is not priced.`,
        sourceId,
        path: 'rateCard.fabrication',
      });
      continue;
    }
    const r = {
      equipmentClass: g.cls,
      familyId,
      kg,
      allowanceKg,
      ratePerKg: row.ratePerKg,
      cost: triple(kg * row.ratePerKg, allowanceKg * row.ratePerKg),
    };
    fabricationRows.push({ ...r, basis: fabricationBasis(r, currency) });
  }
  sortFabrication(fabricationRows);

  const material = { rows: materialRows, cost: sum(materialRows) };
  const fabrication = { rows: fabricationRows, cost: sum(fabricationRows) };
  const subtotal = sum([material, fabrication]);
  const extras = applyExtras(
    rateCard.extras.filter((x) => x.scope === 'equipment'),
    subtotal,
  );
  const total = sum([material, fabrication, extras]);
  return {
    equipmentId: result.equipmentId,
    currency,
    equipmentClass: equipment.type,
    material,
    fabrication,
    extras,
    total,
    uncertaintyPct: total.modelled > 0 ? total.allowance / total.modelled : 0,
    unpriced: { material: unpricedMaterial, fabrication: unpricedFabrication, unassignedKg },
    diagnostics,
  };
}

/** One equipment in the project cost: its cost per unit and × qty. */
export interface ProjectCostEquipment {
  equipmentId: string;
  tag: string;
  type: EquipmentType;
  qty: number;
  cost: EquipmentCost;
  /** cost.total × qty. */
  total: CostTriple;
}

/** Project roll-up of the cost (KERNEL §19.6). Rows merged over equipment × qty. */
export interface ProjectCost {
  currency: string;
  equipment: ProjectCostEquipment[];
  material: Omit<CostMaterialRow, 'basis'>[];
  fabrication: Omit<CostFabricationRow, 'basis'>[];
  /** Σ equipment total × qty. */
  equipmentTotal: CostTriple;
  /** Project-scope extras: lumps once, then percentages of equipment total + lumps. */
  extras: CostBlock<CostExtraRow>;
  total: CostTriple;
  uncertaintyPct: number;
  /** Rate card issues, then each equipment's cost diagnostics (sourceId = equipment id). */
  diagnostics: Diagnostic[];
}

type CostEquipment = Pick<Equipment, 'id' | 'tag' | 'qty' | 'type'> & {
  settingsOverride?: { scrapPct?: Partial<Record<MaterialForm, number>> | undefined } | undefined;
};

/**
 * Project cost (KERNEL §19.6, PRD §16): `equipmentCost` per equipment with the project's rate card and the
 * equipment's resolved scrap % (`settingsOverride.scrapPct` ?? project), × qty; material and fabrication rows merged
 * by key; project-scope lumps once, then project percentages of Σ equipment totals + lumps. `result.equipment` is
 * in project order (`evaluateProject`). Returns `undefined` without a rate card.
 */
export function projectCost(
  project: {
    settings: { scrapPct: Partial<Record<MaterialForm, number>>; rateCard?: RateCard | undefined };
    equipment: readonly CostEquipment[];
  },
  result: {
    equipment: readonly {
      result: Pick<EquipmentResult, 'equipmentId' | 'lines' | 'primitives' | 'bundle'>;
    }[];
  },
): ProjectCost | undefined {
  const card = project.settings.rateCard;
  if (!card) return undefined;
  const diagnostics = rateCardIssues(card);
  const equipment: ProjectCostEquipment[] = [];
  const mat = new Map<string, Omit<CostMaterialRow, 'basis'>>();
  const fab = new Map<string, Omit<CostFabricationRow, 'basis'>>();
  const equipmentTotal = zero();
  project.equipment.forEach((e, i) => {
    const ev = result.equipment[i];
    if (!ev) return;
    const scrapPct = e.settingsOverride?.scrapPct ?? project.settings.scrapPct;
    const cost = equipmentCost(e, ev.result, card, { scrapPct })!;
    const total = scaled(cost.total, e.qty);
    equipment.push({ equipmentId: e.id, tag: e.tag, type: e.type, qty: e.qty, cost, total });
    addTo(equipmentTotal, total);
    diagnostics.push(...cost.diagnostics.map((d) => ({ ...d, sourceId: e.id })));
    for (const { basis: _b, ...r } of cost.material.rows) {
      const k = `${r.familyId}|${r.form}|${r.specId ?? ''}`;
      const m = mat.get(k);
      if (!m)
        mat.set(k, {
          ...r,
          orderedKg: r.orderedKg * e.qty,
          scrapKg: r.scrapKg * e.qty,
          kg: r.kg * e.qty,
          cost: scaled(r.cost, e.qty),
        });
      else {
        m.orderedKg += r.orderedKg * e.qty;
        m.scrapKg += r.scrapKg * e.qty;
        m.kg += r.kg * e.qty;
        addTo(m.cost, r.cost, e.qty);
      }
    }
    for (const { basis: _b, ...r } of cost.fabrication.rows) {
      const k = `${r.equipmentClass}|${r.familyId}`;
      const f = fab.get(k);
      if (!f)
        fab.set(k, {
          ...r,
          kg: r.kg * e.qty,
          allowanceKg: r.allowanceKg * e.qty,
          cost: scaled(r.cost, e.qty),
        });
      else {
        f.kg += r.kg * e.qty;
        f.allowanceKg += r.allowanceKg * e.qty;
        addTo(f.cost, r.cost, e.qty);
      }
    }
  });
  const extras = applyExtras(
    card.extras.filter((x) => x.scope === 'project'),
    equipmentTotal,
  );
  const total = sum([extras], equipmentTotal);
  return {
    currency: card.currency,
    equipment,
    material: sortMaterial([...mat.values()]),
    fabrication: sortFabrication([...fab.values()]),
    equipmentTotal,
    extras,
    total,
    uncertaintyPct: total.modelled > 0 ? total.allowance / total.modelled : 0,
    diagnostics,
  };
}

/**
 * Rate card rows that repeat a key (KERNEL §19.6): a material row with the same family × form × spec as an earlier
 * one, a fabrication row with the same class × family, an extra with the same id. The first row is the one used, so
 * each repeat is a warning (`cost.rate-duplicate`, `cost.extra-duplicate`) at `rateCard.<block>[i]`.
 */
export function rateCardIssues(card: RateCard): Diagnostic[] {
  const out: Diagnostic[] = [];
  const check = (block: 'material' | 'fabrication' | 'extras', keys: string[]): void => {
    const seen = new Set<string>();
    keys.forEach((k, i) => {
      if (!seen.has(k)) {
        seen.add(k);
        return;
      }
      out.push({
        severity: 'warning',
        code: block === 'extras' ? 'cost.extra-duplicate' : 'cost.rate-duplicate',
        message:
          block === 'extras'
            ? `Extra ${i + 1} is the same as an earlier extra.`
            : `Row ${i + 1} of the ${block} rates is for the same material or work as an earlier row (${k.replaceAll('|', ' × ')}); the earlier row is used.`,
        path: `rateCard.${block}[${i}]`,
      });
    });
  };
  check(
    'material',
    card.material.map((r) => `${r.familyId}|${r.form}${r.specId !== undefined ? `|${r.specId}` : ''}`),
  );
  check(
    'fabrication',
    card.fabrication.map((r) => `${r.equipmentClass}|${r.familyId}`),
  );
  check(
    'extras',
    card.extras.map((r) => r.id),
  );
  return out;
}
