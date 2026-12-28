// A weight someone else states for an equipment beside ours (docs/KERNEL.md §20.5, ADR-0139). Pure; kg.

/** A stated weight further from ours than this fraction is worth a look (Review issue). */
export const STATED_DIFFERENCE_LIMIT = 0.1;

export interface StatedComparison {
  /** (stated − ours) ÷ ours, a fraction: −0.2 = the stated weight is 20 % below ours. */
  difference: number;
  /** Further away than `STATED_DIFFERENCE_LIMIT`. */
  large: boolean;
}

/** Compares a datasheet or bid weight with ours, both kg per unit (KERNEL §20.5). `undefined` when we have no weight. */
export function compareStated(statedKg: number, oursKg: number): StatedComparison | undefined {
  if (!(oursKg > 0) || !(statedKg > 0) || !Number.isFinite(statedKg)) return undefined;
  const difference = (statedKg - oursKg) / oursKg;
  return { difference, large: Math.abs(difference) > STATED_DIFFERENCE_LIMIT + 1e-9 };
}
