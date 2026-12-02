// Tank elevation sketch geometry (docs/KERNEL.md §7.9, PRD §8.2, ADR-0072): what the elevation drawing of a tank
// shows, in mm from the top of the bottom plate (z up) and from the tank axis (r), so the web sketch and the PDF
// draw the same figure. Drawing geometry only: nothing here is weighed or feeds a weight. Areas that are not
// built or not entered (no roof slope, no girder size) are drawn schematically and flagged `schematic`; the
// builders report the missing inputs, never this file.
import type { TankBody } from '../../model/equipment';
import type { DatasetResolver } from '../../datasets/resolve';
import { DEFAULT_PLATFORM_CLEARANCE_MM } from '../platforms';
import { STAIR_RULES, spiralStairGeometry } from './access';
import { tankBottom } from './bottom';
import { tankCourses, tankShellHeightMm } from './courses';
import { tankRingAt } from './ring';
import { tankRoof } from './roof';
import { tankRoofPlan, type TankRoofPlan } from './roof-structure';

/** Sample points per half-profile of a dome (the cap is drawn as a polyline). */
export const SKETCH_DOME_SEGMENTS = 24;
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
  /** Revolutions of the helix (spiral only; ladder 0): entered, or from the rise/tread rule as the access builder does. */
  turns: number;
  /** True when a spiral's turns cannot be known (none entered and no rise/tread rule given): drawn as a stand-in. */
  schematic: boolean;
}

/** `rules.tank` values the stairway needs and the sketch cannot know without datasets (mm). */
export interface TankSketchStairRules {
  /** Stair width, when `stairs.width` is not entered. */
  widthMm?: number | undefined;
  /** Rise and tread of the stair, when `stairs.turns` is not entered. */
  riseMm?: number | undefined;
  treadMm?: number | undefined;
}

/** The stair width, rise and tread rows of `rules.tank` (IS 803:1976 7.7.2) from a dataset resolver; absent rows → undefined. */
export function tankSketchStairRules(datasets: DatasetResolver): TankSketchStairRules {
  const read = (key: string): number | undefined => {
    const r = datasets.row('rules.tank', key);
    const v = r.ok ? r.value.values['value'] : undefined;
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  };
  return {
    widthMm: read(STAIR_RULES.width),
    riseMm: read(STAIR_RULES.rise),
    treadMm: read(STAIR_RULES.tread),
  };
}

export interface TankSketchData {
  courses: TankSketchCourse[];
  shellHeightMm: number;
  /** Bottom plate: radius Db / 2 from `tankBottom` (§7.5), sketch plate thickness, annular ring at the edge. */
  bottom: {
    radiusMm: number;
    sketchThicknessMm: number;
    annular?: { widthMm: number; thicknessMm: number };
    double: boolean;
  };
  roof: TankSketchRoof;
  curbAngle?: { zMm: number; outerRadiusMm: number };
  windGirders: TankSketchGirder[];
  stairs?: TankSketchStairs;
  /** Supported cone only: rafters, girder ring and columns in plan (`tankRoofPlan`, KERNEL §7.7), for a roof-plan view. */
  roofPlan?: TankRoofPlan;
  /** Largest radius of anything drawn (stairs included), mm. */
  maxRadiusMm: number;
  /** Top of the roof apex over the top of the bottom plate, mm. */
  overallHeightMm: number;
}

function roofSketch(
  body: Pick<TankBody, 'diameter' | 'courses' | 'roof'>,
  shellHeightMm: number,
): TankSketchRoof {
  // Edge radius and rise from the roof builder's geometry (KERNEL §7.6, `tankRoof`); the lap does not matter here.
  const g = tankRoof(body, { lapPct: 0 });
  const Rr = g.radiusMm;
  const out: TankSketchRoof = {
    type: g.type,
    edgeRadiusMm: Rr,
    riseMm: 0,
    profile: [
      { r: Rr, z: shellHeightMm },
      { r: 0, z: shellHeightMm },
    ],
    // A cone without a slope or a dome without a radius ≥ Rr has no area (an error on the roof line).
    schematic: g.areaM2 === undefined,
    thicknessMm: g.thicknessMm,
  };
  if (out.schematic || g.riseMm === undefined) return out;
  out.riseMm = g.riseMm;
  const Rd = body.roof.domeRadius;
  if (g.type === 'dome' && Rd !== undefined) {
    // Spherical cap: z(r) = √(Rd² − r²) − √(Rd² − Rr²) over the edge.
    const base = Rd - g.riseMm;
    out.profile = Array.from({ length: SKETCH_DOME_SEGMENTS + 1 }, (_, i) => {
      const r = Rr * (1 - i / SKETCH_DOME_SEGMENTS);
      return { r, z: shellHeightMm + Math.sqrt(Math.max(0, Rd * Rd - r * r)) - base };
    });
  } else {
    out.profile[1] = { r: 0, z: shellHeightMm + g.riseMm };
  }
  return out;
}

/**
 * Elevation geometry of a tank (KERNEL §7.9), pure, mm. Courses stack from 0 with OD radius (ID + 2·t)/2 each;
 * the bottom plate hangs below 0 with the outside radius `tankBottom` gives (Db / 2, §7.5) and its annular ring; the roof is
 * a cone (rise = slope·Rr), a spherical cap or a flat line over the top-course OD; the curb angle sits at the top
 * of the shell and each wind girder at its elevation (`tankRingAt`, clamped to the shell top); a spiral stairway
 * winds on the access builder's centreline helix (`spiralStairGeometry`: D_i = bottom-course OD + 2·insulation +
 * 2·clearance, D_c = D_i + width; `opts.insulationMm` the shell insulation; turns entered, else from the rise/tread
 * rows in `opts.stairRules`, none → a flagged stand-in), a ladder stands
 * `SKETCH_LADDER_OFFSET_MM` off the bottom-course OD. Missing inputs make that area schematic (flagged), never an
 * exception. Lengths in mm.
 */
export function tankSketch(
  body: TankBody,
  opts: { insulationMm?: number; stairRules?: TankSketchStairRules } = {},
): TankSketchData {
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
  const geo = tankBottom(body, { lapPct: 0 });
  const bottomOuter = geo.outsideDiameterMm / 2;
  const bottom: TankSketchData['bottom'] = {
    radiusMm: bottomOuter,
    sketchThicknessMm: body.bottom.sketchThickness,
    double: body.bottom.type === 'double',
  };
  if (geo.annular) bottom.annular = { widthMm: geo.annular.widthMm, thicknessMm: geo.annular.thicknessMm };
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
  const roofPlan = tankRoofPlan(body);
  if (roofPlan) out.roofPlan = roofPlan;
  if (body.curbAngle !== undefined && topCourse)
    out.curbAngle = { zMm: shellH, outerRadiusMm: topCourse.outerRadiusMm };
  if (body.stairs !== undefined) {
    const stairs = body.stairs;
    const od = (lowest?.outerRadiusMm ?? 0) * 2;
    const height = stairs.height;
    let radius: number;
    let turns = 0;
    let schematic = false;
    if (stairs.type === 'spiral') {
      const clearance = stairs.clearance ?? DEFAULT_PLATFORM_CLEARANCE_MM;
      const di = od + 2 * (opts.insulationMm ?? 0) + 2 * clearance;
      const width = stairs.width ?? opts.stairRules?.widthMm ?? 0;
      const g = spiralStairGeometry({
        innerDiameterMm: di,
        widthMm: width,
        heightMm: height,
        turns: stairs.turns,
        riseMm: opts.stairRules?.riseMm,
        treadMm: opts.stairRules?.treadMm,
      });
      radius = (di + width) / 2;
      if (g) turns = g.turns;
      else schematic = true;
    } else {
      radius = od / 2 + (opts.insulationMm ?? 0) + SKETCH_LADDER_OFFSET_MM;
    }
    out.stairs = { type: stairs.type, heightMm: height, radiusMm: radius, turns, schematic };
    out.maxRadiusMm = Math.max(out.maxRadiusMm, radius);
    out.overallHeightMm = Math.max(out.overallHeightMm, height);
  }
  return out;
}
