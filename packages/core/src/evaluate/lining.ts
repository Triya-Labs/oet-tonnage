// Lining builder (docs/KERNEL.md §5, §16.10, ADR-0041, PRD §8.9): lining, weld overlay or cladding on the inside
// surface of the selected elements. One line per layer; mass = inside area × (thickness × ρ, or kg/m²).
// Areas m², lengths mm, masses kg.
import { fmtDim, fmtSig } from '../geometry/format';
import type { Diagnostic, LineItem, Primitive } from '../model/lines';
import type { Builder, BuiltItem } from './builders';
import { ELEMENT_TYPE_NAMES, elementOutsideAreaM2 } from './elements';

/** Element types a layer covers when it names no elements: everything but skirts and girth flanges. */
const NOT_BY_DEFAULT = new Set(['skirt', 'girth-flange']);

/**
 * Lining builder (KERNEL §16.10). Per layer, line `<layerId>:lining`, category `lining`, one primitive `:lining`
 * over A = Σ inside area of the covered elements (`elementOutsideAreaM2(e, −t)`: the surface offset inwards by
 * the element's own thickness; heads include their straight flange):
 * - `kgPerM2` given: `area(A, kgPerM2)` (wins when thickness and density are also given);
 * - else `thickness` and `density`: `area(A, t / 1000 × density)`;
 * - else `thickness` and `materialSpecId`: a solid `volume(A × t / 1000)` of that material (form `plate`);
 * - else `lining.rate-missing` (error, no line).
 * `materialSpecId` is also the primitive's material (MTO). An empty `elementIds` covers every element except
 * skirts and girth flanges; unknown or unsupported elements are warnings and the rest still counts.
 */
export const liningBuilder: Builder = ({ equipment, settings }) => {
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : [];
  equipment.lining.forEach((layer, i) => {
    const path = `lining.${i}`;
    const hasRate =
      layer.kgPerM2 !== undefined ||
      (layer.thickness !== undefined && (layer.density !== undefined || layer.materialSpecId !== undefined));
    if (!hasRate) {
      const what =
        layer.thickness === undefined
          ? 'a thickness with a density or material, or kg/m²'
          : 'a density or a material for its thickness, or kg/m²';
      diagnostics.push({
        severity: 'error',
        code: 'lining.rate-missing',
        message: `Lining layer ${i + 1}: give ${what}; it is not weighed.`,
        sourceId: layer.id,
        path: layer.thickness === undefined ? `${path}.thickness` : `${path}.density`,
      });
      return;
    }
    const ids =
      layer.elementIds.length > 0
        ? layer.elementIds
        : elements.filter((e) => !NOT_BY_DEFAULT.has(e.type)).map((e) => e.id);
    let area = 0;
    ids.forEach((id, k) => {
      const e = elements.find((x) => x.id === id);
      if (!e) {
        diagnostics.push({
          severity: 'warning',
          code: 'lining.element-unknown',
          message: `Lining layer ${i + 1}: an element it covered is no longer there; it is left out.`,
          sourceId: layer.id,
          path: `${path}.elementIds.${k}`,
        });
        return;
      }
      const a = elementOutsideAreaM2(e, -e.thickness, settings);
      if (a === undefined) {
        diagnostics.push({
          severity: 'warning',
          code: 'lining.element-unsupported',
          message: `Lining layer ${i + 1}: the inside area of a ${ELEMENT_TYPE_NAMES[e.type].toLowerCase()} cannot be worked out (dimensions missing); it is left out.`,
          sourceId: layer.id,
          path: layer.elementIds.length > 0 ? `${path}.elementIds.${k}` : `${path}.elementIds`,
        });
        return;
      }
      area += a;
    });
    const id = `${layer.id}:lining`;
    const inside = `inside area ${fmtSig(area)} m²`;
    const spec = layer.materialSpecId === undefined ? {} : { materialSpecId: layer.materialSpecId };
    let primitive: Primitive;
    let label: string;
    if (layer.kgPerM2 !== undefined) {
      primitive = {
        id: `${id}:lining`,
        kind: 'area',
        params: { areaM2: area, kgPerM2: layer.kgPerM2 },
        qty: 1,
        form: 'plate',
        note: `${inside} × ${fmtSig(layer.kgPerM2)} kg/m²`,
        ...spec,
      };
      label = `Lining ${fmtSig(layer.kgPerM2)} kg/m²`;
    } else if (layer.density !== undefined) {
      const t = layer.thickness!;
      const kgPerM2 = (t / 1000) * layer.density;
      primitive = {
        id: `${id}:lining`,
        kind: 'area',
        params: { areaM2: area, kgPerM2 },
        qty: 1,
        form: 'plate',
        note: `${inside} × ${fmtDim(t)} mm × ρ ${fmtDim(layer.density)}`,
        ...spec,
      };
      label = `Lining ${fmtDim(t)} mm`;
    } else {
      const t = layer.thickness!;
      primitive = {
        id: `${id}:lining`,
        kind: 'volume',
        params: { volumeM3: (area * t) / 1000 },
        qty: 1,
        form: 'plate',
        note: `${inside} × ${fmtDim(t)} mm`,
        ...spec,
      };
      label = `Lining ${fmtDim(t)} mm`;
    }
    const line: LineItem = {
      id,
      source: 'lining',
      sourceId: layer.id,
      label,
      category: 'lining',
      primitives: [primitive],
      flags: {},
    };
    items.push({ line });
  });
  return { items, diagnostics };
};
