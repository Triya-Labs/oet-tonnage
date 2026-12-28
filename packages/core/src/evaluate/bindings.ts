// Values part inputs bind to (docs/KERNEL.md §15.3, §16.3, DATA-MODEL §6 `Binding`): shell and element
// diameters and thickness taken from the equipment body. Lengths mm.
import type { Body, Element, Equipment } from '../model/equipment';
import type { BindingValues } from '../parts/expand';
import { trayCount } from './internals';
import { bodyLayout } from './layout';
import { insulationThicknessOn, tankInsulationThickness } from './platforms';

/** ID, OD and t of an element, mm: ID basis → OD = d + 2t; OD basis → ID = d − 2t. */
function diameters(e: Pick<Element, 'diameterBasis' | 'diameter' | 'thickness'>): {
  id: number;
  od: number;
  t: number;
} {
  const t = e.thickness;
  return e.diameterBasis === 'OD'
    ? { id: e.diameter - 2 * t, od: e.diameter, t }
    : { id: e.diameter, od: e.diameter + 2 * t, t };
}

/**
 * `shell.ID`, `shell.OD`, `shell.t` (mm) of a body (KERNEL §16.3): vessels and exchangers use the first
 * element of type `shell` in the stack; tanks use the tank diameter (ID) and the first (bottom) course
 * thickness. A custom body, or a vessel without a shell element, has none: a part bound to them then uses its
 * input default with `part.binding-missing`.
 *
 * `body.length` (mm): between the first and the last tangent line, `TL to TL` of a vessel with a head at each end;
 * with fewer than two heads, the length of the stack without its skirts. A tank: the height of its courses.
 */
export function bodyBindings(body: Body): BindingValues {
  if (body.kind === 'vessel' || body.kind === 'exchanger') {
    const shell = body.elements.find((e) => e.type === 'shell');
    if (!shell) return {};
    const d = diameters(shell);
    const length = stackLength(body);
    return {
      'shell.ID': d.id,
      'shell.OD': d.od,
      'shell.t': d.t,
      ...(length > 0 ? { 'body.length': length } : {}),
    };
  }
  if (body.kind === 'tank') {
    const t = body.courses[0]?.thickness;
    if (t === undefined) return { 'shell.ID': body.diameter };
    const height = body.courses.reduce((sum, c) => sum + c.height, 0);
    return {
      'shell.ID': body.diameter,
      'shell.OD': body.diameter + 2 * t,
      'shell.t': t,
      ...(height > 0 ? { 'body.length': height } : {}),
    };
  }
  return {};
}

/**
 * The body's values and those of what is on it (KERNEL §16.3, ADR-0133): `insulation.t`, the thickest insulation on the
 * shell (0 without any); `tubes.length` of an exchanger; `trays.count` and `trays.spacing` (all trays together, the
 * widest spacing); `skirt.OD` and `skirt.length` of the first skirt. Absent: the equipment has no such thing.
 */
export function equipmentBindings(equipment: Equipment): BindingValues {
  const { body } = equipment;
  const out: BindingValues = { ...bodyBindings(body) };
  if (body.kind === 'tank') out['insulation.t'] = tankInsulationThickness(equipment);
  if (body.kind === 'vessel' || body.kind === 'exchanger') {
    out['insulation.t'] = Math.max(
      0,
      ...body.elements
        .filter((e) => e.type !== 'skirt')
        .map((e) => insulationThicknessOn(equipment, e.id, e.type)),
    );
    const skirt = body.elements.find((e) => e.type === 'skirt');
    if (skirt) {
      out['skirt.OD'] = diameters(skirt).od;
      if (skirt.length) out['skirt.length'] = skirt.length;
    }
  }
  if (body.kind === 'exchanger') out['tubes.length'] = body.tubes.length;
  const trays = equipment.internals.filter((i) => i.kind === 'trays');
  if (trays.length > 0) {
    out['trays.count'] = trays.reduce((n, t) => n + trayCount(t), 0);
    out['trays.spacing'] = Math.max(...trays.map((t) => t.spacing));
  }
  return out;
}

/** `nozzle.NPS` and `nozzle.cls` of a nozzle row; `undefined` when the equipment has no such row. */
export function nozzleBindings(equipment: Equipment, nozzleId: string): BindingValues | undefined {
  const n = equipment.nozzles.find((x) => x.id === nozzleId);
  return n && { 'nozzle.NPS': n.nps, 'nozzle.cls': n.cls };
}

function stackLength(body: Parameters<typeof bodyLayout>[0]): number {
  const { tangentLines, elements } = bodyLayout(body);
  if (tangentLines.length >= 2) return Math.max(...tangentLines) - Math.min(...tangentLines);
  const stack = elements.filter((e) => e.type !== 'skirt');
  return Math.max(...stack.map((e) => e.end)) - Math.min(...stack.map((e) => e.start));
}

/**
 * `element.ID`, `element.OD`, `element.t` (mm) of the element `elementId` of a vessel or exchanger body
 * (KERNEL §16.3); `undefined` when the body has no such element (the caller reports it).
 */
export function elementBindings(body: Body, elementId: string): BindingValues | undefined {
  if (body.kind !== 'vessel' && body.kind !== 'exchanger') return undefined;
  const e = body.elements.find((x) => x.id === elementId);
  if (!e) return undefined;
  const d = diameters(e);
  return { 'element.ID': d.id, 'element.OD': d.od, 'element.t': d.t };
}
