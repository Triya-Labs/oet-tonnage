// Items that repeat up and round the shell (docs/KERNEL.md §16.16, ADR-0133).
import type { PartInstance } from '../model/parts';

/** Levels of a repeated item: ⌊(to − from) / every⌋ + 1 (100 to 6100 every 3000 → 3); 1 when `to` is not above. */
export function repeatLevels(from: number, to: number, every: number): number {
  return Math.max(1, Math.floor((to - from) / every + 1e-9) + 1);
}

/**
 * A repeated item as one instance: qty × levels × the number round the shell, at the middle of the levels. An instance
 * without `repeat` is returned as it is.
 */
export function placedInstance(instance: PartInstance): PartInstance {
  const { repeat, ...rest } = instance;
  if (!repeat) return instance;
  const from = instance.elevation ?? 0;
  const levels = repeatLevels(from, repeat.to, repeat.every);
  return {
    ...rest,
    qty: instance.qty * levels * repeat.around,
    elevation: from + ((levels - 1) * repeat.every) / 2,
  };
}
