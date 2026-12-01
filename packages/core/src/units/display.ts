// units/: display formatting (docs/KERNEL.md §13.3, DATA-MODEL §9). Locale-free and deterministic:
// only `toFixed` and string operations, no `Intl`, so reports read the same on every machine.

import type { UnitSystem } from '../model/scalars';
import type { RoundingTable } from '../model/settings';
import { dimensionOf, toDisplay, unitLabel, type Quantity } from './quantities';
import { decimalsOf, roundToStep, roundingStep, stepsOf } from './rounding';

export interface DisplayOptions {
  /** Project rounding table (`ProjectSettings.rounding`); missing entries use `DEFAULT_ROUNDING`. */
  rounding?: RoundingTable;
  /**
   * Write binary-fraction steps as fractions (`1 1/2`). Default: on for imperial lengths and
   * thicknesses, off otherwise. Ignored when the step is not 1/2ⁿ.
   */
  fractions?: boolean;
  /** Thousands separator for the whole part, e.g. `','` or `' '`. Default: none. */
  thousands?: string;
}

export interface Displayed {
  /** Rounded value in the display unit (NaN when the input is not finite). */
  value: number;
  /** Text for a cell or report; `—` for a value that is not a finite number. */
  text: string;
  /** Display unit label (`mm`, `in`, `kg`, `t`, `sh tn`, …). */
  unit: string;
}

/** Placeholder text for values that are not finite numbers (flagged lines, failed expressions). */
export const NOT_A_NUMBER_TEXT = '—';

function groupThousands(digits: string, sep: string): string {
  if (!sep || digits.length <= 3) return digits;
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += sep;
    out += digits[i];
  }
  return out;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** Denominator d when step = 1/d with d ≥ 2 an integer power of two, else 0. */
function binaryDenominator(step: number): number {
  if (!(step > 0 && step < 1)) return 0;
  const d = Math.round(1 / step);
  return d >= 2 && (d & (d - 1)) === 0 && Math.abs(d * step - 1) < 1e-12 ? d : 0;
}

function formatDecimal(value: number, step: number, sep: string): string {
  const fixed = value.toFixed(decimalsOf(step));
  const negative = fixed.startsWith('-');
  const body = negative ? fixed.slice(1) : fixed;
  const dot = body.indexOf('.');
  const whole = dot < 0 ? body : body.slice(0, dot);
  const frac = dot < 0 ? '' : body.slice(dot);
  return (negative ? '-' : '') + groupThousands(whole, sep) + frac;
}

function formatFraction(steps: number, denominator: number, sep: string): string {
  if (steps === 0) return '0';
  const abs = Math.abs(steps);
  const whole = Math.floor(abs / denominator);
  const num = abs % denominator;
  let text = '';
  if (whole > 0 || num === 0) text = groupThousands(String(whole), sep);
  if (num > 0) {
    const g = gcd(num, denominator);
    text += `${whole > 0 ? ' ' : ''}${num / g}/${denominator / g}`;
  }
  return (steps < 0 ? '-' : '') + text;
}

/**
 * Format an SI value for display (KERNEL §13.3): convert to the quantity's display unit in
 * `unitSystem` (mm/in, m²/ft², m³/ft³, kg/m³ / lb/ft³, kg/m / lb/ft, kg/m² / lb/ft², kg/lb, t / sh tn),
 * round to the settings step (half away from zero), and write it with the step's fixed decimals or,
 * for imperial lengths, as a fraction. Pure and locale-free.
 *
 * @param si value in SI storage units (mm, m², m³, kg/m³, kg/m, kg/m², kg)
 */
export function display(
  si: number,
  quantity: Quantity,
  unitSystem: UnitSystem,
  options: DisplayOptions = {},
): Displayed {
  const unit = unitLabel(quantity, unitSystem);
  if (!Number.isFinite(si)) return { value: Number.NaN, text: NOT_A_NUMBER_TEXT, unit };

  const step = roundingStep(quantity, unitSystem, options.rounding);
  const shown = toDisplay(si, quantity, unitSystem);
  const value = roundToStep(shown, step);
  const sep = options.thousands ?? '';

  const wantFractions =
    options.fractions ?? (unitSystem === 'imperial' && dimensionOf(quantity) === 'length');
  const denominator = wantFractions ? binaryDenominator(step) : 0;
  const text =
    denominator > 0
      ? formatFraction(stepsOf(shown, step), denominator, sep)
      : formatDecimal(value, step, sep);

  return { value, text, unit };
}
