// units/: display rounding (docs/KERNEL.md §13.2, PRD §20). Applied at display/report time only.

import type { UnitSystem } from '../model/scalars';
import type { RoundingQuantity, RoundingTable } from '../model/settings';
import type { Quantity } from './quantities';

/**
 * Default rounding step per quantity, in each system's display unit (KERNEL §13.2).
 * PRD §20 fixes thickness, length, item mass, metric totals and summaries; the rest are `units/`
 * choices recorded in ADR-0012.
 */
export const DEFAULT_ROUNDING: Readonly<Record<Quantity, { metric: number; imperial: number }>> = {
  thickness: { metric: 0.1, imperial: 1 / 16 }, // mm | in
  length: { metric: 1, imperial: 1 / 8 }, // mm | in
  area: { metric: 0.01, imperial: 0.1 }, // m² | ft²
  volume: { metric: 0.001, imperial: 0.01 }, // m³ | ft³
  density: { metric: 1, imperial: 0.1 }, // kg/m³ | lb/ft³
  linearMass: { metric: 0.01, imperial: 0.01 }, // kg/m | lb/ft
  arealMass: { metric: 0.1, imperial: 0.01 }, // kg/m² | lb/ft²
  itemMass: { metric: 1, imperial: 1 }, // kg | lb
  totalMass: { metric: 10, imperial: 10 }, // kg | lb
  summaryMass: { metric: 0.01, imperial: 0.01 }, // t | sh tn
};

const ROUNDING_TABLE_KEYS: ReadonlySet<string> = new Set<RoundingQuantity>([
  'thickness',
  'length',
  'area',
  'volume',
  'density',
  'itemMass',
  'totalMass',
  'summaryMass',
]);

/**
 * Rounding step for a quantity in the display unit of `unitSystem`: the project settings table entry
 * when present, else `DEFAULT_ROUNDING` (KERNEL §13.2).
 */
export function roundingStep(quantity: Quantity, unitSystem: UnitSystem, table?: RoundingTable): number {
  if (table && ROUNDING_TABLE_KEYS.has(quantity)) {
    const entry = table[quantity as RoundingQuantity];
    if (entry) return entry[unitSystem];
  }
  return DEFAULT_ROUNDING[quantity][unitSystem];
}

/** Decimal places needed to write `step` exactly (0.1 → 1, 0.0625 → 4, 10 → 0), capped at 10. */
export function decimalsOf(step: number): number {
  for (let d = 0; d < 10; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) <= 1e-9 * Math.max(1, scaled)) return d;
  }
  return 10;
}

// Relative slack that lets a decimal half stored just below .5 in binary (12.345 / 0.01 =
// 1234.4999999999998) round as the half it was typed as. A few ulps, capped so that huge step counts
// (where a double has no fraction digits worth keeping) never move by a whole step.
const HALF_SLACK = 8 * Number.EPSILON;
const HALF_SLACK_CAP = 1e-6;

/**
 * Integer number of steps nearest to `value`, halves away from zero, float-safe (KERNEL §13.2).
 * Returns 0 (never −0) when the value rounds to zero.
 */
export function stepsOf(value: number, step: number): number {
  const n = Math.abs(value) / step;
  const k = Math.floor(n + 0.5 + Math.min(n * HALF_SLACK, HALF_SLACK_CAP));
  if (k === 0) return 0;
  return value < 0 ? -k : k;
}

/**
 * Round `value` to the nearest multiple of `step` (same unit), halves away from zero, with decimal
 * halves treated as halves and the result cleaned of float artefacts (KERNEL §13.2).
 * Non-finite values pass through; a step that is not a positive finite number leaves the value as is.
 */
export function roundToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value;
  const k = stepsOf(value, step);
  if (k === 0) return 0;
  const d = decimalsOf(step);
  const raw = k * step;
  return d === 0 ? raw : Number(raw.toFixed(d));
}
