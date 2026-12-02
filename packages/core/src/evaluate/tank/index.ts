// Tank body builder (docs/KERNEL.md §7, PRD §10, ADR-0066). One file per area so the M6 items can be built in
// parallel: courses.ts (shell courses, plate count, ordered weight), bottom.ts (sketch, annular, double bottom),
// compartment.ts (liquid volume), section grids/arrays (sections.ts, bottom stiffeners in stiffeners.ts),
// girders.ts (curb angle, wind girders); roof and access follow as their own files, each removing its entry from
// pending.ts.
import type { Builder, BuiltItem } from '../builders';
import type { Diagnostic } from '../../model/lines';
import { bottomItems } from './bottom';
import { tankCompartment } from './compartment';
import { courseItems } from './courses';
import { girderItems } from './girders';
import { pendingTankAreas } from './pending';
import { bottomStiffenerItems } from './stiffeners';

export {
  DEFAULT_TANK_BOTTOM_PROJECTION_MM,
  bottomItems,
  tankBottom,
  tankBottomLineId,
  type TankBottomAnnular,
  type TankBottomDisc,
  type TankBottomGeometry,
} from './bottom';
export { tankCompartment } from './compartment';
export {
  courseItems,
  coursePlateCount,
  tankCourseLineId,
  tankCourses,
  tankShellHeightMm,
  type TankCourseGeometry,
} from './courses';
export {
  girderItems,
  tankCurbAngleLineId,
  tankRingAt,
  tankWindGirderLineId,
  type TankRingGeometry,
} from './girders';
export { pendingTankAreas } from './pending';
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
  for (const area of [courseItems, bottomItems, bottomStiffenerItems, girderItems]) {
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
