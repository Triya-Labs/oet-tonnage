// Centre of gravity per weight bucket (docs/KERNEL.md §16.14, ADR-0111, PRD §8.2/§9): the weighted mean of the line
// positions with each line's total (finished kg × (1 + allowance), so the allowance sits where its line does) as the
// weight, over the lines in the bucket. Lines with mass but no position are listed and left out; `placedKg` against
// `totalKg` says how much of the bucket the CG covers.
import type { BucketCg, EquipmentResult, EvaluatedLine } from '../model/lines';
import { BUCKETS } from '../model/scalars';
import type { PositionFrame } from './position';

/**
 * CG of each bucket of an equipment's evaluated lines (KERNEL §16.14): axial Σ wᵢ·zᵢ / Σ wᵢ and offset Σ wᵢ·oᵢ / Σ wᵢ
 * with wᵢ = finishedKg·(1 + allowancePct) over the placed lines of the bucket; `totalKg` = Σ wᵢ over all its lines
 * (the bucket total). A bucket with no placed mass is left out. mm and kg.
 */
export function centreOfGravity(
  lines: readonly EvaluatedLine[],
  frame: PositionFrame,
): NonNullable<EquipmentResult['cg']> {
  const buckets: NonNullable<EquipmentResult['cg']>['buckets'] = {};
  const unplaced: string[] = [];
  for (const l of lines) if (!l.position && l.finishedKg > 0) unplaced.push(l.id);
  for (const b of BUCKETS) {
    let total = 0;
    let placed = 0;
    let z = 0;
    let o0 = 0;
    let o1 = 0;
    for (const l of lines) {
      if (!l.buckets[b] || !(l.finishedKg > 0)) continue;
      const w = l.finishedKg * (1 + l.allowancePct);
      total += w;
      const p = l.position;
      if (!p) continue;
      placed += w;
      z += w * p.axialMm;
      o0 += w * (p.offsetMm?.[0] ?? 0);
      o1 += w * (p.offsetMm?.[1] ?? 0);
    }
    if (!(placed > 0)) continue;
    const cg: BucketCg = {
      axialMm: z / placed,
      offsetMm: [o0 / placed, o1 / placed],
      placedKg: placed,
      totalKg: total,
    };
    buckets[b] = cg;
  }
  return {
    orientation: frame.orientation,
    ...(frame.baseMm !== undefined && { baseMm: frame.baseMm }),
    buckets,
    unplacedLineIds: unplaced,
  };
}
