// Where a ring welded round a tank shell sits (docs/KERNEL.md §7.3, ADR-0069): the course at an elevation and the
// shell outside diameter there. Shared by the curb angle, wind girders and their IS 803 defaults.
import type { TankBody } from '../../model/equipment';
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
