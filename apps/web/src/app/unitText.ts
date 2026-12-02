// Unit-aware text for help strings and messages (ADR-0096). Strings never hard-code a metric unit or a
// number with one; they carry placeholders and the caller fills them from the project's unit system, through
// core `units/display` like every other displayed number.
import { display, unitLabel, type RoundingTable, type UnitSystem } from '@oet/tonnage-core';

/** `50 mm` or `2 in`: a length (or thickness) stored in mm, as text with its unit. */
export function lengthText(mm: number, unitSystem: UnitSystem, rounding?: RoundingTable): string {
  const d = display(mm, 'length', unitSystem, rounding ? { rounding } : {});
  return `${d.text} ${d.unit}`;
}

/**
 * Placeholders for static help strings: `{len}` `{mass}` `{linear}` `{areal}` `{density}` are unit labels and
 * `{mm50}`, `{mm150}` (for the metric 50 mm and 150 mm in the text) and `{plates}` are lengths written in the
 * project's units. `t(key, unitVars(unitSystem))` replaces only the placeholders a string has.
 */
export function unitVars(unitSystem: UnitSystem, rounding?: RoundingTable): Record<string, string> {
  const l = (mm: number) => lengthText(mm, unitSystem, rounding);
  const plates = [6000, 8000, 10000].map((mm) => display(mm, 'length', unitSystem).text);
  return {
    len: unitLabel('length', unitSystem),
    mass: unitLabel('itemMass', unitSystem),
    linear: unitLabel('linearMass', unitSystem),
    areal: unitLabel('arealMass', unitSystem),
    density: unitLabel('density', unitSystem),
    mm50: l(50),
    mm150: l(150),
    mm08: unitSystem === 'imperial' ? `${(0.8 / 25.4).toFixed(2)} in` : '0.8 mm',
    mm200: l(200),
    plates: `${plates[0]}, ${plates[1]} or ${plates[2]} ${unitLabel('length', unitSystem)}`,
  };
}
