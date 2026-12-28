// Insulation builder (docs/KERNEL.md §5, §16.6, ADR-0022, PRD §8.9): one line per insulation layer, its area
// the outside surface of the selected elements offset by the insulation thickness, × (1 + extraPct) for
// nozzles and attachments; mass = area × t × ρ (insulation) + area × cladding kg/m². Areas m², masses kg.
import { fmtDim, fmtSig } from '../geometry/format';
import type { InsulationLayer, TankBody } from '../model/equipment';
import type { Diagnostic, LineItem } from '../model/lines';
import type { Builder, BuiltItem } from './builders';
import { ELEMENT_TYPE_NAMES, elementOutsideAreaM2 } from './elements';
import { DEFAULT_TANK_SURFACES, tankInsulationAreas, tankLayerCovers } from './tank/hosting';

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
    if (body.kind === 'tank') {
      const out = tankLayerItem(body, layer, i);
      if (out.item) items.push(out.item);
      diagnostics.push(...out.diagnostics);
      return;
    }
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
          message: `Insulation layer ${i + 1}: an element it covered is no longer there; it is left out.`,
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
          message: `Insulation layer ${i + 1}: the outside area of a ${ELEMENT_TYPE_NAMES[e.type].toLowerCase()} cannot be worked out (dimensions missing); it is left out.`,
          sourceId: layer.id,
          path: layer.elementIds.length > 0 ? `${path}.elementIds.${k}` : `${path}.elementIds`,
        });
        return;
      }
      gross += a;
    });
    items.push({ line: layerLine(layer, gross, `outside area ${fmtSig(gross)} m²`) });
  });
  return { items, diagnostics };
};

/**
 * The insulation line of one layer over a gross area (KERNEL §5): `:insulation` area × (1 + extraPct) at
 * t/1000 × ρ kg/m², `:cladding` the same area at the cladding kg/m². `what` leads the note (the gross area's basis).
 */
function layerLine(layer: InsulationLayer, gross: number, what: string): LineItem {
  const area = gross * (1 + layer.extraPct);
  const id = `${layer.id}:insulation`;
  return {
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
        note: `${what} × ${fmtSig(1 + layer.extraPct)}; ${fmtDim(layer.thickness)} mm × ρ ${fmtDim(layer.density)}`,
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
}

/**
 * A tank insulation layer (KERNEL §7.10, ADR-0076): the gross area is the shell and/or roof of
 * `tankInsulationAreas`, as `layer.tankSurfaces` (?? both) selects. Element ids do not apply to a tank (one
 * `insulation.element-unknown` warning); a roof without an area is `insulation.tank-roof-unsupported` (the shell
 * still counts).
 */
function tankLayerItem(
  body: TankBody,
  layer: InsulationLayer,
  i: number,
): { item?: BuiltItem; diagnostics: Diagnostic[] } {
  const path = `insulation.${i}`;
  const diagnostics: Diagnostic[] = [];
  if (layer.elementIds.length > 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'insulation.element-unknown',
      message: `Insulation layer ${i + 1}: a tank body has no elements; the layer covers the tank ${(layer.tankSurfaces ?? DEFAULT_TANK_SURFACES).join(' and ') || 'surfaces it names'} instead.`,
      sourceId: layer.id,
      path: `${path}.elementIds`,
    });
  }
  const a = tankInsulationAreas(body, layer.thickness);
  let gross = 0;
  const notes: string[] = [];
  if (tankLayerCovers(layer, 'shell')) {
    gross += a.shellM2;
    notes.push(a.shellNote);
  }
  if (tankLayerCovers(layer, 'roof')) {
    if (a.roofM2 !== undefined) {
      gross += a.roofM2;
      notes.push(a.roofNote!);
    } else {
      for (const d of a.diagnostics)
        diagnostics.push({ ...d, sourceId: layer.id, path: `${path}.tankSurfaces` });
    }
  }
  const what = notes.length > 0 ? notes.join('; ') : 'no tank surface';
  return { item: { line: layerLine(layer, gross, what) }, diagnostics };
}
