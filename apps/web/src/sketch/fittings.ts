// Nozzles and supports on the elevation sketch (PRD §8.2, UI-DESIGN §4 Sketch, ADR-0033). Schematic marks placed
// from the kernel's `bodyLayout`: a nozzle is a tick of its outside projection (to scale along the tick, a cap
// of about its nominal size) with its mark; a support is a simple symbol at the position its part implies. No
// weight or dimension that matters elsewhere comes from here. World units are mm, the same as `geometry.ts`
// (vertical vessels: x across, y = −z; horizontal: x = z, y across).
import {
  projectionFor,
  type BodyLayout,
  type NozzleRow,
  type ProjectionRow,
  type SupportItem,
} from '@oet/tonnage-core';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface NozzleMark {
  rowId: string;
  mark: string;
  /** Tick from the shell surface to the flange face, with the cap across its end. */
  d: string;
  label: { x: number; y: number; anchor: 'start' | 'middle' | 'end'; text: string };
  /** Direction of the tick (unit vector in sketch coordinates). */
  dir: { x: number; y: number };
  /** End of the tick, where the drafting layer's balloon leader starts. */
  tip: { x: number; y: number };
  /** What the tick and its cap occupy. */
  box: Bounds;
}

export interface SupportMark {
  itemId: string;
  partId: string;
  d: string;
}

export interface Fittings {
  nozzles: NozzleMark[];
  supports: SupportMark[];
  /** Extent of everything drawn (including labels), for fitting the view; undefined when nothing is drawn. */
  bounds: Bounds | undefined;
  /** Label height in mm (a share of the drawing, so labels scale with the sketch). */
  labelSize: number;
}

const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;
/** Projection (mm) drawn when the row has none and the project table is empty. */
export const DEFAULT_TICK_MM = 150;
/** Nominal bore shown by the cap: NPS inches → mm. */
const MM_PER_INCH = 25.4;

/** Outside radius of the layout at axial position `z` (linear along the element outline); undefined outside. */
export function radiusAt(layout: BodyLayout, z: number, elementId?: string): number | undefined {
  const candidates = layout.elements.filter(
    (e) => (elementId === undefined || e.elementId === elementId) && z >= e.start - 1e-6 && z <= e.end + 1e-6,
  );
  for (const e of candidates) {
    const pts = e.outline;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (z >= Math.min(a.z, b.z) - 1e-6 && z <= Math.max(a.z, b.z) + 1e-6) {
        const span = b.z - a.z;
        return span === 0 ? Math.max(a.r, b.r) : a.r + ((z - a.z) / span) * (b.r - a.r);
      }
    }
  }
  return undefined;
}

class Extent {
  b: Bounds | undefined;
  add(x: number, y: number): void {
    this.b = this.b
      ? {
          minX: Math.min(this.b.minX, x),
          minY: Math.min(this.b.minY, y),
          maxX: Math.max(this.b.maxX, x),
          maxY: Math.max(this.b.maxY, y),
        }
      : { minX: x, minY: y, maxX: x, maxY: y };
  }
}

const poly = (pts: readonly [number, number][], close = false): string =>
  `M${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join(' L')}${close ? ' Z' : ''}`;

export interface FittingsInput {
  nozzles: readonly NozzleRow[];
  supports: readonly SupportItem[];
  projectionTable: readonly ProjectionRow[];
  /** Element a nozzle without `elementId` sits on (the first shell). */
  defaultElementId?: string | undefined;
}

export function sketchFittings(layout: BodyLayout, input: FittingsInput): Fittings {
  const vertical = layout.orientation === 'vertical';
  const R = layout.maxRadius;
  const length = layout.max - layout.min;
  const labelSize = Math.max(length, 2 * R, 1) * 0.035;
  const ext = new Extent();
  // Sketch coordinates of (axial z, radial offset s): vertical → (s, −z); horizontal → (z, s).
  const at = (z: number, s: number): [number, number] => (vertical ? [s, -z] : [z, s]);

  const nozzles: NozzleMark[] = [];
  input.nozzles.forEach((row, i) => {
    const host =
      layout.elements.find((e) => e.elementId === (row.elementId ?? input.defaultElementId)) ??
      layout.elements.find((e) => e.type === 'shell');
    const z = row.elevation ?? (host ? (host.start + host.end) / 2 : undefined);
    if (z === undefined || z < layout.min - 1e-6 || z > layout.max + 1e-6) return;
    const r =
      radiusAt(layout, z, row.elevation === undefined ? host?.elementId : undefined) ?? radiusAt(layout, z);
    if (r === undefined) return;
    const L =
      row.projection ?? projectionFor(input.projectionTable as ProjectionRow[], row.nps) ?? DEFAULT_TICK_MM;
    const capHalf = row.nps * MM_PER_INCH * 0.75;

    // Direction: axial on a head apex, else to the side the orientation gives (default: alternate sides).
    const theta =
      ((row.orientationDeg ?? (i % 2 === 0 ? (vertical ? 90 : 0) : vertical ? 270 : 180)) * Math.PI) / 180;
    const apex = r < 0.03 * R && (z >= layout.max - 1e-6 || z <= layout.min + 1e-6);
    let dir: { x: number; y: number };
    let origin: [number, number];
    if (apex) {
      const high = z >= layout.max - 1e-6;
      dir = vertical ? { x: 0, y: high ? -1 : 1 } : { x: high ? 1 : -1, y: 0 };
      origin = at(z, 0);
    } else if (vertical) {
      const side = Math.sin(theta) >= -1e-9 ? 1 : -1;
      dir = { x: side, y: 0 };
      origin = at(z, side * r);
    } else {
      const top = Math.cos(theta) >= -1e-9;
      dir = { x: 0, y: top ? -1 : 1 };
      origin = at(z, (top ? -1 : 1) * r);
    }
    const tip: [number, number] = [origin[0] + dir.x * L, origin[1] + dir.y * L];
    const cap = [-dir.y * capHalf, dir.x * capHalf];
    const d = [
      poly([origin, tip]),
      poly([
        [tip[0] - cap[0]!, tip[1] - cap[1]!],
        [tip[0] + cap[0]!, tip[1] + cap[1]!],
      ]),
    ].join(' ');
    const gap = labelSize * 0.4;
    const label =
      Math.abs(dir.x) > 0
        ? {
            x: tip[0] + dir.x * gap,
            y: tip[1] + labelSize * 0.35,
            anchor: dir.x > 0 ? ('start' as const) : ('end' as const),
          }
        : {
            x: tip[0],
            y: tip[1] + dir.y * (gap + (dir.y > 0 ? labelSize * 0.8 : 0)),
            anchor: 'middle' as const,
          };
    nozzles.push({
      rowId: row.id,
      mark: row.mark,
      d,
      label: { ...label, x: r1(label.x), y: r1(label.y), text: row.mark },
      dir,
      tip: { x: r1(tip[0]), y: r1(tip[1]) },
      box: {
        minX: Math.min(origin[0], tip[0] - cap[0]!, tip[0] + cap[0]!),
        minY: Math.min(origin[1], tip[1] - cap[1]!, tip[1] + cap[1]!),
        maxX: Math.max(origin[0], tip[0] - cap[0]!, tip[0] + cap[0]!),
        maxY: Math.max(origin[1], tip[1] - cap[1]!, tip[1] + cap[1]!),
      },
    });
    // The balloon is placed by the drafting layer (draft.ts), which grows the view for it.
    ext.add(tip[0] - cap[0]!, tip[1] - cap[1]!);
    ext.add(tip[0] + cap[0]!, tip[1] + cap[1]!);
  });

  const supports: SupportMark[] = [];
  const tl = layout.tangentLines;
  const tl0 = tl[0] ?? layout.min;
  const tl1 = tl[tl.length - 1] ?? layout.max;
  const num = (s: SupportItem, name: string, fallback: number): number =>
    s.part.inputValues?.[name] ?? fallback;
  for (const s of input.supports) {
    const id = s.part.partId;
    const shapes: string[] = [];
    if (id === 'builtin.saddle-set' && !vertical) {
      const n = Math.max(1, Math.min(6, Math.round(num(s, 'n_saddles', 2))));
      const span = tl1 - tl0;
      const zs =
        s.part.elevation !== undefined
          ? n === 1
            ? [s.part.elevation]
            : [s.part.elevation, tl0 + tl1 - s.part.elevation]
          : n === 1
            ? [(tl0 + tl1) / 2]
            : Array.from({ length: n }, (_, k) => tl0 + span * (0.2 + (0.6 * k) / (n - 1)));
      for (const z of zs) {
        const top = radiusAt(layout, z) ?? R;
        const h = 0.35 * R;
        shapes.push(
          poly(
            [
              [z - 0.2 * R, top * 0.97],
              [z + 0.2 * R, top * 0.97],
              [z + 0.3 * R, top + h],
              [z - 0.3 * R, top + h],
            ],
            true,
          ),
        );
        ext.add(z - 0.3 * R, top + h);
        ext.add(z + 0.3 * R, top + h);
      }
    } else if (id === 'builtin.leg-set' && vertical) {
      const Ll = num(s, 'L_leg', 1500);
      const top = tl0;
      const r = radiusAt(layout, top) ?? R;
      for (const side of [-1, 1]) {
        const x = side * r * 0.9;
        shapes.push(
          poly([
            [x, -top],
            [x, -(top - Ll)],
          ]),
        );
        shapes.push(
          poly([
            [x - 0.12 * R, -(top - Ll)],
            [x + 0.12 * R, -(top - Ll)],
          ]),
        );
        ext.add(x - 0.12 * R, -(top - Ll));
        ext.add(x + 0.12 * R, -(top - Ll) + 0.05 * R);
      }
    } else if (
      (id === 'builtin.skirt-base' || id === 'builtin.base-ring' || id === 'builtin.anchor-chairs') &&
      vertical
    ) {
      const z = layout.min;
      const r = radiusAt(layout, z + 1) ?? R;
      if (id !== 'builtin.anchor-chairs') {
        shapes.push(
          poly(
            [
              [-1.15 * r, -z],
              [1.15 * r, -z],
              [1.15 * r, -z + 0.05 * r],
              [-1.15 * r, -z + 0.05 * r],
            ],
            true,
          ),
        );
        ext.add(-1.15 * r, -z + 0.05 * r);
        ext.add(1.15 * r, -z + 0.05 * r);
      }
      // A skirt base of type 1 is the ring alone.
      if (id === 'builtin.anchor-chairs' || (id === 'builtin.skirt-base' && num(s, 'type', 3) > 1)) {
        for (const side of [-1, 1]) {
          const x = side * r;
          shapes.push(
            poly(
              [
                [x, -(z + 0.3 * r)],
                [x + side * 0.14 * r, -(z + 0.3 * r)],
                [x + side * 0.14 * r, -z],
                [x, -z],
              ],
              true,
            ),
          );
          ext.add(x + side * 0.14 * r, -z);
        }
      }
    } else if (id === 'builtin.support-lugs' && vertical) {
      const z = s.part.elevation ?? tl0 + 0.15 * (tl1 - tl0);
      const r = radiusAt(layout, z) ?? R;
      for (const side of [-1, 1]) {
        const x = side * r;
        shapes.push(
          poly(
            [
              [x, -z],
              [x + side * 0.16 * r, -z],
              [x + side * 0.16 * r, -z + 0.08 * r],
              [x, -z + 0.22 * r],
            ],
            true,
          ),
        );
        ext.add(x + side * 0.16 * r, -z + 0.22 * r);
      }
    } else if (id === 'builtin.ring-girder' && vertical) {
      // Drawn to its entered size (ADR-0107): b beyond the shell, h + 2·t_r deep, from its elevation up.
      const z = s.part.elevation ?? tl0 + 0.15 * (tl1 - tl0);
      const r = radiusAt(layout, z) ?? R;
      const b = num(s, 'b', 250);
      const depth = num(s, 'h', 300) + 2 * num(s, 't_r', 20);
      for (const side of [-1, 1]) {
        const x = side * r;
        shapes.push(
          poly(
            [
              [x, -z],
              [x + side * b, -z],
              [x + side * b, -(z + depth)],
              [x, -(z + depth)],
            ],
            true,
          ),
        );
        ext.add(x + side * b, -z);
        ext.add(x + side * b, -(z + depth));
      }
    }
    if (shapes.length > 0) supports.push({ itemId: s.id, partId: id, d: shapes.join(' ') });
  }

  return { nozzles, supports, bounds: ext.b, labelSize };
}
