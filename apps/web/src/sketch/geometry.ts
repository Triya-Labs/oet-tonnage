// Sketch geometry (ARCHITECTURE §5 sketch/, UI-DESIGN §4 Sketch, ADR-0032): the kernel's `bodyLayout` → SVG
// coordinates. World units are mm, so the drawing is to scale; the SVG viewBox fits it to the panel. Vertical
// vessels have their axis up the page (y = −z), horizontal ones along it (x = z). No geometry is computed
// here beyond mirroring the kernel's outline about the axis.
import type { BodyLayout, ElementType, OutlinePoint } from '@oet/tonnage-core';

export interface SketchShape {
  elementId: string;
  index: number;
  type: ElementType;
  /** Closed SVG path of the outside outline, mirrored about the axis. */
  d: string;
  /** Skirts are supports (drawn differently); everything else is the pressure envelope. */
  role: 'pressure' | 'support';
  valid: boolean;
}

export interface SketchLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SketchGeometry {
  /** `minX minY width height`, mm. */
  viewBox: string;
  shapes: SketchShape[];
  /** Tangent lines across the vessel, a little wider than its largest radius. */
  tangentLines: SketchLine[];
  /** Centre line along the whole stack. */
  axis: SketchLine;
  /** TL–TL (first to last tangent line) and overall extent, mm; TL–TL undefined with fewer than two TLs. */
  tlToTl: number | undefined;
  overall: number;
  /** Cell size of the insulation hatch pattern, mm (a fixed fraction of the drawing). */
  hatchSize: number;
}

const r1 = (v: number): number => Math.round(v * 10) / 10 + 0; // + 0 turns −0 into 0

function point(p: OutlinePoint, side: 1 | -1, vertical: boolean): string {
  const [x, y] = vertical ? [side * p.r, -p.z] : [p.z, -side * p.r];
  return `${r1(x)} ${r1(y)}`;
}

/** Outline → closed path: one side along z, back along the mirrored side. */
export function outlinePath(outline: readonly OutlinePoint[], vertical: boolean): string {
  if (outline.length === 0) return '';
  const there = outline.map((p) => point(p, 1, vertical));
  const back = [...outline].reverse().map((p) => point(p, -1, vertical));
  return `M${[...there, ...back].join(' L')} Z`;
}

/** Margin around the drawing as a fraction of its larger extent. */
export const SKETCH_MARGIN = 0.06;
/** Tangent lines reach this far beyond the largest radius, as a fraction of it. */
export const TL_OVERHANG = 0.25;

/** Extent of marks drawn outside the body (nozzles, supports): the view grows to hold them. */
export interface ExtraBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function sketchGeometry(layout: BodyLayout, extra?: ExtraBounds): SketchGeometry {
  const vertical = layout.orientation === 'vertical';
  const R = layout.maxRadius;
  const shapes: SketchShape[] = layout.elements.map((l) => ({
    elementId: l.elementId,
    index: l.index,
    type: l.type,
    d: outlinePath(l.outline, vertical),
    role: l.type === 'skirt' ? 'support' : 'pressure',
    valid: l.valid,
  }));
  const across = (z: number, half: number): SketchLine =>
    vertical
      ? { x1: r1(-half), y1: r1(-z), x2: r1(half), y2: r1(-z) }
      : { x1: r1(z), y1: r1(-half), x2: r1(z), y2: r1(half) };
  const along = (za: number, zb: number): SketchLine =>
    vertical ? { x1: 0, y1: r1(-za), x2: 0, y2: r1(-zb) } : { x1: r1(za), y1: 0, x2: r1(zb), y2: 0 };
  const tlHalf = R * (1 + TL_OVERHANG);
  const length = layout.max - layout.min;
  const width = 2 * tlHalf;
  const m = SKETCH_MARGIN * Math.max(length, width, 1);
  const base = vertical
    ? { minX: -tlHalf - m, minY: -layout.max - m, maxX: tlHalf + m, maxY: -layout.min + m }
    : { minX: layout.min - m, minY: -tlHalf - m, maxX: layout.max + m, maxY: tlHalf + m };
  // Marks outside the body grow the view (never shrink it); the margin keeps them off the border.
  const box = extra
    ? {
        minX: Math.min(base.minX, extra.minX - m),
        minY: Math.min(base.minY, extra.minY - m),
        maxX: Math.max(base.maxX, extra.maxX + m),
        maxY: Math.max(base.maxY, extra.maxY + m),
      }
    : base;
  const viewBox = [box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY];
  const tls = layout.tangentLines;
  return {
    viewBox: viewBox.map(r1).join(' '),
    shapes,
    tangentLines: tls.map((z) => across(z, tlHalf)),
    axis: along(layout.min - m / 2, layout.max + m / 2),
    tlToTl: tls.length >= 2 ? tls[tls.length - 1]! - tls[0]! : undefined,
    overall: length,
    hatchSize: r1(Math.max(length, width, 1) * 0.02),
  };
}
