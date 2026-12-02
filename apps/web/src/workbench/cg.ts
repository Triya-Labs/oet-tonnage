// The centre of gravity in the live panel and the sketch (ADR-0111, UI-DESIGN §4): the kernel's per-bucket CG,
// read and laid out for display. No CG is computed here: every number is `EquipmentResult.cg`.
import type { Bucket, BucketCg, EquipmentResult } from '@oet/tonnage-core';

/** The bucket the panel line and the sketch symbol show: the operating weight (what foundations carry). */
export const CG_BUCKET: Bucket = 'operating';

/**
 * The sketch's CG: the axial position and the offset across the axis in the drawing plane. Vertical sketches draw
 * 90° to the right (x = offset[1]); horizontal ones draw up as −y, so a CG above the axis is −offset[0].
 */
export function sketchCg(
  cg: EquipmentResult['cg'],
  bucket: Bucket = CG_BUCKET,
): { cgMm: number; cgAcrossMm: number } | undefined {
  const b = cg?.buckets[bucket];
  if (!cg || !b) return undefined;
  const across = cg.orientation === 'vertical' ? b.offsetMm[1] : -b.offsetMm[0];
  return { cgMm: b.axialMm, cgAcrossMm: across + 0 };
}

export interface CgLine {
  /** The axial figure: above the base for vertical bodies with one, else from the datum (first tangent line). */
  axialMm: number;
  reference: 'base' | 'datum';
  /** Across the axis: horizontal bodies above (+) / below (−) the axis; vertical bodies the distance off it. */
  acrossMm: number;
  acrossKind: 'up' | 'off';
  /** Share of the bucket total the CG covers (1 when every line has a position). */
  covered: number;
}

/** What the panel line says for one bucket, or `undefined` without a CG. */
export function cgLine(cg: EquipmentResult['cg'], bucket: Bucket = CG_BUCKET): CgLine | undefined {
  const b: BucketCg | undefined = cg?.buckets[bucket];
  if (!cg || !b) return undefined;
  const base = cg.orientation === 'vertical' ? cg.baseMm : undefined;
  return {
    axialMm: base === undefined ? b.axialMm : b.axialMm - base,
    reference: base === undefined ? 'datum' : 'base',
    acrossMm: cg.orientation === 'horizontal' ? b.offsetMm[0] : Math.hypot(b.offsetMm[0], b.offsetMm[1]),
    acrossKind: cg.orientation === 'horizontal' ? 'up' : 'off',
    covered: b.totalKg > 0 ? b.placedKg / b.totalKg : 1,
  };
}
