// Default allowance matrix (docs/KERNEL.md §9, PRD §7). Fractions; project-editable; new projects copy it.
import { CATEGORIES, type Category, type Maturity } from '../model/scalars';
import type { AllowanceMatrix } from '../model/settings';

const MODELLED: Readonly<Record<Maturity, number>> = Object.freeze({
  datasheet: 0.18,
  preliminary: 0.1,
  detailed: 0.04,
  'vendor-verified': 0.01,
});
const NONE: Readonly<Record<Maturity, number>> = Object.freeze({
  datasheet: 0,
  preliminary: 0,
  detailed: 0,
  'vendor-verified': 0,
});

/** Categories with no allowance by default: liquids and test water are computed, not estimated. */
const NO_ALLOWANCE: readonly Category[] = ['liquid', 'test-water'];

/**
 * KERNEL §9 defaults: datasheet 0.18, preliminary 0.10, detailed 0.04, vendor-verified 0.01 for every
 * category except `liquid` and `test-water` (0). Frozen: copy before editing.
 */
export const DEFAULT_ALLOWANCE_MATRIX: Readonly<AllowanceMatrix> = Object.freeze(
  Object.fromEntries(
    CATEGORIES.map((c) => [c, NO_ALLOWANCE.includes(c) ? NONE : MODELLED]),
  ) as AllowanceMatrix,
);
