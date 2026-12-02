// Tank body builder (docs/KERNEL.md §7, PRD §10, ADR-0066). One file per area so the M6 items can be built in
// parallel: courses.ts (shell courses, plate count, ordered weight), bottom.ts (sketch, annular, double bottom),
// compartment.ts (liquid volume), section grids/arrays (sections.ts, bottom stiffeners in stiffeners.ts),
// girders.ts (curb angle, wind girders), access.ts (stairway or ladder, roof handrail, ADR-0070), roof.ts (roof
// plates, flat-roof stiffeners, ADR-0071), roof-structure.ts (supported-cone rafters, girders,
// columns, ADR-0073), hosting.ts (nozzle hosts by elevation, insulation areas, ADR-0076, used by
// the nozzle, insulation and piping builders); later areas add their own file and remove their entry from pending.ts.
import type { Builder, BuiltItem } from '../builders';
import type { Diagnostic } from '../../model/lines';
import { accessItems } from './access';
import { bottomItems } from './bottom';
import { tankCompartment } from './compartment';
import { courseItems } from './courses';
import { girderItems } from './girders';
import { pendingTankAreas } from './pending';
import { roofItems } from './roof';
import { roofStructureItems } from './roof-structure';
import { bottomStiffenerItems } from './stiffeners';

export {
  STAIR_RULES,
  accessItems,
  spiralStairGeometry,
  spiralStairTreads,
  tankRoofHandrailLineId,
  tankStairsLineId,
  type SpiralStairGeometry,
} from './access';
export {
  DEFAULT_TANK_BOTTOM_PROJECTION_MM,
  bottomItems,
  tankBottom,
  tankBottomLineId,
  type TankBottomAnnular,
  type TankBottomDisc,
  type TankBottomGeometry,
} from './bottom';
export { tankCompartment, tankRoofSpace, type TankRoofSpace } from './compartment';
export {
  courseItems,
  coursePlateCount,
  tankCourseLineId,
  tankCourses,
  tankShellHeightMm,
  tankShellOdAtMm,
  type TankCourseGeometry,
} from './courses';
export {
  tankDefaultCurbAngle,
  tankDefaultWindGirder,
  tankWindGirderRequiredZCm3,
  type TankCurbAngleDefault,
  type TankWindGirderDefault,
} from './girder-defaults';
export { girderItems, tankCurbAngleLineId, tankWindGirderLineId } from './girders';
export {
  DEFAULT_TANK_SURFACES,
  tankInsulationAreas,
  tankLayerCovers,
  tankNozzleHost,
  tankNozzleHostText,
  type TankInsulationAreas,
  type TankNozzleHost,
  type TankSurface,
} from './hosting';
export { pendingTankAreas } from './pending';
export { roofItems, tankRoof, tankRoofLineId, type TankRoofGeometry } from './roof';
export {
  roofStructureItems,
  tankDefaultRoofStructure,
  tankRoofPlan,
  tankRoofStructure,
  type TankRoofPlan,
  type TankRoofStructureDefault,
  type TankRoofStructureGeometry,
} from './roof-structure';
export { tankRingAt, type TankRingGeometry } from './ring';
export {
  SKETCH_DOME_SEGMENTS,
  SKETCH_LADDER_OFFSET_MM,
  tankSketch,
  tankSketchStairRules,
  type TankSketchStairRules,
  type TankSketchCourse,
  type TankSketchData,
  type TankSketchGirder,
  type TankSketchPoint,
  type TankSketchRoof,
  type TankSketchStairs,
} from './sketch';
export {
  SECTION_GRID_MAX_MEMBERS,
  sectionArrayPrimitive,
  sectionGridItem,
  sectionGridMembers,
  type SectionGridGroup,
  type SectionGridMembers,
} from './sections';
export { bottomStiffenerItems, tankBottomStiffenerLineId } from './stiffeners';

/**
 * Body builder for tank bodies (KERNEL §7): the shell course lines (`courseItems`), the bottom (`bottomItems`),
 * the bottom stiffeners, the curb angle and wind girders (`girderItems`), then each later area's lines,
 * and the tank compartment for liquids and test water (`tankCompartment`, one side, levels from the top of the
 * bottom plate). Areas not built yet are `evaluate.builder-missing` warnings (`pendingTankAreas`). Other bodies
 * give nothing; `elementStackBodyBuilder` (the default body builder) hands tank bodies here.
 */
export const tankBodyBuilder: Builder = (ctx) => {
  const body = ctx.equipment.body;
  if (body.kind !== 'tank') return { items: [], diagnostics: [] };
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const area of [
    courseItems,
    bottomItems,
    bottomStiffenerItems,
    girderItems,
    accessItems,
    roofItems,
    roofStructureItems,
  ]) {
    const out = area(ctx);
    items.push(...out.items);
    diagnostics.push(...out.diagnostics);
  }
  diagnostics.push(...pendingTankAreas(ctx.equipment.id, body));
  const compartment = tankCompartment(body);
  return {
    items,
    diagnostics,
    compartments: (q) => (q.side === 'tube' || q.elementId !== undefined ? undefined : compartment),
  };
};
