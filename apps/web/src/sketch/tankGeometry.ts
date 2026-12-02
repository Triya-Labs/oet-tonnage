// Tank elevation sketch → SVG (ARCHITECTURE §5 sketch/, UI-DESIGN §4 Sketch, ADR-0072). The kernel's `tankSketch`
// gives every position in mm; this file mirrors it about the axis (y = −z) and adds the glyph sizes of marks that
// have no drawn size of their own (curb angle, wind girder, cage). Nothing is weighed here.
import {
  tankCourseLineId,
  tankWindGirderLineId,
  type TankSketchData,
  type TankSketchPoint,
} from '@oet/tonnage-core';

const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;
const pt = (x: number, y: number): string => `${r1(x)} ${r1(y)}`;

/** Closed rectangle x0…x1 × z0…z1 (z up) as an SVG path. */
function rect(x0: number, x1: number, z0: number, z1: number): string {
  return `M${pt(x0, -z1)} L${pt(x1, -z1)} L${pt(x1, -z0)} L${pt(x0, -z0)} Z`;
}

/** Roof profile (edge → apex) mirrored about the axis into one closed path over the shell top. */
export function roofPath(profile: readonly TankSketchPoint[]): string {
  if (profile.length === 0) return '';
  const right = profile.map((p) => pt(p.r, -p.z));
  const left = [...profile].reverse().map((p) => pt(-p.r, -p.z));
  return `M${[...right, ...left].join(' L')} Z`;
}

export interface TankSketchShape {
  /** Id the table row carries: the kernel line id (`<eq>:course:<i>`, `<eq>:wind-girder:<i>`, `<eq>:stairs`). */
  id: string;
  kind: 'course' | 'bottom' | 'roof' | 'curb-angle' | 'wind-girder' | 'stairs' | 'ladder' | 'cage';
  d: string;
  /** Index (course, girder) for titles. */
  index?: number;
  /** Drawn as a stand-in: an input is missing, or the mark has no entered size. */
  schematic: boolean;
}

export interface TankSketchView {
  /** `minX minY width height`, mm. */
  viewBox: string;
  shapes: TankSketchShape[];
  /** Centre line. */
  axis: { x1: number; y1: number; x2: number; y2: number };
  /** Datum line at the top of the bottom plate (z = 0). */
  datum: { x1: number; y1: number; x2: number; y2: number };
  /** Hatch cell of the bottom plate, mm. */
  glyph: number;
}

/**
 * SVG shapes and view box for a tank elevation. The drawing is to scale in mm (`tankSketch` radii and elevations);
 * mark glyphs (curb angle leg, wind girder projection, ladder width) are a fixed fraction of the drawing size,
 * because their sections are only designations, and are flagged `schematic`.
 */
export function tankSketchView(equipmentId: string, s: TankSketchData): TankSketchView {
  const g = Math.max(40, 0.018 * Math.max(s.overallHeightMm, 2 * s.maxRadiusMm));
  const shapes: TankSketchShape[] = [];
  for (const c of s.courses)
    shapes.push({
      id: tankCourseLineId(equipmentId, c.index),
      kind: 'course',
      index: c.index,
      d: rect(-c.outerRadiusMm, c.outerRadiusMm, c.bottomMm, c.topMm),
      schematic: false,
    });
  const bt = s.bottom;
  shapes.push({
    id: `${equipmentId}:bottom`,
    kind: 'bottom',
    d: rect(-bt.radiusMm, bt.radiusMm, -bt.sketchThicknessMm, 0),
    schematic: false,
  });
  if (bt.annular)
    for (const side of [1, -1] as const)
      shapes.push({
        id: `${equipmentId}:bottom`,
        kind: 'bottom',
        d: rect(
          Math.min(side * bt.radiusMm, side * (bt.radiusMm - bt.annular.widthMm)),
          Math.max(side * bt.radiusMm, side * (bt.radiusMm - bt.annular.widthMm)),
          -bt.annular.thicknessMm,
          0,
        ),
        schematic: false,
      });
  shapes.push({
    id: `${equipmentId}:roof`,
    kind: 'roof',
    d: roofPath(s.roof.profile),
    schematic: s.roof.schematic,
  });
  if (s.curbAngle) {
    const { zMm, outerRadiusMm: R } = s.curbAngle;
    for (const side of [1, -1] as const)
      shapes.push({
        id: `${equipmentId}:curb-angle`,
        kind: 'curb-angle',
        d: rect(Math.min(side * R, side * (R + g)), Math.max(side * R, side * (R + g)), zMm - 0.35 * g, zMm),
        schematic: true,
      });
  }
  for (const w of s.windGirders)
    for (const side of [1, -1] as const)
      shapes.push({
        id: tankWindGirderLineId(equipmentId, w.index),
        kind: 'wind-girder',
        index: w.index,
        d: rect(
          Math.min(side * w.outerRadiusMm, side * (w.outerRadiusMm + 1.5 * g)),
          Math.max(side * w.outerRadiusMm, side * (w.outerRadiusMm + 1.5 * g)),
          w.zMm - 0.3 * g,
          w.zMm + 0.3 * g,
        ),
        schematic: true,
      });
  if (s.stairs) {
    const st = s.stairs;
    const id = `${equipmentId}:stairs`;
    if (st.type === 'spiral' && st.schematic) {
      // Turns unknown (no rise/tread rule loaded): a straight stand-in up the right side.
      shapes.push({
        id,
        kind: 'stairs',
        d: `M${pt(st.radiusMm, 0)} L${pt(st.radiusMm, -st.heightMm)}`,
        schematic: true,
      });
    } else if (st.type === 'spiral') {
      const n = Math.max(24, Math.ceil(st.turns * 48));
      const pts = Array.from({ length: n + 1 }, (_, i) => {
        const f = i / n;
        // Centred on the front face (phase 0 = facing the viewer), so a short stairway reads as a diagonal.
        return pt(st.radiusMm * Math.sin(2 * Math.PI * st.turns * (f - 0.5)), -st.heightMm * f);
      });
      shapes.push({ id, kind: 'stairs', d: `M${pts.join(' L')}`, schematic: false });
    } else {
      const x = st.radiusMm;
      shapes.push({
        id,
        kind: 'ladder',
        d: `M${pt(x - 0.3 * g, 0)} L${pt(x - 0.3 * g, -st.heightMm)} M${pt(x + 0.3 * g, 0)} L${pt(x + 0.3 * g, -st.heightMm)}`,
        schematic: false,
      });
      shapes.push({
        id,
        kind: 'cage',
        d: rect(x - 0.7 * g, x + 0.7 * g, 0, st.heightMm),
        schematic: true,
      });
    }
  }
  const halfW = s.maxRadiusMm + 1.5 * g;
  const top = s.overallHeightMm;
  const bottom = -Math.max(s.bottom.sketchThicknessMm, s.bottom.annular?.thicknessMm ?? 0);
  const m = 0.06 * Math.max(top - bottom, 2 * halfW);
  const box = [-halfW - m, -top - m, 2 * (halfW + m), top - bottom + 2 * m];
  return {
    viewBox: box.map(r1).join(' '),
    shapes,
    axis: { x1: 0, y1: r1(-top - m / 2), x2: 0, y2: r1(-bottom + m / 2) },
    datum: { x1: r1(-halfW), y1: 0, x2: r1(halfW), y2: 0 },
    glyph: r1(g),
  };
}
