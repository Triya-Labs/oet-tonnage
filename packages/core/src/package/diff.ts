// Diff of two evaluations of the same equipment, two snapshots, or two project results (docs/KERNEL.md §18.5,
// PRD §18 "Diff view"). Weights in kg; deltas are b − a. Pure; never throws. Cost deltas arrive with rate cards (M7).
import type { ProjectResult } from '../evaluate/project';
import type { EquipmentResult, EvaluatedLine, WeightTriple } from '../model/lines';
import type { ProjectDoc, Snapshot } from '../model/project';
import { BUCKETS, type Bucket } from '../model/scalars';
import { canonicalJson } from '../snapshots/hash';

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

export interface SnapshotDiff extends EquipmentDiff {
  revA: string;
  revB: string;
  /** False when the two snapshots belong to different equipment ids (the diff is still computed). */
  sameEquipment: boolean;
  /** True when the frozen inputs are identical (canonical JSON), e.g. a re-issue with new datasets only. */
  sameInputs: boolean;
}

/** Compare two snapshots (PRD §18: "EPC rev 0 vs vendor return"), per bucket and per line. */
export function diffSnapshots(a: Snapshot, b: Snapshot): SnapshotDiff {
  return {
    ...diffEquipmentResults(a.result, b.result),
    revA: a.rev,
    revB: b.rev,
    sameEquipment: a.equipmentId === b.equipmentId,
    sameInputs: canonicalJson(a.inputs) === canonicalJson(b.inputs),
  };
}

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
}

export interface ProjectDiff {
  /** Project totals (× qty) and delta. */
  totals: Record<Bucket, WeightDelta>;
  /** Equipment in b's order, then equipment only in a. */
  equipment: ProjectEquipmentDiff[];
}

/**
 * Compare two project evaluations equipment by equipment (PRD §18 project compare; KERNEL §18.5). Equipment
 * match by id; weights are × each side's qty (from its project: `ProjectResult` holds per-unit results), so a qty
 * change alone is `changed`. Equipment missing from a side's project counts qty 1.
 */
export function diffProjectResults(
  sideA: { project: ProjectDoc; result: ProjectResult },
  sideB: { project: ProjectDoc; result: ProjectResult },
): ProjectDiff {
  const a = sideA.result;
  const b = sideB.result;
  const qtyMap = (p: ProjectDoc): ((id: string) => number) => {
    const m = new Map(p.equipment.map((e) => [e.id, e.qty]));
    return (id) => m.get(id) ?? 1;
  };
  const qtyOf = { a: qtyMap(sideA.project), b: qtyMap(sideB.project) };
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
    });
  }
  return { totals: weightDeltas(a.totals, b.totals), equipment };
}
