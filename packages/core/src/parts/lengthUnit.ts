// Units a part's formulas are worked out in (docs/KERNEL.md §15.9, ADR-0131). Stored numbers are SI; a part made in
// inches has formulas like `Shell_ID - 2` that mean 2 in, so sizes go into the formula in inches and its result
// comes back in SI.
import type { Part, PartInput } from '../model/parts';
import { UNIT_FACTORS } from '../units/quantities';

type LengthUnit = Part['lengthUnit'];

const PER_PARAM: Readonly<Record<string, number>> = {
  kg: UNIT_FACTORS.pound,
  kgPerM: UNIT_FACTORS.poundPerFoot,
  kgPerM2: UNIT_FACTORS.poundPerSquareFoot,
  kgPerM3: UNIT_FACTORS.poundPerCubicFoot,
  areaM2: UNIT_FACTORS.squareFoot,
  volumeM3: UNIT_FACTORS.cubicFoot,
  orderedVolumeM3: UNIT_FACTORS.cubicFoot,
  // Counts, angles and nominal sizes have no inch form.
  turns: 1,
  halfPipe: 1,
  sweepDeg: 1,
  angleDeg: 1,
  halfAngle: 1,
  nps: 1,
};

/** SI storage value = value in the part's formula units × this, for the param `param` of any primitive kind. */
export function paramFactor(param: string, unit: LengthUnit): number {
  return unit === 'in' ? (PER_PARAM[param] ?? UNIT_FACTORS.inch) : 1;
}

/** SI storage value = value in the part's formula units × this, for an input of unit `inputUnit`. */
export function inputFactor(inputUnit: PartInput['unit'], unit: LengthUnit): number {
  if (unit !== 'in') return 1;
  return inputUnit === 'mm' ? UNIT_FACTORS.inch : inputUnit === 'kg' ? UNIT_FACTORS.pound : 1;
}
