// Every steel section of the data book as a pick list (M9 step 3, ADR-0128): name and weight per length. The tabs, the
// sphere forms and the part editor offer the same list; the user's own sections are in it (`tablesInUse`).
import { display, unitLabel, type DatasetIndex, type UnitSystem } from '@oet/tonnage-core';
import type { SelectOption } from '../components/table';
import { sectionChoices, type SectionRegion } from '../supports/legs';

const lists = new WeakMap<DatasetIndex, Map<UnitSystem, readonly SelectOption[]>>();

/** Indian sections first in a metric project, American ones in an imperial one; else in the order of the tables. */
export function sectionOptions(index: DatasetIndex | undefined, units: UnitSystem): readonly SelectOption[] {
  if (!index) return [];
  let byUnits = lists.get(index);
  if (!byUnits) lists.set(index, (byUnits = new Map()));
  let list = byUnits.get(units);
  if (!list) {
    const first: SectionRegion = units === 'metric' ? 'is' : 'us';
    const all = sectionChoices(index);
    list = [...all.filter((s) => s.region === first), ...all.filter((s) => s.region !== first)].map((s) => ({
      value: s.name,
      label: s.name,
      detail: `${display(s.kgPerM, 'linearMass', units).text} ${unitLabel('linearMass', units)}`,
    }));
    byUnits.set(units, list);
  }
  return list;
}
