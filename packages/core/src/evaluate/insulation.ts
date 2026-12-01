// Insulation builder (docs/KERNEL.md §5, §16.6, ADR-0022, PRD §8.9): one line per insulation layer, its area
// the outside surface of the selected elements offset by the insulation thickness, × (1 + extraPct) for
// nozzles and attachments; mass = area × t × ρ (insulation) + area × cladding kg/m². Areas m², masses kg.
import { fmtDim, fmtSig } from '../geometry/format';
import type { Diagnostic, LineItem } from '../model/lines';
import type { Builder, BuiltItem } from './builders';
import { ELEMENT_TYPE_NAMES, elementOutsideAreaM2 } from './elements';

/** Element types a layer covers when it names no elements: everything but skirts and girth flanges. */
const NOT_BY_DEFAULT = new Set(['skirt', 'girth-flange']);

/**
 * Insulation builder (KERNEL §5): line `<layerId>:insulation`, category `insulation`, with two `area`
 * primitives (`insulation`: t/1000 × ρ kg/m², `cladding`: cladding kg/m²) over the same area. An empty
 * `elementIds` covers every element except skirts and girth flanges. Unknown elements and elements without
 * an area rule are warnings; the rest still counts.
 */
export const insulationBuilder: Builder = ({ equipment, settings }) => {
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : [];
  equipment.insulation.forEach((layer, i) => {
    const path = `insulation.${i}`;
    const ids =
      layer.elementIds.length > 0
        ? layer.elementIds
        : elements.filter((e) => !NOT_BY_DEFAULT.has(e.type)).map((e) => e.id);
    let gross = 0;
    ids.forEach((id, k) => {
      const e = elements.find((x) => x.id === id);
      if (!e) {
        diagnostics.push({
          severity: 'warning',
          code: 'insulation.element-unknown',
          message: `Insulation layer ${i + 1}: element ${id} is not in the body; it is left out.`,
          sourceId: layer.id,
          path: `${path}.elementIds.${k}`,
        });
        return;
      }
      const a = elementOutsideAreaM2(e, layer.thickness, settings);
      if (a === undefined) {
        diagnostics.push({
          severity: 'warning',
          code: 'insulation.element-unsupported',
          message: `Insulation layer ${i + 1}: ${ELEMENT_TYPE_NAMES[e.type]} ${id} has no outside area (no rule or missing dimensions); it is left out.`,
          sourceId: layer.id,
          path: layer.elementIds.length > 0 ? `${path}.elementIds.${k}` : `${path}.elementIds`,
        });
        return;
      }
      gross += a;
    });
    const area = gross * (1 + layer.extraPct);
    const id = `${layer.id}:insulation`;
    const extra = `outside area ${fmtSig(gross)} m² × ${fmtSig(1 + layer.extraPct)}`;
    const line: LineItem = {
      id,
      source: 'insulation',
      sourceId: layer.id,
      label: `Insulation (${layer.kind}) ${fmtDim(layer.thickness)} mm`,
      category: 'insulation',
      primitives: [
        {
          id: `${id}:insulation`,
          kind: 'area',
          params: { areaM2: area, kgPerM2: (layer.thickness / 1000) * layer.density },
          qty: 1,
          note: `${extra}; ${fmtDim(layer.thickness)} mm × ρ ${fmtDim(layer.density)}`,
        },
        {
          id: `${id}:cladding`,
          kind: 'area',
          params: { areaM2: area, kgPerM2: layer.claddingKgPerM2 },
          qty: 1,
        },
      ],
      flags: {},
    };
    items.push({ line });
  });
  return { items, diagnostics };
};
