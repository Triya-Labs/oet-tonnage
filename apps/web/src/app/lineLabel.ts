// BOM line labels in the project's units (ADR-0096). The kernel writes line labels in SI with the unit in the text
// (`Operating liquid, tank, 850 kg/m³, level 3000 mm`; KERNEL §8, §11) so a label is stable across unit systems and
// reference cases. Every screen and report that prints a label passes it through here: in a metric project the label
// is returned unchanged; in an imperial one each `<number> <SI unit>` is converted with core `display()`. The
// `basis` text is deliberately not touched (SI, so a checker can recompute from the stored values).
import { display, type Quantity, type RoundingTable, type UnitSystem } from '@oet/tonnage-core';

const UNITS: Readonly<Record<string, Quantity>> = {
  mm: 'length',
  'kg/m³': 'density',
  'kg/m²': 'arealMass',
  'kg/m': 'linearMass',
  kg: 'itemMass',
  'm³': 'volume',
  'm²': 'area',
};

const NUMBER_UNIT = /(-?\d+(?:,\d{3})*(?:\.\d+)?) (mm|kg\/m³|kg\/m²|kg\/m|kg|m³|m²)(?![\w/²³])/g;
const ELEVATION = /\b(EL) (-?\d+(?:,\d{3})*(?:\.\d+)?)(?! ?(?:mm|kg|m))/g;

export function localizeLabel(label: string, unitSystem: UnitSystem, rounding?: RoundingTable): string {
  if (unitSystem === 'metric') return label;
  const options = rounding ? { rounding } : {};
  const at = (si: number, q: Quantity) => display(si, q, unitSystem, options);
  return label
    .replace(NUMBER_UNIT, (whole, n: string, unit: string) => {
      const q = UNITS[unit];
      const si = Number(n.replace(/,/g, ''));
      if (q === undefined || !Number.isFinite(si)) return whole;
      const d = at(si, q);
      return `${d.text} ${d.unit}`;
    })
    .replace(ELEVATION, (whole, el: string, n: string) => {
      const si = Number(n.replace(/,/g, ''));
      if (!Number.isFinite(si)) return whole;
      const d = at(si, 'length');
      return `${el} ${d.text} ${d.unit}`;
    });
}
