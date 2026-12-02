// Tank elevation sketch geometry (docs/KERNEL.md §7.7, PRD §8.2, ADR-0072): what the elevation drawing of a tank
// shows, in mm from the top of the bottom plate (z up) and from the tank axis (r), so the web sketch and the PDF
// draw the same figure. Drawing geometry only: nothing here is weighed or feeds a weight. Areas that are not
// built or not entered (no roof slope, no girder size) are drawn schematically and flagged `schematic`; the
// builders report the missing inputs, never this file.
import type { TankBody } from '../../model/equipment';
import { DEFAULT_PLATFORM_CLEARANCE_MM } from '../platforms';
import { spiralStairGeometry } from './access';
import { tankCourses, tankShellHeightMm } from './courses';
import { tankRingAt } from './girders';

/** Sample points per half-profile of a dome (the cap is drawn as a polyline). */
export const SKETCH_DOME_SEGMENTS = 24;
/** Bottom plate projection beyond the shell OD used for the drawing, mm (same convention as the bottom builder). */
export const SKETCH_BOTTOM_PROJECTION_MM = 50;
/** A ladder stands this far off the shell OD in the drawing, mm (a drawing offset; the ladder has no radius in the builder). */
export const SKETCH_LADDER_OFFSET_MM = 300;

/** A point of the figure: radius from the axis and height above the top of the bottom plate, mm. */
export interface TankSketchPoint {
  r: number;
  z: number;
}

export interface TankSketchCourse {
  /** 0 = bottom course. */
  index: number;
  bottomMm: number;
  topMm: number;
  thicknessMm: number;
  innerRadiusMm: number;
  outerRadiusMm: number;
}

export interface TankSketchRoof {
  type: TankBody['roof']['type'];
  /** Radius over the top course OD, mm. */
  edgeRadiusMm: number;
  /** Rise of the apex over the edge, mm; 0 when the roof is flat or its slope / dome radius is missing or invalid. */
  riseMm: number;
  /** Edge → apex profile (first point at the edge, last on the axis), z from the top of the bottom plate. */
  profile: TankSketchPoint[];
  /** True when a needed input (cone slope, dome radius ≥ roof radius) is missing, so the profile is a flat stand-in. */
  schematic: boolean;
  thicknessMm: number;
}

export interface TankSketchGirder {
  /** Index in `body.windGirders`. */
  index: number;
  /** Elevation, clamped to the top of the shell. */
  zMm: number;
  /** Shell OD radius at that elevation, mm. */
  outerRadiusMm: number;
  /** True when the entered elevation is above the shell (drawn at the top). */
  aboveShell: boolean;
}

export interface TankSketchStairs {
  type: 'spiral' | 'ladder';
  heightMm: number;
  /** Radius of the helix centreline (spiral, D_h / 2 as the access builder measures it) or of the ladder line, mm. */
  radiusMm: number;
  /** Revolutions of the helix (spiral only; ladder 0): entered, or the 45° default of the access builder. */
  turns: number;
}

export interface TankSketchData {
  courses: TankSketchCourse[];
  shellHeightMm: number;
  bottom: { thicknessMm: number; radiusMm: number; double: boolean };
  roof: TankSketchRoof;
  curbAngle?: { zMm: number; outerRadiusMm: number };
  windGirders: TankSketchGirder[];
  stairs?: TankSketchStairs;
  /** Largest radius of anything drawn (stairs included), mm. */
  maxRadiusMm: number;
  /** Top of the roof apex over the top of the bottom plate, mm. */
  overallHeightMm: number;
}

function roofSketch(
  body: Pick<TankBody, 'diameter' | 'courses' | 'roof'>,
  shellHeightMm: number,
): TankSketchRoof {
  const roof = body.roof;
  const tTop = body.courses[body.courses.length - 1]?.thickness ?? 0;
  const Rr = (body.diameter + 2 * tTop) / 2;
  const out: TankSketchRoof = {
    type: roof.type,
    edgeRadiusMm: Rr,
    riseMm: 0,
    profile: [
      { r: Rr, z: shellHeightMm },
      { r: 0, z: shellHeightMm },
    ],
    schematic: false,
    thicknessMm: roof.thickness,
  };
  if (roof.type === 'cone-self' || roof.type === 'cone-supported') {
    if (roof.slope === undefined) {
      out.schematic = true;
    } else {
      // KERNEL §7.6: rise = slope × Rr.
      out.riseMm = roof.slope * Rr;
      out.profile[1] = { r: 0, z: shellHeightMm + out.riseMm };
    }
  } else if (roof.type === 'dome') {
    const Rd = roof.domeRadius;
    if (Rd === undefined || !(Rd >= Rr)) {
      out.schematic = true;
    } else {
      // Spherical cap: z(r) = √(Rd² − r²) − √(Rd² − Rr²) over the edge; rise = Rd − √(Rd² − Rr²).
      const base = Math.sqrt(Rd * Rd - Rr * Rr);
      out.riseMm = Rd - base;
      out.profile = Array.from({ length: SKETCH_DOME_SEGMENTS + 1 }, (_, i) => {
        const r = Rr * (1 - i / SKETCH_DOME_SEGMENTS);
        return { r, z: shellHeightMm + Math.sqrt(Math.max(0, Rd * Rd - r * r)) - base };
      });
    }
  }
  return out;
}

/**
 * Elevation geometry of a tank (KERNEL §7.7), pure, mm. Courses stack from 0 with OD radius (ID + 2·t)/2 each;
 * the bottom plate hangs below 0 and projects `SKETCH_BOTTOM_PROJECTION_MM` past the lowest course OD; the roof is
 * a cone (rise = slope·Rr), a spherical cap or a flat line over the top-course OD; the curb angle sits at the top
 * of the shell and each wind girder at its elevation (`tankRingAt`, clamped to the shell top); a spiral stairway
 * winds on the access builder's helix (`spiralStairGeometry`: D_h = bottom-course OD + 2·insulation + 2·clearance
 * + width, `opts.insulationMm` the shell insulation, turns entered or the 45° default), a ladder stands
 * `SKETCH_LADDER_OFFSET_MM` off the bottom-course OD. Missing inputs make that area schematic (flagged), never an
 * exception. Lengths in mm.
 */
export function tankSketch(body: TankBody, opts: { insulationMm?: number } = {}): TankSketchData {
  const geometry = tankCourses(body);
  const shellH = tankShellHeightMm(body);
  const courses: TankSketchCourse[] = geometry.map((c) => ({
    index: c.index,
    bottomMm: c.bottomMm,
    topMm: c.topMm,
    thicknessMm: c.thicknessMm,
    innerRadiusMm: body.diameter / 2,
    outerRadiusMm: body.diameter / 2 + c.thicknessMm,
  }));
  const topCourse = courses[courses.length - 1];
  const lowest = courses[0];
  const bottomOuter = (lowest?.outerRadiusMm ?? body.diameter / 2) + SKETCH_BOTTOM_PROJECTION_MM;
  const bottom = {
    thicknessMm: body.bottom.annularThickness ?? body.bottom.sketchThickness,
    radiusMm: bottomOuter,
    double: body.bottom.type === 'double',
  };
  const roof = roofSketch(body, shellH);
  const windGirders: TankSketchGirder[] = body.windGirders.map((g, index) => {
    const ring = tankRingAt(body, g.elevation);
    return {
      index,
      zMm: Math.min(g.elevation, shellH),
      outerRadiusMm: ring.outsideDiameterMm / 2,
      aboveShell: ring.aboveShell,
    };
  });
  const out: TankSketchData = {
    courses,
    shellHeightMm: shellH,
    bottom,
    roof,
    windGirders,
    maxRadiusMm: Math.max(bottomOuter, roof.edgeRadiusMm, ...courses.map((c) => c.outerRadiusMm)),
    overallHeightMm: shellH + roof.riseMm,
  };
  if (body.curbAngle !== undefined && topCourse)
    out.curbAngle = { zMm: shellH, outerRadiusMm: topCourse.outerRadiusMm };
  if (body.stairs !== undefined) {
    const stairs = body.stairs;
    const od = (lowest?.outerRadiusMm ?? 0) * 2;
    const height = stairs.height;
    let radius: number;
    let turns = 0;
    if (stairs.type === 'spiral') {
      const clearance = stairs.clearance ?? DEFAULT_PLATFORM_CLEARANCE_MM;
      const dh = od + 2 * (opts.insulationMm ?? 0) + 2 * clearance + (stairs.width ?? 0);
      radius = dh / 2;
      turns = spiralStairGeometry({ helixDiameterMm: dh, heightMm: height, turns: stairs.turns }).turns;
    } else {
      radius = od / 2 + (opts.insulationMm ?? 0) + SKETCH_LADDER_OFFSET_MM;
    }
    out.stairs = { type: stairs.type, heightMm: height, radiusMm: radius, turns };
    out.maxRadiusMm = Math.max(out.maxRadiusMm, radius);
    out.overallHeightMm = Math.max(out.overallHeightMm, height);
  }
  return out;
}
