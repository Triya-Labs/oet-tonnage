// Tank elevation in the PDF (PRD §8.2, §19, ADR-0072, ADR-0079): the kernel's `tankSketch` geometry, turned into
// shapes by the same `tankSketchView` the live panel draws, and drawn here as vector paths with jsPDF. The figure is
// to scale in mm; marks with no entered size (curb angle, wind girder, cage) and stand-ins for missing inputs are
// dashed. Layout only: nothing is computed or weighed here.
import { type TankSketchData } from '@oet/tonnage-core';
import type { jsPDF } from 'jspdf';
import { tankSketchView, type TankSketchShape } from '../../sketch/tankGeometry';
import { DRAFTING, LINE, type Rgb } from '../theme';

export interface SketchBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Point = [number, number];

/** Subpaths of an `M x y L x y … Z` path string (the only commands `tankSketchView` writes). */
export function parsePath(d: string): { points: Point[]; closed: boolean }[] {
  const out: { points: Point[]; closed: boolean }[] = [];
  for (const m of d.matchAll(/([MLZ])\s*(-?[\d.]+(?:e-?\d+)?)?\s*(-?[\d.]+(?:e-?\d+)?)?/g)) {
    const cmd = m[1];
    if (cmd === 'Z') {
      const last = out[out.length - 1];
      if (last) last.closed = true;
      continue;
    }
    const pt: Point = [Number(m[2]), Number(m[3])];
    if (cmd === 'M') out.push({ points: [pt], closed: false });
    else out[out.length - 1]?.points.push(pt);
  }
  return out;
}

/**
 * Height of the box the elevation needs at `width` mm on the page: the drawing's aspect ratio, kept between `min`
 * and `max` so a squat tank is not a thin strip and a tall one does not take the page.
 */
export function tankSketchBoxHeight(
  equipmentId: string,
  sketch: TankSketchData,
  width: number,
  { min = 50, max = 100 }: { min?: number; max?: number } = {},
): number {
  const [, , vw, vh] = tankSketchView(equipmentId, sketch).viewBox.split(' ').map(Number) as [
    number,
    number,
    number,
    number,
  ];
  return Math.min(max, Math.max(min, (width * vh) / vw));
}

const INK = DRAFTING.ink;
const MUTED = DRAFTING.faint;
// Paper tints of the Drafting sheet (ADR-0102): linework in ink, fills as light, warm greys.
const FILL: Record<TankSketchShape['kind'], Rgb | undefined> = {
  course: [236, 238, 233],
  bottom: [204, 208, 199],
  roof: [226, 229, 222],
  'curb-angle': DRAFTING.ruleStrong,
  'wind-girder': DRAFTING.ruleStrong,
  stairs: undefined,
  ladder: undefined,
  cage: undefined,
};

/**
 * Draw the elevation into `box` (mm on the page), scaled to fit and centred, with the axis and the datum at the
 * top of the bottom plate. Returns the page scale (mm on paper per mm of tank) so a caller can print it.
 */
export function drawTankSketch(
  doc: jsPDF,
  box: SketchBox,
  equipmentId: string,
  sketch: TankSketchData,
): number {
  const view = tankSketchView(equipmentId, sketch);
  const [vx, vy, vw, vh] = view.viewBox.split(' ').map(Number) as [number, number, number, number];
  const scale = Math.min(box.width / vw, box.height / vh);
  const ox = box.x + (box.width - vw * scale) / 2 - vx * scale;
  const oy = box.y + (box.height - vh * scale) / 2 - vy * scale;
  const at = ([x, y]: Point): Point => [ox + x * scale, oy + y * scale];

  const line = (a: Point, b: Point): void => {
    const [x1, y1] = at(a);
    const [x2, y2] = at(b);
    doc.line(x1, y1, x2, y2);
  };

  doc.saveGraphicsState();
  doc.setLineJoin('miter');
  // Axis (dash-dot feel as long dashes) and the datum at the top of the bottom plate.
  doc.setDrawColor(...MUTED);
  doc.setLineWidth(0.15);
  doc.setLineDashPattern([3, 1, 0.6, 1], 0);
  line([view.axis.x1, view.axis.y1], [view.axis.x2, view.axis.y2]);
  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.2);
  line([view.datum.x1, view.datum.y1], [view.datum.x2, view.datum.y2]);

  for (const shape of view.shapes) {
    const fill = FILL[shape.kind];
    doc.setDrawColor(...INK);
    doc.setLineWidth(shape.kind === 'stairs' || shape.kind === 'ladder' ? 0.3 : 0.2);
    if (fill) doc.setFillColor(...fill);
    doc.setLineDashPattern(
      shape.schematic && shape.kind !== 'roof' ? [1.2, 0.8] : shape.schematic ? [1.6, 1] : [],
      0,
    );
    for (const sub of parsePath(shape.d)) {
      const pts = sub.points.map(at);
      if (pts.length < 2) continue;
      const [first, ...rest] = pts as [Point, ...Point[]];
      // jsPDF `lines` takes relative vectors from the start point.
      const rel: [number, number][] = [];
      let prev = first;
      for (const p of rest) {
        rel.push([p[0] - prev[0], p[1] - prev[1]]);
        prev = p;
      }
      // A closed shape with a fill takes it unless it is a flagged stand-in (outline only).
      const style = sub.closed && fill && !shape.schematic ? 'FD' : 'S';
      doc.lines(rel, first[0], first[1], [1, 1], style, sub.closed);
    }
  }
  doc.restoreGraphicsState();
  return scale;
}

/** Height of the title strip under a framed sketch, mm. */
export const SKETCH_STRIP = 6;

/**
 * The drafting frame around a sketch (ADR-0100, ADR-0102): a faint 5 mm grid, a 1.5 px ink outline and, under the
 * drawing, a title strip with the view name, the tag and the scale note (`NTS`: not to scale on the sheet).
 * Returns the box left for the drawing (the frame minus the strip).
 */
export function drawSketchFrame(
  doc: jsPDF,
  frame: SketchBox,
  strip: { view: string; tag: string; scale: string },
  fonts: { sans: string; mono: string },
): SketchBox {
  const drawing = { x: frame.x, y: frame.y, width: frame.width, height: frame.height - SKETCH_STRIP };
  doc.saveGraphicsState();
  doc.setDrawColor(...DRAFTING.grid);
  doc.setLineWidth(LINE.hair);
  for (let x = frame.x + 5; x < frame.x + frame.width; x += 5)
    doc.line(x, drawing.y, x, drawing.y + drawing.height);
  for (let y = drawing.y + 5; y < drawing.y + drawing.height; y += 5)
    doc.line(frame.x, y, frame.x + frame.width, y);
  doc.setDrawColor(...INK);
  doc.setLineWidth(LINE.frame);
  doc.rect(frame.x, frame.y, frame.width, frame.height);
  const sy = drawing.y + drawing.height;
  doc.line(frame.x, sy, frame.x + frame.width, sy);
  const cellW = 26;
  const xs = [frame.x + frame.width - 2 * cellW, frame.x + frame.width - cellW];
  doc.setDrawColor(...DRAFTING.ruleStrong);
  doc.setLineWidth(LINE.head);
  for (const x of xs) doc.line(x, sy, x, sy + SKETCH_STRIP);
  doc.setTextColor(...INK);
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(6.5);
  doc.text(strip.view.toUpperCase(), frame.x + 2, sy + 4, { charSpace: 0.25 });
  doc.setFont(fonts.mono, 'normal');
  doc.setFontSize(6.5);
  doc.text(strip.tag, xs[0]! + cellW / 2, sy + 4, { align: 'center' });
  doc.text(strip.scale, xs[1]! + cellW / 2, sy + 4, { align: 'center' });
  doc.restoreGraphicsState();
  return drawing;
}
