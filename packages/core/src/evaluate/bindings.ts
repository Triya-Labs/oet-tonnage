// Values part inputs bind to (docs/KERNEL.md §15.3, §16.3, DATA-MODEL §6 `Binding`): shell and element
// diameters and thickness taken from the equipment body. Lengths mm.
import type { Body, Element } from '../model/equipment';
import type { BindingValues } from '../parts/expand';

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
 */
export function bodyBindings(body: Body): BindingValues {
  if (body.kind === 'vessel' || body.kind === 'exchanger') {
    const shell = body.elements.find((e) => e.type === 'shell');
    if (!shell) return {};
    const d = diameters(shell);
    return { 'shell.ID': d.id, 'shell.OD': d.od, 'shell.t': d.t };
  }
  if (body.kind === 'tank') {
    const t = body.courses[0]?.thickness;
    if (t === undefined) return { 'shell.ID': body.diameter };
    return { 'shell.ID': body.diameter, 'shell.OD': body.diameter + 2 * t, 'shell.t': t };
  }
  return {};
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
