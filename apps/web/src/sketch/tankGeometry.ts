// Tank elevation sketch → SVG (ARCHITECTURE §5 sketch/, UI-DESIGN §4 Sketch, ADR-0072). The kernel's `tankSketch`
// gives every position in mm; this file mirrors it about the axis (y = −z) and adds the glyph sizes of marks that
// have no drawn size of their own (curb angle, wind girder, cage). Nothing is weighed here.
import {
  tankCourseLineId,
  tankRoofLineId,
  tankWindGirderLineId,
  type TankRoofPlan,
  type TankSketchData,
  type TankSketchPoint,
} from '@oet/tonnage-core';
import {
  DIM_OFFSET,
  DIM_STEP,
  cgMark,
  dimBounds,
  hDim,
  union,
  vDim,
  type CgMark,
  type DimKind,
  type Dimension,
} from './draft';
import type { Bounds } from './fittings';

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
export function tankSketchView(
  equipmentId: string,
  s: TankSketchData,
  /** Extent of the drafting layer (dimension lines), which the view grows to hold. */
  extra?: Bounds,
): TankSketchView {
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
  const base = { minX: -halfW - m, minY: -top - m, maxX: halfW + m, maxY: -bottom + m };
  const grown = extra
    ? {
        minX: Math.min(base.minX, extra.minX - m),
        minY: Math.min(base.minY, extra.minY - m),
        maxX: Math.max(base.maxX, extra.maxX + m),
        maxY: Math.max(base.maxY, extra.maxY + m),
      }
    : base;
  const box = [grown.minX, grown.minY, grown.maxX - grown.minX, grown.maxY - grown.minY];
  return {
    viewBox: box.map(r1).join(' '),
    shapes,
    axis: { x1: 0, y1: r1(-top - m / 2), x2: 0, y2: r1(-bottom + m / 2) },
    datum: { x1: r1(-halfW), y1: 0, x2: r1(halfW), y2: 0 },
    glyph: r1(g),
  };
}

export interface TankDraft {
  dims: Dimension[];
  /** Label size, mm: a share of the drawing, as for vessels. */
  labelSize: number;
  /** Everything of the drafting layer; the view grows to hold it. */
  bounds: Bounds;
  /** The CG symbol, when the kernel gives a CG. */
  cg: CgMark | undefined;
}

/**
 * Dimensions of a tank elevation (ADR-0104): shell height and overall height on the left (the stairway is on the
 * right), the inside diameter below the bottom plate. Positions are the kernel's `tankSketch` values.
 */
export function tankDraft(
  s: TankSketchData,
  idMm: number,
  text: (kind: DimKind, valueMm: number) => string,
  cg?: { axialMm: number; acrossMm?: number | undefined } | undefined,
): TankDraft {
  const ls = Math.max(s.overallHeightMm, 2 * s.maxRadiusMm, 1) * 0.035;
  const g = Math.max(40, 0.018 * Math.max(s.overallHeightMm, 2 * s.maxRadiusMm));
  const halfW = s.maxRadiusMm + 1.5 * g;
  const bottom = Math.max(s.bottom.sketchThicknessMm, s.bottom.annular?.thicknessMm ?? 0);
  const off = DIM_OFFSET * ls;
  const step = DIM_STEP * ls;
  const dims: Dimension[] = [
    vDim(
      'shell',
      s.shellHeightMm,
      text('shell', s.shellHeightMm),
      -s.shellHeightMm,
      0,
      -halfW - off,
      [-halfW, -halfW],
      ls,
    ),
    vDim(
      'overall',
      s.overallHeightMm,
      text('overall', s.overallHeightMm),
      -s.overallHeightMm,
      0,
      -halfW - off - step,
      [-halfW, -halfW],
      ls,
    ),
  ];
  if (idMm > 0)
    dims.push(hDim('diameter', idMm, text('diameter', idMm), -idMm / 2, idMm / 2, bottom + off, [0, 0], ls));
  // The kernel's CG (ADR-0111): the quartered circle at its height, x across the axis (y = −z).
  const mark =
    cg && Number.isFinite(cg.axialMm) ? cgMark(cg.acrossMm ?? 0, -cg.axialMm, 0.6 * ls) : undefined;
  const bounds = union([
    { minX: -halfW, minY: -s.overallHeightMm, maxX: halfW, maxY: bottom },
    ...dims.map((d) => d.box),
    ...dims.map(dimBounds),
    ...(mark ? [mark.box] : []),
  ])!;
  return { dims, labelSize: ls, bounds, cg: mark };
}

export interface TankRoofPlanShape {
  /** Id the table row carries: `<eq>:roof` (edge), `<eq>:roof:rafters|girders|columns` (the kernel line ids). */
  id: string;
  kind: 'plan-edge' | 'rafters' | 'girders' | 'columns';
  d: string;
}

export interface TankRoofPlanView {
  /** `minX minY width height`, mm, square about the axis. */
  viewBox: string;
  shapes: TankRoofPlanShape[];
  /** Side of a column mark, mm (a whole number). */
  glyph: number;
}

/**
 * Roof plan of a supported cone (ADR-0073) → SVG, from the kernel's `tankRoofPlan` (plan x right, y up the page, so
 * SVG y = −y): the roof edge circle, each rafter as a line from the edge to the centre, the girder polygon through
 * its corners on the column ring, and a square mark per column (the columns' section has no drawn size, so the
 * mark is a fixed 4 % of the roof radius). Absent members draw nothing. Nothing is weighed here.
 */
export function tankRoofPlanView(equipmentId: string, plan: TankRoofPlan): TankRoofPlanView {
  const R = plan.edgeRadiusMm;
  const g = Math.max(8, Math.round(0.04 * R));
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const shapes: TankRoofPlanShape[] = [
    {
      id: `${equipmentId}:roof`,
      kind: 'plan-edge',
      d: `M${pt(R, 0)} A${pt(R, R)} 0 1 0 ${pt(-R, 0)} A${pt(R, R)} 0 1 0 ${pt(R, 0)} Z`,
    },
  ];
  if (plan.rafterAnglesDeg.length > 0)
    shapes.push({
      id: tankRoofLineId(equipmentId, 'rafters'),
      kind: 'rafters',
      d: plan.rafterAnglesDeg
        .map((a) => `M${pt(R * Math.cos(rad(a)), -R * Math.sin(rad(a)))} L${pt(0, 0)}`)
        .join(' '),
    });
  if (plan.ring && plan.ring.girderCount >= 2) {
    const { radiusMm: r, girderCount: n } = plan.ring;
    const corners = Array.from({ length: n }, (_, k) => {
      const a = (2 * Math.PI * k) / n;
      return pt(r * Math.cos(a), -r * Math.sin(a));
    });
    shapes.push({
      id: tankRoofLineId(equipmentId, 'girders'),
      kind: 'girders',
      d: `M${corners.join(' L')} Z`,
    });
  }
  if (plan.columns.length > 0)
    shapes.push({
      id: tankRoofLineId(equipmentId, 'columns'),
      kind: 'columns',
      d: plan.columns
        .map((c) => {
          const x = c.xMm - g / 2;
          const y = -c.yMm - g / 2;
          return `M${pt(x, y)} L${pt(x + g, y)} L${pt(x + g, y + g)} L${pt(x, y + g)} Z`;
        })
        .join(' '),
    });
  const half = R + Math.max(g, 0.06 * R);
  return { viewBox: [-half, -half, 2 * half, 2 * half].map(r1).join(' '), shapes, glyph: g };
}
