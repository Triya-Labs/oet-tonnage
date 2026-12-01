// Insulation in the elevation sketch (UI-DESIGN §4 Sketch, ADR-0041): for every insulation layer, each covered
// element's outline is pushed outwards along its normal by the layer's thickness (cumulative over the layers
// on that element) and drawn as a hatched band under the element. A drawing aid only: no weight or area is
// computed here (the kernel's insulation builder does that), and a layer thinner than a minimum drawn
// thickness is drawn at that minimum so it stays visible on a tall vessel.
import type { BodyLayout, InsulationLayer, OutlinePoint } from '@oet/tonnage-core';
import { outlinePath } from './geometry';

/** Smallest drawn band thickness as a fraction of the drawing's larger extent. */
export const MIN_BAND_FRACTION = 0.012;

/** Element types a layer covers when it names no elements (KERNEL §16.6). */
const NOT_BY_DEFAULT = new Set(['skirt', 'girth-flange']);

/**
 * The outline moved outwards by `offset` mm along its normal. The normal at a point is perpendicular to the
 * chord between its neighbours (outwards = right of the direction of increasing z), so heads grow along
 * their dish and not sideways at the apex. Radii never go below the axis.
 */
export function offsetOutline(outline: readonly OutlinePoint[], offset: number): OutlinePoint[] {
  return outline.map((p, i) => {
    const prev = outline[i - 1] ?? p;
    const next = outline[i + 1] ?? p;
    const dr = next.r - prev.r;
    const dz = next.z - prev.z;
    const len = Math.hypot(dr, dz);
    const [nr, nz] = len === 0 ? [1, 0] : [dz / len, -dr / len];
    return { z: p.z + nz * offset, r: Math.max(0, p.r + nr * offset) };
  });
}

export interface InsulationBand {
  layerId: string;
  elementId: string;
  kind: InsulationLayer['kind'];
  /** Thickness of the layer, mm (not the drawn one). */
  thickness: number;
  /** Closed SVG path of the outer edge, mirrored about the axis. */
  d: string;
}

/**
 * The bands to draw, in paint order: outermost first, so a thicker layer never hides an inner one. Skirts and
 * girth flanges are skipped unless a layer names them; unknown ids, invalid elements and zero thickness are
 * skipped silently (the kernel reports them in the table).
 */
export function insulationBands(
  layout: BodyLayout,
  layers: readonly InsulationLayer[],
  orientation: 'vertical' | 'horizontal',
): InsulationBand[] {
  const vertical = orientation === 'vertical';
  const extent = Math.max(layout.max - layout.min, 2 * layout.maxRadius, 1);
  const minDrawn = MIN_BAND_FRACTION * extent;
  const byId = new Map(layout.elements.map((e) => [e.elementId, e]));
  const used = new Map<string, number>(); // element → drawn thickness of the layers placed so far
  const bands: InsulationBand[] = [];
  for (const layer of layers) {
    if (!(layer.thickness > 0)) continue;
    const covered =
      layer.elementIds.length > 0
        ? layer.elementIds
        : layout.elements.filter((e) => !NOT_BY_DEFAULT.has(e.type)).map((e) => e.elementId);
    for (const id of new Set(covered)) {
      const e = byId.get(id);
      if (!e || !e.valid || e.outline.length === 0) continue;
      const outer = (used.get(id) ?? 0) + Math.max(layer.thickness, minDrawn);
      used.set(id, outer);
      bands.push({
        layerId: layer.id,
        elementId: id,
        kind: layer.kind,
        thickness: layer.thickness,
        d: outlinePath(offsetOutline(e.outline, outer), vertical),
      });
    }
  }
  return bands.reverse();
}
