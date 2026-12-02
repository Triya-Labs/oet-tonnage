// Tank report sections (docs/KERNEL.md §19.5, PRD §10 and §19, ADR-0079): what the tank pages of the equipment
// PDF print, as plain data in SI (mm, m², m³, kg): the course table, bottom, roof and roof structure, curb angle
// and wind girders, access, the nominal capacity with the hydrotest set-up, and the elevation sketch geometry.
// Geometry comes from the tank builders' own pure helpers (`tankCourses`, `tankBottom`, `tankRoof`, `tankSketch`),
// masses from the evaluated lines; nothing is re-weighed here. Pure; never throws.
import { tankBottom, type TankBottomGeometry } from '../evaluate/tank/bottom';
import { tankCourseLineId, tankCourses, tankShellHeightMm } from '../evaluate/tank/courses';
import { tankCurbAngleLineId, tankWindGirderLineId } from '../evaluate/tank/girders';
import { tankRoof, tankRoofLineId, type TankRoofGeometry } from '../evaluate/tank/roof';
import { tankRoofStructure } from '../evaluate/tank/roof-structure';
import { tankSketch, type TankSketchData, type TankSketchStairRules } from '../evaluate/tank/sketch';
import { tankBottomLineId } from '../evaluate/tank/bottom';
import { tankBottomStiffenerLineId } from '../evaluate/tank/stiffeners';
import { tankRoofHandrailLineId, tankStairsLineId } from '../evaluate/tank/access';
import { tankInsulationThickness } from '../evaluate/platforms';
import type { Equipment, Hydrotest, LiquidSpec, TankBody } from '../model/equipment';
import type { EquipmentResult, EvaluatedLine } from '../model/lines';
import type { ProjectSettings } from '../model/settings';
import { BOM_SECTION_OF } from './bom';

/** A tank BOM line as a report section prints it (kg per unit). */
export interface TankReportLine {
  id: string;
  label: string;
  finishedKg: number;
  orderedKg: number;
  basis: string;
}

/** One row of the course table (bottom course first). */
export interface TankReportCourse {
  /** 0 = bottom course. */
  index: number;
  /** Elevations from the top of the bottom plate, mm. */
  bottomMm: number;
  topMm: number;
  heightMm: number;
  thicknessMm: number;
  materialSpecId?: string;
  plateCount: number;
  /** Mid-surface area π·Dm·h, m². */
  areaM2: number;
  /** Finished and ordered mass of the course line, kg; absent when the course was not evaluated. */
  finishedKg?: number;
  orderedKg?: number;
}

/** A section array of the supported roof (rafters, girders, columns) with the line that weighs it. */
export interface TankReportMember {
  part: 'rafters' | 'girders' | 'columns';
  sectionId: string;
  count: number;
  /** Length of each, mm: the entered one, else the geometry's (rafter slant, girder polygon side); columns without one have none. */
  lengthMm?: number;
  finishedKg?: number;
}

/** A wind girder row (curb angle is `girders.curbAngle`). */
export interface TankReportWindGirder {
  /** Index in `body.windGirders`. */
  index: number;
  elevationMm: number;
  /** Section designation, `built-up` for a built-up ring, absent when none was entered (a default may apply). */
  sectionId?: string;
  builtUp: boolean;
  finishedKg?: number;
}

export interface TankReport {
  /** The equipment id (line ids and the sketch's shape ids start with it). */
  equipmentId: string;
  /** Inside diameter, mm. */
  diameterMm: number;
  shellHeightMm: number;
  /** Shell top plus the roof rise (the sketch's overall height), mm. */
  overallHeightMm: number;
  plateLengthMm: number;
  /** Nominal capacity π/4·D²·H of the shell (full to the top of the shell, ADR-0075), m³. */
  capacityM3: number;
  courses: TankReportCourse[];
  /** Σ plates over the courses. */
  plateCount: number;
  bottom: {
    type: TankBody['bottom']['type'];
    geometry: TankBottomGeometry;
    lines: TankReportLine[];
  };
  roof: {
    type: TankBody['roof']['type'];
    geometry: TankRoofGeometry;
    /** Roof plate and flat-roof stiffener lines. */
    lines: TankReportLine[];
  };
  /** Rafters, girders and columns of a supported cone roof. */
  structure: { members: TankReportMember[]; lines: TankReportLine[] };
  girders: {
    curbAngle?: { sectionId: string; finishedKg?: number };
    wind: TankReportWindGirder[];
    lines: TankReportLine[];
  };
  /** Stairway or ladder, roof handrail and platforms. */
  access: { stairsType?: 'spiral' | 'ladder'; lines: TankReportLine[] };
  hydrotest: Hydrotest;
  liquids: LiquidSpec[];
  /** Elevation drawing geometry (KERNEL §7.7), drawn into the PDF. */
  sketch: TankSketchData;
}

export interface TankReportOptions {
  /** Resolved settings (the lap allowances in force). */
  settings: Pick<ProjectSettings, 'lapAllowancePct'>;
  /** `rules.tank` stair rows for the stairway's turns in the sketch (`tankSketchStairRules`). */
  stairRules?: TankSketchStairRules | undefined;
}

function reportLine(l: EvaluatedLine): TankReportLine {
  return {
    id: l.id,
    label: l.label,
    finishedKg: l.finishedKg,
    orderedKg: l.orderedKg ?? l.finishedKg,
    basis: l.basis,
  };
}

/**
 * The tank sections of an equipment report (KERNEL §19.5): `undefined` for any body but a tank. Courses carry
 * their elevations, thickness, plate count and mass; the bottom, roof and girders their builder geometry (lap
 * allowance = the area's own `lapPct` ?? the project's, as the builders read it); the roof structure its section
 * arrays with the evaluated line masses; access, the lines of the stairway, roof handrail and platforms. Lines
 * absent from the result (an area not entered, or a builder error) leave the mass out, never zero.
 */
export function tankReport(
  equipment: Equipment,
  result: Pick<EquipmentResult, 'lines'>,
  options: TankReportOptions,
): TankReport | undefined {
  const body = equipment.body;
  if (body.kind !== 'tank') return undefined;
  const eq = equipment.id;
  const lines = new Map(result.lines.map((l) => [l.id, l]));
  const pick = (...ids: string[]): TankReportLine[] =>
    ids.flatMap((id) => {
      const l = lines.get(id);
      return l ? [reportLine(l)] : [];
    });
  const kg = (id: string): number | undefined => lines.get(id)?.finishedKg;

  const shellHeightMm = tankShellHeightMm(body);
  const geometry = tankCourses(body);
  const courses: TankReportCourse[] = geometry.map((c) => {
    const line = lines.get(tankCourseLineId(eq, c.index));
    const row: TankReportCourse = {
      index: c.index,
      bottomMm: c.bottomMm,
      topMm: c.topMm,
      heightMm: c.heightMm,
      thicknessMm: c.thicknessMm,
      plateCount: c.plateCount,
      areaM2: c.areaM2,
    };
    if (c.materialSpecId !== undefined) row.materialSpecId = c.materialSpecId;
    if (line) {
      row.finishedKg = line.finishedKg;
      row.orderedKg = line.orderedKg ?? line.finishedKg;
    }
    return row;
  });

  const bottomGeometry = tankBottom(body, {
    lapPct: body.bottom.lapPct ?? options.settings.lapAllowancePct.bottom,
  });
  const roofGeometry = tankRoof(body, { lapPct: body.roof.lapPct ?? options.settings.lapAllowancePct.roof });

  const members: TankReportMember[] = [];
  const structure = tankRoofStructure(body);
  const geometryLength = {
    rafters: structure.rafterLengthMm,
    girders: structure.girderLengthMm,
    columns: undefined,
  };
  for (const part of ['rafters', 'girders', 'columns'] as const) {
    const arr = body.roof[part];
    if (!arr || body.roof.type !== 'cone-supported') continue;
    const m: TankReportMember = { part, sectionId: arr.sectionId, count: arr.count };
    const length = arr.length ?? geometryLength[part];
    if (length !== undefined) m.lengthMm = length;
    const mass = kg(tankRoofLineId(eq, part));
    if (mass !== undefined) m.finishedKg = mass;
    members.push(m);
  }

  const wind: TankReportWindGirder[] = body.windGirders.map((g, index) => {
    const row: TankReportWindGirder = {
      index,
      elevationMm: g.elevation,
      builtUp: (g.builtUp?.length ?? 0) > 0,
    };
    if (g.sectionId !== undefined) row.sectionId = g.sectionId;
    const mass = kg(tankWindGirderLineId(eq, index));
    if (mass !== undefined) row.finishedKg = mass;
    return row;
  });
  const curb = body.curbAngle ? { sectionId: body.curbAngle.sectionId } : undefined;
  const curbKg = curb ? kg(tankCurbAngleLineId(eq)) : undefined;

  const accessLines = result.lines.filter(
    (l) =>
      l.id === tankStairsLineId(eq) ||
      l.id === tankRoofHandrailLineId(eq) ||
      BOM_SECTION_OF[l.category] === 'platforms',
  );

  const sketchOpts: Parameters<typeof tankSketch>[1] = { insulationMm: tankInsulationThickness(equipment) };
  if (options.stairRules) sketchOpts.stairRules = options.stairRules;
  const sketch = tankSketch(body, sketchOpts);

  const out: TankReport = {
    equipmentId: eq,
    diameterMm: body.diameter,
    shellHeightMm,
    overallHeightMm: sketch.overallHeightMm,
    plateLengthMm: body.plateLength,
    capacityM3: (Math.PI / 4) * body.diameter * body.diameter * shellHeightMm * 1e-9,
    courses,
    plateCount: courses.reduce((s, c) => s + c.plateCount, 0),
    bottom: {
      type: body.bottom.type,
      geometry: bottomGeometry,
      lines: [
        ...pick(
          tankBottomLineId(eq, 'annular'),
          tankBottomLineId(eq, 'sketch'),
          tankBottomLineId(eq, 'upper'),
        ),
        ...pick(tankBottomStiffenerLineId(eq)),
      ],
    },
    roof: {
      type: body.roof.type,
      geometry: roofGeometry,
      lines: pick(tankRoofLineId(eq, 'plate'), tankRoofLineId(eq, 'stiffeners')),
    },
    structure: {
      members,
      lines: pick(
        tankRoofLineId(eq, 'rafters'),
        tankRoofLineId(eq, 'girders'),
        tankRoofLineId(eq, 'columns'),
      ),
    },
    girders: {
      wind,
      lines: [
        ...pick(tankCurbAngleLineId(eq)),
        ...body.windGirders.flatMap((_, i) => pick(tankWindGirderLineId(eq, i))),
      ],
    },
    access: { lines: accessLines.map(reportLine) },
    hydrotest: equipment.hydrotest,
    liquids: equipment.liquids,
    sketch,
  };
  if (curb) out.girders.curbAngle = curbKg === undefined ? curb : { ...curb, finishedKg: curbKg };
  if (body.stairs) out.access.stairsType = body.stairs.type;
  return out;
}
