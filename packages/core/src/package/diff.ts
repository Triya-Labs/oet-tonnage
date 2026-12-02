// Diff of two evaluations of the same equipment, two snapshots, two project results, two projects or two packages
// (docs/KERNEL.md §18.5, PRD §18 "Diff view", ADR-0093). Weights in kg, costs in the rate card's currency; deltas
// are b − a. Cost deltas only when both sides carry a rate card in the same currency. Pure; never throws.
import type { EvaluationEnvironment } from '../evaluate/equipment';
import { evaluateProject, type ProjectResult } from '../evaluate/project';
import type { Diagnostic, EquipmentResult, EvaluatedLine, WeightTriple } from '../model/lines';
import type { ProjectDoc, Snapshot } from '../model/project';
import { BUCKETS, type Bucket } from '../model/scalars';
import type { Pack } from '../model/parts';
import { equipmentCost, projectCost, type CostTriple, type EquipmentCost } from '../outputs/cost';
import { canonicalJson } from '../snapshots/hash';
import { landPackage, type LandPackageOptions } from './import';
import type { PackageKind, PackageManifest } from './manifest';
import type { TonnagePackage } from './read';

export interface WeightDelta {
  a: WeightTriple;
  b: WeightTriple;
  /** b − a, per field, kg. */
  delta: WeightTriple;
}

/** Fields of an evaluated line compared by `diffEquipmentResults`, in report order. */
export const LINE_DIFF_FIELDS = [
  'label',
  'category',
  'finishedKg',
  'orderedKg',
  'areaM2',
  'volumeM3',
  'buckets',
  'allowancePct',
  'basis',
  'primitives',
] as const;
export type LineDiffField = (typeof LINE_DIFF_FIELDS)[number];

export type LineChange =
  | { kind: 'added'; lineId: string; b: EvaluatedLine; deltaKg: number }
  | { kind: 'removed'; lineId: string; a: EvaluatedLine; deltaKg: number }
  | {
      kind: 'changed';
      lineId: string;
      a: EvaluatedLine;
      b: EvaluatedLine;
      deltaKg: number;
      fields: LineDiffField[];
    };

export interface EquipmentDiff {
  equipmentId: string;
  /** Per-bucket modelled / allowance / total of each side and the delta (per unit). */
  weights: Record<Bucket, WeightDelta>;
  /** Changed and added lines in b's order, then removed lines in a's order. Unchanged lines are counted only. */
  lines: LineChange[];
  counts: { added: number; removed: number; changed: number; unchanged: number };
}

const ZERO: WeightTriple = { modelled: 0, allowance: 0, total: 0 };

function tripleDelta(a: WeightTriple | undefined, b: WeightTriple | undefined): WeightDelta {
  const x = a ?? ZERO;
  const y = b ?? ZERO;
  return {
    a: { ...x },
    b: { ...y },
    delta: {
      modelled: y.modelled - x.modelled,
      allowance: y.allowance - x.allowance,
      total: y.total - x.total,
    },
  };
}

function weightDeltas(
  a: Partial<Record<Bucket, WeightTriple>>,
  b: Partial<Record<Bucket, WeightTriple>>,
  qa = 1,
  qb = 1,
): Record<Bucket, WeightDelta> {
  const scale = (t: WeightTriple | undefined, q: number): WeightTriple | undefined =>
    t && { modelled: t.modelled * q, allowance: t.allowance * q, total: t.total * q };
  const out = {} as Record<Bucket, WeightDelta>;
  for (const k of BUCKETS) out[k] = tripleDelta(scale(a[k], qa), scale(b[k], qb));
  return out;
}

/** The primitives of a line compared as a set of measured values: id, kind, qty and the material. */
function lineFieldValue(line: EvaluatedLine, f: LineDiffField): unknown {
  if (f === 'primitives') return line.primitives;
  return line[f];
}

/**
 * Compare two results of the same equipment line by line (KERNEL §18.5). Lines match by `id` (builders derive
 * line ids from stable row ids, so a row edited between revisions is `changed`, a new row `added`). A line is
 * changed when any of `LINE_DIFF_FIELDS` differs exactly (canonical JSON; no tolerance, the kernel is
 * deterministic). `deltaKg` is b − a of `finishedKg` (an added line: +b, a removed line: −a). Per-unit weights.
 */
export function diffEquipmentResults(a: EquipmentResult, b: EquipmentResult): EquipmentDiff {
  const aById = new Map(a.lines.map((l) => [l.id, l]));
  const bIds = new Set(b.lines.map((l) => l.id));
  const lines: LineChange[] = [];
  const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  for (const lb of b.lines) {
    const la = aById.get(lb.id);
    if (!la) {
      lines.push({ kind: 'added', lineId: lb.id, b: lb, deltaKg: lb.finishedKg });
      counts.added++;
      continue;
    }
    const fields = LINE_DIFF_FIELDS.filter(
      (f) => canonicalJson(lineFieldValue(la, f)) !== canonicalJson(lineFieldValue(lb, f)),
    );
    if (fields.length === 0) {
      counts.unchanged++;
      continue;
    }
    lines.push({
      kind: 'changed',
      lineId: lb.id,
      a: la,
      b: lb,
      deltaKg: lb.finishedKg - la.finishedKg,
      fields,
    });
    counts.changed++;
  }
  for (const la of a.lines) {
    if (bIds.has(la.id)) continue;
    lines.push({ kind: 'removed', lineId: la.id, a: la, deltaKg: -la.finishedKg });
    counts.removed++;
  }
  return { equipmentId: b.equipmentId, weights: weightDeltas(a.weights, b.weights), lines, counts };
}

// ---------------------------------------------------------------------------------------------------------------
// Cost deltas (ADR-0093)

/** Cost of side a, side b and b − a, in the rate card's currency. */
export interface CostDelta {
  a: CostTriple;
  b: CostTriple;
  delta: CostTriple;
}

/** Cost delta of one equipment (× each side's qty in a project diff), by block of the cost estimate. */
export interface CostDiff {
  currency: string;
  material: CostDelta;
  fabrication: CostDelta;
  extras: CostDelta;
  /** material + fabrication + extras. */
  total: CostDelta;
}

/** Cost delta of two projects: Σ equipment × qty, project-scope extras, and the project total. */
export interface ProjectCostDiff {
  currency: string;
  equipmentTotal: CostDelta;
  extras: CostDelta;
  total: CostDelta;
}

/** The parts of an `EquipmentCost` (or a project roll-up) a cost diff reads. */
export type CostSide = Pick<EquipmentCost, 'currency' | 'material' | 'fabrication' | 'extras' | 'total'>;

const ZERO_COST: CostTriple = { modelled: 0, allowance: 0, total: 0 };

function costDelta(a: CostTriple | undefined, b: CostTriple | undefined, qa = 1, qb = 1): CostDelta {
  const x = a ?? ZERO_COST;
  const y = b ?? ZERO_COST;
  const sa = { modelled: x.modelled * qa, allowance: x.allowance * qa, total: x.total * qa };
  const sb = { modelled: y.modelled * qb, allowance: y.allowance * qb, total: y.total * qb };
  return {
    a: sa,
    b: sb,
    delta: {
      modelled: sb.modelled - sa.modelled,
      allowance: sb.allowance - sa.allowance,
      total: sb.total - sa.total,
    },
  };
}

/** Per-block delta; an absent side (equipment only on the other side) counts as zero. */
function costDiffOf(
  currency: string,
  a: CostSide | undefined,
  b: CostSide | undefined,
  qa = 1,
  qb = 1,
): CostDiff {
  return {
    currency,
    material: costDelta(a?.material.cost, b?.material.cost, qa, qb),
    fabrication: costDelta(a?.fabrication.cost, b?.fabrication.cost, qa, qb),
    extras: costDelta(a?.extras.cost, b?.extras.cost, qa, qb),
    total: costDelta(a?.total, b?.total, qa, qb),
  };
}

/**
 * Whether two sides' costs can be compared (ADR-0093): both priced (a rate card on each side) and in the same
 * currency label. Neither priced → no cost and no diagnostic; one side → `diff.cost-one-side` (info); two
 * currencies → `diff.cost-currency-mismatch` (warning; the app converts nothing).
 */
function costComparable(
  a: { currency: string } | undefined,
  b: { currency: string } | undefined,
  diagnostics: Diagnostic[],
): string | undefined {
  if (!a && !b) return undefined;
  if (!a || !b) {
    diagnostics.push({
      severity: 'info',
      code: 'diff.cost-one-side',
      message: `Only ${a ? 'the first' : 'the second'} side carries a rate card, so there is no cost delta.`,
    });
    return undefined;
  }
  if (a.currency !== b.currency) {
    diagnostics.push({
      severity: 'warning',
      code: 'diff.cost-currency-mismatch',
      message: `The rate cards are in different currencies (${a.currency}, ${b.currency}), so there is no cost delta.`,
    });
    return undefined;
  }
  return a.currency;
}

export interface DiffCostsOptions {
  /** Multiplier of side a (the equipment qty in a project); default 1. */
  qtyA?: number;
  /** Multiplier of side b; default 1. */
  qtyB?: number;
}

/**
 * Cost delta of two priced equipment (KERNEL §18.5, PRD §18 "cost delta when both carry rate cards"): per block
 * (material, fabrication, extras, total) the modelled / allowance / total of each side × its qty and b − a, in
 * the cards' currency. `cost` is absent when either side is unpriced or the currencies differ (see the
 * diagnostics). Costs are as `equipmentCost` gives them (ADR-0090).
 */
export function diffCosts(
  a: CostSide | undefined,
  b: CostSide | undefined,
  options: DiffCostsOptions = {},
): { cost?: CostDiff; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const currency = costComparable(a, b, diagnostics);
  if (currency === undefined) return { diagnostics };
  return { cost: costDiffOf(currency, a, b, options.qtyA ?? 1, options.qtyB ?? 1), diagnostics };
}

/**
 * Cost of one unit of a snapshot's equipment (KERNEL §19.6) with what the snapshot froze: its inputs' type, its
 * result, `resolved.settings.rateCard` and the scrap % in force (`inputs.settingsOverride.scrapPct` ??
 * `resolved.settings.scrapPct`). `undefined` when the snapshot carries no rate card (e.g. a strip-cost package).
 */
export function snapshotCost(snapshot: Snapshot): EquipmentCost | undefined {
  const settings = snapshot.resolved.settings;
  return equipmentCost(snapshot.inputs, snapshot.result, settings.rateCard, {
    scrapPct: snapshot.inputs.settingsOverride?.scrapPct ?? settings.scrapPct,
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Snapshots

export interface SnapshotDiff extends EquipmentDiff {
  revA: string;
  revB: string;
  /** False when the two snapshots belong to different equipment ids (the diff is still computed). */
  sameEquipment: boolean;
  /** True when the frozen inputs are identical (canonical JSON), e.g. a re-issue with new datasets only. */
  sameInputs: boolean;
  /** Cost delta per unit when both snapshots carry a rate card in the same currency (`snapshotCost`). */
  cost?: CostDiff;
  /** Why there is no cost delta (`diff.cost-one-side`, `diff.cost-currency-mismatch`). */
  diagnostics: Diagnostic[];
}

/**
 * Compare two snapshots (PRD §18: "EPC rev 0 vs vendor return"), per bucket and per line, and the cost per unit
 * when both carry a rate card: each side is priced with its own frozen card (`snapshotCost`), so a re-price with
 * unchanged inputs shows a cost delta and no weight delta.
 */
export function diffSnapshots(a: Snapshot, b: Snapshot): SnapshotDiff {
  const { cost, diagnostics } = diffCosts(snapshotCost(a), snapshotCost(b));
  return {
    ...diffEquipmentResults(a.result, b.result),
    revA: a.rev,
    revB: b.rev,
    sameEquipment: a.equipmentId === b.equipmentId,
    sameInputs: canonicalJson(a.inputs) === canonicalJson(b.inputs),
    ...(cost ? { cost } : {}),
    diagnostics,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Projects

export interface ProjectEquipmentDiff {
  equipmentId: string;
  status: 'added' | 'removed' | 'changed' | 'unchanged';
  /** Quantities on each side (absent on the side that lacks the equipment). */
  qtyA?: number;
  qtyB?: number;
  /** Per-bucket weights × qty and their delta. */
  weights: Record<Bucket, WeightDelta>;
  /** Line diff (per unit) for equipment on both sides. */
  diff?: EquipmentDiff;
  /**
   * Cost × qty and its delta when both projects carry a rate card in one currency; the side without this
   * equipment counts zero. A cost change alone (a new rate) does not change `status`, which is about the model.
   */
  cost?: CostDiff;
}

export interface ProjectDiff {
  /** Project totals (× qty) and delta. */
  totals: Record<Bucket, WeightDelta>;
  /** Equipment in b's order, then equipment only in a. */
  equipment: ProjectEquipmentDiff[];
  /** Project cost delta (`projectCost` of each side) when both carry a rate card in the same currency. */
  cost?: ProjectCostDiff;
  /** Why there is no cost delta (`diff.cost-one-side`, `diff.cost-currency-mismatch`). */
  diagnostics: Diagnostic[];
}

/** A project and its evaluation (`evaluateProject`), one side of a project diff. */
export interface ComparedProject {
  project: ProjectDoc;
  result: ProjectResult;
}

/**
 * Compare two project evaluations equipment by equipment (PRD §18 project compare; KERNEL §18.5). Equipment
 * match by id; weights are × each side's qty (from its project: `ProjectResult` holds per-unit results), so a qty
 * change alone is `changed`. Equipment missing from a side's project counts qty 1. With a rate card on both
 * projects (same currency), each project is priced with its own card (`projectCost`) and every equipment, and
 * the project total, carry a cost delta.
 */
export function diffProjectResults(sideA: ComparedProject, sideB: ComparedProject): ProjectDiff {
  const a = sideA.result;
  const b = sideB.result;
  const qtyMap = (p: ProjectDoc): ((id: string) => number) => {
    const m = new Map(p.equipment.map((e) => [e.id, e.qty]));
    return (id) => m.get(id) ?? 1;
  };
  const qtyOf = { a: qtyMap(sideA.project), b: qtyMap(sideB.project) };
  const diagnostics: Diagnostic[] = [];
  const costA = projectCost(sideA.project, a);
  const costB = projectCost(sideB.project, b);
  const currency = costComparable(costA, costB, diagnostics);
  const unitCost = (pc: typeof costA): ((id: string) => EquipmentCost | undefined) => {
    const m = new Map((pc?.equipment ?? []).map((e) => [e.equipmentId, e.cost]));
    return (id) => m.get(id);
  };
  const costOf = { a: unitCost(costA), b: unitCost(costB) };
  const equipmentCostDiff = (id: string, qa: number, qb: number): { cost?: CostDiff } =>
    currency === undefined ? {} : { cost: costDiffOf(currency, costOf.a(id), costOf.b(id), qa, qb) };

  const aById = new Map(a.equipment.map((e) => [e.result.equipmentId, e.result]));
  const bIds = new Set(b.equipment.map((e) => e.result.equipmentId));
  const equipment: ProjectEquipmentDiff[] = [];
  for (const { result: rb } of b.equipment) {
    const id = rb.equipmentId;
    const qb = qtyOf.b(id);
    const ra = aById.get(id);
    if (!ra) {
      equipment.push({
        equipmentId: id,
        status: 'added',
        qtyB: qb,
        weights: weightDeltas({}, rb.weights, 1, qb),
        ...equipmentCostDiff(id, 1, qb),
      });
      continue;
    }
    const qa = qtyOf.a(id);
    const diff = diffEquipmentResults(ra, rb);
    const weights = weightDeltas(ra.weights, rb.weights, qa, qb);
    const changed =
      qa !== qb ||
      diff.lines.length > 0 ||
      BUCKETS.some((k) => canonicalJson(weights[k].a) !== canonicalJson(weights[k].b));
    equipment.push({
      equipmentId: id,
      status: changed ? 'changed' : 'unchanged',
      qtyA: qa,
      qtyB: qb,
      weights,
      diff,
      ...equipmentCostDiff(id, qa, qb),
    });
  }
  for (const { result: ra } of a.equipment) {
    const id = ra.equipmentId;
    if (bIds.has(id)) continue;
    const qa = qtyOf.a(id);
    equipment.push({
      equipmentId: id,
      status: 'removed',
      qtyA: qa,
      weights: weightDeltas(ra.weights, {}, qa, 1),
      ...equipmentCostDiff(id, qa, 1),
    });
  }
  const out: ProjectDiff = { totals: weightDeltas(a.totals, b.totals), equipment, diagnostics };
  if (currency !== undefined && costA && costB) {
    out.cost = {
      currency,
      equipmentTotal: costDelta(costA.equipmentTotal, costB.equipmentTotal),
      extras: costDelta(costA.extras.cost, costB.extras.cost),
      total: costDelta(costA.total, costB.total),
    };
  }
  return out;
}

/** Two evaluated projects and their diff. */
export interface ProjectCompare {
  a: ComparedProject;
  b: ComparedProject;
  diff: ProjectDiff;
}

/**
 * Project against project (PRD §18 project compare, KERNEL §18.5): evaluate each project with its environment
 * (`evaluateProject`) and diff the two (`diffProjectResults`). Returns both evaluations so a view can show their
 * diagnostics and per-equipment detail.
 */
export function diffProjects(
  a: { project: ProjectDoc; env?: EvaluationEnvironment },
  b: { project: ProjectDoc; env?: EvaluationEnvironment },
): ProjectCompare {
  const sa = { project: a.project, result: evaluateProject(a.project, a.env) };
  const sb = { project: b.project, result: evaluateProject(b.project, b.env) };
  return { a: sa, b: sb, diff: diffProjectResults(sa, sb) };
}

// ---------------------------------------------------------------------------------------------------------------
// Packages

/** One side of a package compare: the landed project, its evaluation, the manifest and the landing diagnostics. */
export interface ComparedPackage extends ComparedProject {
  kind: PackageKind;
  manifest: PackageManifest;
  /** `landPackage` diagnostics (part conflicts, dataset versions that differ from this machine's). */
  diagnostics: Diagnostic[];
}

export interface PackageCompare {
  a: ComparedPackage;
  b: ComparedPackage;
  /** Equipment compared, and equipment left out (in a project package, missing from the equipment package). */
  scope: { equipmentIds: string[]; outOfScope: string[] };
  diff: ProjectDiff;
}

export interface DiffPackagesOptions extends LandPackageOptions {
  /** This machine's environment (datasets, materials, built-ins, installed packs). */
  env: EvaluationEnvironment;
  /**
   * `auto` (default): when exactly one side is an equipment package, compare only the equipment it carries, so the
   * project package's other equipment are not reported removed or added.
   * `all`: compare every equipment of both sides.
   */
  scope?: 'auto' | 'all';
}

/** The environment a landed package evaluates in: its own packs first (the sender's versions), then installed ones. */
function packageEnv(env: EvaluationEnvironment, packs: readonly Pack[]): EvaluationEnvironment {
  const ids = new Set(packs.map((p) => p.id));
  return { ...env, packs: [...packs, ...(env.packs ?? []).filter((p) => !ids.has(p.id))] };
}

/** A side restricted to some equipment: project equipment, results and totals (Σ weights × qty) recomputed. */
function restrict(side: ComparedProject, keep: ReadonlySet<string>): ComparedProject {
  const project = { ...side.project, equipment: side.project.equipment.filter((e) => keep.has(e.id)) };
  const equipment = side.result.equipment.filter((e) => keep.has(e.result.equipmentId));
  const qty = new Map(project.equipment.map((e) => [e.id, e.qty]));
  const totals = {} as Record<Bucket, WeightTriple>;
  for (const k of BUCKETS) totals[k] = { modelled: 0, allowance: 0, total: 0 };
  for (const ev of equipment) {
    const q = qty.get(ev.result.equipmentId) ?? 1;
    for (const k of BUCKETS) {
      const t = ev.result.weights[k];
      if (!t) continue;
      totals[k].modelled += t.modelled * q;
      totals[k].allowance += t.allowance * q;
      totals[k].total += t.total * q;
    }
  }
  return {
    project,
    result: {
      ...side.result,
      equipment,
      totals,
      softItems: side.result.softItems.filter((s) => keep.has(s.equipmentId)),
    },
  };
}

/**
 * Package against package (PRD §18: "EPC diffs each return against rev 0"; KERNEL §18.5). Each package is landed
 * (`landPackage`: the sender's library parts, specs and overrides become project-scoped) and its working state
 * evaluated on this machine with the package's own packs ahead of the installed ones; then the two projects are
 * diffed equipment by id with `diffProjectResults` (weights, lines, cost when both carry a card). With scope
 * `auto`, an equipment package against a project package compares only the equipment ids the equipment package
 * carries; the project side's other equipment are listed in `scope.outOfScope` and left out of the totals and the
 * project cost. To compare issued revisions instead of working states, use `diffSnapshots` on the snapshots the
 * packages carry.
 */
export function diffPackages(
  a: TonnagePackage,
  b: TonnagePackage,
  options: DiffPackagesOptions,
): PackageCompare {
  const land = (pkg: TonnagePackage): ComparedPackage => {
    const landed = landPackage(pkg, options);
    return {
      kind: pkg.manifest.kind,
      manifest: pkg.manifest,
      project: landed.project,
      result: evaluateProject(landed.project, packageEnv(options.env, landed.packs)),
      diagnostics: landed.diagnostics,
    };
  };
  const sa = land(a);
  const sb = land(b);
  const idsA = sa.project.equipment.map((e) => e.id);
  const idsB = sb.project.equipment.map((e) => e.id);
  let keep = new Set([...idsB, ...idsA]);
  if ((options.scope ?? 'auto') === 'auto' && sa.kind !== sb.kind) {
    // The equipment package's ids; the project package's equipment outside them are out of scope.
    keep = new Set(sa.kind === 'equipment' ? idsA : idsB);
  }
  const outOfScope = [...idsB, ...idsA.filter((id) => !idsB.includes(id))].filter((id) => !keep.has(id));
  const all = outOfScope.length === 0;
  const diff = diffProjectResults(all ? sa : restrict(sa, keep), all ? sb : restrict(sb, keep));
  return {
    a: sa,
    b: sb,
    scope: { equipmentIds: diff.equipment.map((e) => e.equipmentId), outOfScope },
    diff,
  };
}
