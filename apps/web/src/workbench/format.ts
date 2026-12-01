// Display of kernel masses (PRD §20). Rounding and unit conversion come from the kernel's units/ helpers;
// the UI never computes a weight, it only formats the ones `evaluateProject` returned.
import { display, type RoundingTable, type UnitSystem } from '@oet/tonnage-core';

/** A summary mass (t to 2 decimals, or short tons) from kg; `—` when there is no value. */
export function formatSummaryMass(
  kg: number | undefined,
  unitSystem: UnitSystem,
  rounding?: RoundingTable,
): { text: string; unit: string } {
  const d = display(kg ?? Number.NaN, 'summaryMass', unitSystem, rounding ? { rounding } : {});
  return { text: d.text, unit: d.unit };
}
