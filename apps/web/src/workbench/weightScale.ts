// The shared scale of the weight schedule (docs/UI-DESIGN.md §4): every bar is drawn against one axis, so bars
// compare across the five weights. Geometry only; the weights are the kernel's and are never changed here.

export interface WeightScale {
  /** Axis end, in the display unit (t or sh tn): the largest weight rounded up to a whole number of steps. */
  max: number;
  /** Axis ticks from 0 to `max`, in the display unit, evenly spaced. */
  ticks: number[];
}

/** Steps tried in order: 1, 2, 5, 10, 20, 50, … (never below one whole unit). */
function* steps(): Generator<number> {
  for (let p = 1; ; p *= 10) {
    yield p;
    yield 2 * p;
    yield 5 * p;
  }
}

/**
 * The axis for the largest weight shown, in the display unit. The step is the smallest of 1, 2, 5, 10, 20, 50 …
 * for which the axis needs at most four intervals; the axis ends at the first multiple of the step at or above
 * the value. Non-finite or non-positive input gives the one-unit axis `0 – 1`.
 */
export function weightScale(maxValue: number): WeightScale {
  const v = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 0;
  for (const step of steps()) {
    const n = Math.max(1, Math.ceil(v / step));
    if (n <= 4) return { max: n * step, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
  }
  /* c8 ignore next */
  return { max: 1, ticks: [0, 1] };
}

/** A weight as a fraction (0–1) of the axis; 0 for a missing or non-finite value. */
export function scaleFraction(value: number | undefined, scale: WeightScale): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(1, value / scale.max);
}
