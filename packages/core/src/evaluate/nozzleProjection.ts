// Projection of a nozzle whose datasheet measures it from the vessel centreline (docs/KERNEL.md §3.1, ADR-0141).
// The model stores the projection from the outside of the plate; this is the subtraction. Lengths mm. Pure.
import type { Body, NozzleRow } from '../model/equipment';
import { bodyLayout } from './layout';
import { outsideRadiusAtMm } from './position';
import { tankNozzleHost } from './tank/hosting';

/** Where the vessel's outside is, seen from the line the datasheet measures from. */
export interface NozzleOffset {
  /**
   * `centreline`: outside radius where the nozzle sits. `tangent`: outside height of the head, straight flange
   * included, because a nozzle on a head is dimensioned from the tangent line.
   */
  from: 'centreline' | 'tangent';
  /** Distance from that line to the outside of the plate, mm. */
  mm: number;
}

/**
 * Distance from the centreline (head: from the tangent line) to the outside of the plate a nozzle sits on, mm
 * (KERNEL §3.1); projection from the outside = given distance − this.
 *
 * - shell, cone, spool: outside radius at the nozzle's elevation, without one at the middle of its element
 *   (`elementId`, else the first shell);
 * - head: straight flange + outside depth, exact for a nozzle on the axis of the head;
 * - tank: ID/2 + thickness of the course at the nozzle's elevation. A roof or bottom nozzle has no centreline to
 *   measure from.
 * `undefined` when the body has no such plate or its diameter is not given yet.
 */
export function nozzleOffsetMm(
  body: Body,
  row: Pick<NozzleRow, 'elementId' | 'elevation'>,
): NozzleOffset | undefined {
  if (body.kind === 'tank') {
    const host = tankNozzleHost(body, row.elevation);
    if (host.surface !== 'shell' || !(body.diameter > 0)) return undefined;
    return { from: 'centreline', mm: body.diameter / 2 + host.thicknessMm };
  }
  if (body.kind !== 'vessel' && body.kind !== 'exchanger') return undefined;
  const host =
    body.elements.find((e) => e.id === row.elementId) ?? body.elements.find((e) => e.type === 'shell');
  if (!host || !(host.diameter > 0)) return undefined;
  const layout = bodyLayout(body);
  const place = layout.elements.find((e) => e.elementId === host.id);
  if (!place) return undefined;
  if (host.type.startsWith('head-')) return { from: 'tangent', mm: Math.abs(place.end - place.start) };
  const middle = (place.start + place.end) / 2;
  const mm =
    (row.elevation === undefined ? undefined : outsideRadiusAtMm(layout, row.elevation, host.id)) ??
    outsideRadiusAtMm(layout, middle, host.id);
  return mm !== undefined && mm > 0 ? { from: 'centreline', mm } : undefined;
}
