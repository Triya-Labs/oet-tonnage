// Number formatting shared by the revisions compare and the compare dialog (PRD §18, ADR-0094). Formatting only:
// every value and delta comes from the kernel's diff functions.
import { display, type RoundingTable, type UnitSystem } from '@oet/tonnage-core';
import { formatSummaryMass } from '../workbench/format';

export interface Fmt {
  system: UnitSystem;
  rounding: RoundingTable | undefined;
}

/** A summary-size mass with its unit: "12.34 t". */
export function mass(kg: number | undefined, f: Fmt): string {
  const d = formatSummaryMass(kg, f.system, f.rounding);
  return `${d.text} ${d.unit}`;
}

/** A signed change: "+0.60 t", "−0.12 t", "0.00 t". Formatting only; the delta is the kernel's. */
export function signed(kg: number, quantity: 'summaryMass' | 'itemMass', f: Fmt): string {
  const d = display(Math.abs(kg), quantity, f.system, f.rounding ? { rounding: f.rounding } : {});
  const sign = d.value === 0 ? '' : kg > 0 ? '+' : '−';
  return `${sign}${d.text} ${d.unit}`;
}

/** An item-size mass with its unit, "—" when absent. */
export function item(kg: number | undefined, f: Fmt): string {
  if (kg === undefined) return '—';
  const d = display(kg, 'itemMass', f.system, f.rounding ? { rounding: f.rounding } : {});
  return `${d.text} ${d.unit}`;
}

const moneyFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

/** A cost in the rate card's currency label: "EUR 12,345". The label is free text and printed as given. */
export function money(value: number, currency: string): string {
  return `${currency} ${moneyFormat.format(Math.round(value))}`;
}

/** A signed cost change: "+EUR 1,200", "−EUR 300", "EUR 0". */
export function signedMoney(value: number, currency: string): string {
  const rounded = Math.round(value);
  const sign = rounded === 0 ? '' : rounded > 0 ? '+' : '−';
  return `${sign}${money(Math.abs(rounded), currency)}`;
}
