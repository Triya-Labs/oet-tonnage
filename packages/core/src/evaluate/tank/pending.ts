// Tank areas the M6 builder does not evaluate yet (ROADMAP M6, ADR-0066). Each later M6 item deletes its
// entry here when it adds its own file next to courses.ts (bottom, roof, girders, access), so parallel threads
// touch different lines.
import type { TankBody } from '../../model/equipment';
import type { Diagnostic } from '../../model/lines';

interface PendingArea {
  path: string;
  /** Whether the body has rows in this area. */
  present: (body: TankBody) => boolean;
  what: string;
}

const PENDING: readonly PendingArea[] = [
  { path: 'body.bottom', present: () => true, what: 'The tank bottom (sketch and annular plates)' },
  {
    path: 'body.bottom.stiffeners',
    present: (b) => b.bottom.stiffeners !== undefined,
    what: 'The bottom stiffener grid',
  },
  { path: 'body.roof', present: () => true, what: 'The tank roof' },
  { path: 'body.curbAngle', present: (b) => b.curbAngle !== undefined, what: 'The curb angle' },
  { path: 'body.windGirders', present: (b) => b.windGirders.length > 0, what: 'The wind girders' },
  { path: 'body.stairs', present: (b) => b.stairs !== undefined, what: 'The stairway or ladder' },
];

/** `evaluate.builder-missing` warnings for the tank areas present in `body` that no builder weighs yet. */
export function pendingTankAreas(equipmentId: string, body: TankBody): Diagnostic[] {
  return PENDING.filter((a) => a.present(body)).map((a) => ({
    severity: 'warning',
    code: 'evaluate.builder-missing',
    message: `${a.what} is not evaluated yet (tank builder, M6).`,
    sourceId: equipmentId,
    path: a.path,
  }));
}
