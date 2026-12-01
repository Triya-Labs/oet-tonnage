// allowance/: maturity × category → fraction → modelled / allowance / total (docs/KERNEL.md §9, PRD §7).
import type { WeightTriple } from '../model/lines';
import { BUCKETS, type Bucket, type BucketFlags, type Category, type Maturity } from '../model/scalars';
import type { AllowanceMatrix, AllowanceOverride } from '../model/settings';
import { DEFAULT_ALLOWANCE_MATRIX } from './defaults';

export { DEFAULT_ALLOWANCE_MATRIX } from './defaults';

/**
 * Allowance fraction of a line (KERNEL §9): `equipment.allowanceOverride?.[category]?.[maturity] ??
 * project.allowanceMatrix[category][maturity]` (?? the default cell if a hand-built matrix lacks it).
 * A fraction 0 … 1 (0.1 = 10 %). Site-fitted trays use the `tray` category.
 */
export function allowancePct(
  category: Category,
  maturity: Maturity,
  matrix: AllowanceMatrix,
  override?: AllowanceOverride | undefined,
): number {
  return (
    override?.[category]?.[maturity] ??
    matrix[category]?.[maturity] ??
    DEFAULT_ALLOWANCE_MATRIX[category][maturity]
  );
}

/**
 * The three numbers per bucket (KERNEL §9, PRD §7), kg:
 * `modelled[b] = Σ lines in b of finishedKg`, `allowance[b] = Σ lines in b of finishedKg × allowancePct`,
 * `total[b] = modelled[b] + allowance[b]`. Lines are summed in the order given (deterministic).
 */
export function weightTriples(
  lines: readonly { finishedKg: number; buckets: BucketFlags; allowancePct: number }[],
): Record<Bucket, WeightTriple> {
  const modelled: Record<Bucket, number> = {
    fabrication: 0,
    empty: 0,
    operating: 0,
    shopHydro: 0,
    siteHydro: 0,
  };
  const allowance: Record<Bucket, number> = { ...modelled };
  for (const l of lines) {
    const a = l.finishedKg * l.allowancePct;
    for (const b of BUCKETS) {
      if (!l.buckets[b]) continue;
      modelled[b] += l.finishedKg;
      allowance[b] += a;
    }
  }
  const out = {} as Record<Bucket, WeightTriple>;
  for (const b of BUCKETS)
    out[b] = { modelled: modelled[b], allowance: allowance[b], total: modelled[b] + allowance[b] };
  return out;
}
