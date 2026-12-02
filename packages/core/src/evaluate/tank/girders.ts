// Tank curb angle and wind girders (docs/KERNEL.md §7.3, PRD §10, ADR-0069): a ring of the entered section
// rolled round the shell outside diameter at its elevation (section kg/m × π·OD), plus any built-up primitives
// the user entered for a wind girder. No default section table: no public source has been found, so sizes are
// entered (a later dataset may supply defaults). The builder never weighs: geometry/ does, with the section
// row datasets/ resolves.
import { fmtDim, fmtSig } from '../../geometry/format';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, LineItem, Primitive } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';
import { tankShellHeightMm } from './courses';

/** Where a ring (curb angle, wind girder) sits on the shell (KERNEL §7.3). Lengths mm. */
export interface TankRingGeometry {
  /** Course the ring is welded to (0 = bottom course). */
  courseIndex: number;
  /** Thickness of that course, mm. */
  courseThicknessMm: number;
  /** Shell outside diameter there: ID + 2·t, mm. */
  outsideDiameterMm: number;
  /** Rolled length π·OD, mm. */
  lengthMm: number;
  /** True when the elevation is above the top of the shell (the top course is used). */
  aboveShell: boolean;
}

/**
 * The course a ring at `elevationMm` (from the top of the bottom plate) is welded to and its rolled length
 * (KERNEL §7.3): the course with bottom ≤ elevation < top (a ring on a seam goes on the upper course), the top
 * course at or above the top of the shell; length = π·(ID + 2·t). Pure; mm in, mm out.
 */
export function tankRingAt(
  body: Pick<TankBody, 'diameter' | 'courses'>,
  elevationMm: number,
): TankRingGeometry {
  const last = body.courses.length - 1;
  let index = last;
  let z = 0;
  for (let i = 0; i < body.courses.length; i++) {
    const top = z + body.courses[i]!.height;
    if (elevationMm < top) {
      index = i;
      break;
    }
    z = top;
  }
  const t = body.courses[index]!.thickness;
  const od = body.diameter + 2 * t;
  return {
    courseIndex: index,
    courseThicknessMm: t,
    outsideDiameterMm: od,
    lengthMm: Math.PI * od,
    aboveShell: elevationMm > tankShellHeightMm(body),
  };
}

/** Line id of the curb angle: `<equipmentId>:curb-angle`. */
export function tankCurbAngleLineId(equipmentId: string): string {
  return `${equipmentId}:curb-angle`;
}

/** Line id of wind girder `index` (entered order): `<equipmentId>:wind-girder:<index>`. */
export function tankWindGirderLineId(equipmentId: string, index: number): string {
  return `${equipmentId}:wind-girder:${index}`;
}

function sectionRing(
  lineId: string,
  designation: string,
  ring: TankRingGeometry,
  what: string,
  elevationMm?: number,
): Primitive {
  const at = elevationMm === undefined ? '' : `at ${fmtDim(elevationMm)} mm `;
  return {
    id: `${lineId}:section`,
    kind: 'section',
    params: { designation, L: ring.lengthMm },
    qty: 1,
    form: 'section',
    note:
      `${what} ${designation} ${at}on course ${ring.courseIndex + 1} OD ${fmtDim(ring.outsideDiameterMm)} mm` +
      ` (ID ${fmtDim(ring.outsideDiameterMm - 2 * ring.courseThicknessMm)} + 2 × t ${fmtDim(ring.courseThicknessMm)}): L = π × ${fmtDim(ring.outsideDiameterMm)}` +
      ` = ${fmtSig(ring.lengthMm, 6)} mm`,
  };
}

function ringLine(id: string, equipmentId: string, label: string, primitives: Primitive[]): LineItem {
  return {
    id,
    source: 'elements',
    sourceId: equipmentId,
    label,
    category: 'welded-external',
    primitives,
    flags: {},
  };
}

/**
 * Curb angle and wind girder lines (KERNEL §7.3), after the courses: line `<eq>:curb-angle` (label `Curb angle`)
 * with one `section` primitive `:section` (designation = `curbAngle.sectionId`, L = π × top-course OD); per wind
 * girder line `<eq>:wind-girder:<i>` (label `Wind girder <i+1>`) with that section ring at the girder's elevation
 * when `sectionId` is given, plus each built-up primitive as `:built-up:<id>` unchanged. All `welded-external`,
 * source `elements`, sourceId the equipment. Problems: a girder with neither → `tank.girder-size-missing`
 * (warning, no line); above the top of the shell → `tank.girder-above-shell` (warning, weighed on the top
 * course). A designation with no section row is geometry's `geometry.dataset-missing` on the line.
 */
export function girderItems(ctx: Pick<BuilderContext, 'equipment'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment } = ctx;
  const body = equipment.body;
  if (body.kind !== 'tank') return { items: [], diagnostics: [] };
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];

  if (body.curbAngle !== undefined) {
    const id = tankCurbAngleLineId(equipment.id);
    const ring = tankRingAt(body, tankShellHeightMm(body));
    items.push({
      line: ringLine(id, equipment.id, 'Curb angle', [
        sectionRing(id, body.curbAngle.sectionId, ring, 'curb angle'),
      ]),
    });
  }

  body.windGirders.forEach((g, i) => {
    const path = `body.windGirders.${i}`;
    const builtUp = g.builtUp ?? [];
    if (g.sectionId === undefined && builtUp.length === 0) {
      diagnostics.push({
        severity: 'warning',
        code: 'tank.girder-size-missing',
        message: `Wind girder ${i + 1} has no section and no built-up parts; enter a section or built-up plates.`,
        sourceId: equipment.id,
        path,
      });
      return;
    }
    const ring = tankRingAt(body, g.elevation);
    if (ring.aboveShell)
      diagnostics.push({
        severity: 'warning',
        code: 'tank.girder-above-shell',
        message:
          `Wind girder ${i + 1} at ${fmtDim(g.elevation)} mm is above the top of the shell` +
          ` (${fmtDim(tankShellHeightMm(body))} mm); weighed on the top course.`,
        sourceId: equipment.id,
        path: `${path}.elevation`,
      });
    const id = tankWindGirderLineId(equipment.id, i);
    const primitives: Primitive[] = [];
    if (g.sectionId !== undefined)
      primitives.push(sectionRing(id, g.sectionId, ring, `wind girder ${i + 1}`, g.elevation));
    for (const p of builtUp) primitives.push({ ...p, id: `${id}:built-up:${p.id}` });
    items.push({ line: ringLine(id, equipment.id, `Wind girder ${i + 1}`, primitives) });
  });

  return { items, diagnostics };
}
