// The fabrication delta chip (UI-DESIGN §3): the change in the headline total after an edit, `+0.59 t`. It is the
// difference of two totals the kernel returned for the same equipment, formatted like every other summary mass;
// nothing is modelled here, and a difference that rounds to zero shows nothing.
import type { RoundingTable, UnitSystem } from '@oet/tonnage-core';
import { formatSummaryMass } from './format';

export interface DeltaChip {
  direction: 'up' | 'down';
  /** `+0.59 t` / `−0.59 t` (U+2212 as the minus). */
  text: string;
}

export function deltaChip(
  beforeKg: number,
  afterKg: number,
  unitSystem: UnitSystem,
  rounding?: RoundingTable,
): DeltaChip | null {
  const diff = afterKg - beforeKg;
  if (!Number.isFinite(diff) || diff === 0) return null;
  const f = formatSummaryMass(Math.abs(diff), unitSystem, rounding);
  if (f.text === formatSummaryMass(0, unitSystem, rounding).text) return null;
  const up = diff > 0;
  return { direction: up ? 'up' : 'down', text: `${up ? '+' : '−'}${f.text} ${f.unit}` };
}
