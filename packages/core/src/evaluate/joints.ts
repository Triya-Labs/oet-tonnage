// Diameters where two elements of a stack meet (docs/KERNEL.md §16.15, PRD §8.2, Q32, ADR-0116). Two rules on the
// same joint test: a joint whose walls cannot be welded together is a warning, and an edit of one element's
// diameter carries over to the elements it was joined to. Pure geometry, lengths mm; no weights.
import type { Element, ElementType } from '../model/equipment';
import type { Diagnostic } from '../model/lines';

/** Offset (mm on diameter) two walls may have and still count as lined up: rounding of ID, OD or mean alignment. */
export const JOINT_TOLERANCE_MM = 3;
/** Gap (mm on diameter) allowed between a skirt or a dividing head and the wall it is fillet-welded to. */
export const LAP_TOLERANCE_MM = 20;

interface Wall {
  id: number;
  od: number;
}

type End = 'start' | 'end';

const HEADS: readonly ElementType[] = ['head-hemi', 'head-ellip', 'head-tori', 'head-flat'];
const isHead = (e: Element) => HEADS.includes(e.type);
const isTapered = (e: Element) => (e.type === 'cone' || e.type === 'skirt') && e.diameter2 !== undefined;

const endField = (e: Element, end: End): 'diameter' | 'diameter2' =>
  end === 'end' && isTapered(e) ? 'diameter2' : 'diameter';

/** Inside and outside diameter of an element at one end, mm. */
function wallAt(e: Element, end: End): Wall {
  const d = e[endField(e, end)] ?? 0;
  return e.diameterBasis === 'OD' ? { id: d - 2 * e.thickness, od: d } : { id: d, od: d + 2 * e.thickness };
}

/** One joint of a stack: the end of `a` (nearer the start of the stack) meets the end of `b`. */
interface Joint {
  a: number;
  aEnd: End;
  b: number;
  bEnd: End;
}

/**
 * The joints of a stack: each element with the next one. The last of the leading skirts meets the first other
 * element, or the top of it when that is a cone widening upwards (a hopper stands inside its skirt, ADR-0084).
 */
function jointsOf(elements: readonly Element[]): Joint[] {
  const joints: Joint[] = [];
  const firstOther = elements.findIndex((e) => e.type !== 'skirt');
  for (let i = 0; i + 1 < elements.length; i++) {
    const next = elements[i + 1]!;
    const hopper =
      i + 1 === firstOther &&
      next.type === 'cone' &&
      next.diameter2 !== undefined &&
      next.diameter2 > next.diameter;
    joints.push({ a: i, aEnd: 'end', b: i + 1, bEnd: hopper ? 'end' : 'start' });
  }
  return joints;
}

const known = (w: Wall) => w.id > 0 && w.od > w.id;
const within = (a: Wall, b: Wall, tol: number) => a.id >= b.id - tol && a.od <= b.od + tol;

/**
 * Whether the walls of a joint line up (KERNEL §16.15). `undefined` when the joint is not judged: a girth flange or a
 * whole sphere on either side, or a size still missing.
 */
function linedUp(elements: readonly Element[], j: Joint): boolean | undefined {
  const a = elements[j.a]!;
  const b = elements[j.b]!;
  if ([a, b].some((e) => e.type === 'girth-flange' || e.type === 'sphere-shell')) return undefined;
  const wa = wallAt(a, j.aEnd);
  const wb = wallAt(b, j.bEnd);
  if (!known(wa) || !known(wb)) return undefined;
  if (a.type === 'skirt' || b.type === 'skirt') {
    if (a.type === b.type) return within(wa, wb, LAP_TOLERANCE_MM) || within(wb, wa, LAP_TOLERANCE_MM);
    const [skirt, body] = a.type === 'skirt' ? [wa, wb] : [wb, wa];
    return skirt.id <= body.od + LAP_TOLERANCE_MM && skirt.od >= body.id - LAP_TOLERANCE_MM;
  }
  if (within(wa, wb, JOINT_TOLERANCE_MM) || within(wb, wa, JOINT_TOLERANCE_MM)) return true;
  if (Math.abs((wa.id + wa.od) / 2 - (wb.id + wb.od) / 2) <= JOINT_TOLERANCE_MM) return true;
  // A flat cover may be larger than the shell it closes.
  if (a.type === 'head-flat' && wa.od >= wb.id - JOINT_TOLERANCE_MM) return true;
  if (b.type === 'head-flat' && wb.od >= wa.id - JOINT_TOLERANCE_MM) return true;
  // A head between two shells may sit inside the shell (ADR-0099).
  const inside = (head: Wall, shell: Wall) =>
    head.od <= shell.od + JOINT_TOLERANCE_MM && head.od >= shell.id - LAP_TOLERANCE_MM;
  const first = elements.findIndex((e) => e.type !== 'skirt');
  const last = elements.length - 1;
  if (isHead(a) && j.a > first && inside(wa, wb)) return true;
  if (isHead(b) && j.b < last && inside(wb, wa)) return true;
  return false;
}

const NAMES: Partial<Record<ElementType, string>> = {
  shell: 'shell',
  spool: 'spool',
  cone: 'cone',
  skirt: 'skirt',
};
const nameOf = (e: Element, i: number) => `${NAMES[e.type] ?? 'head'} (element ${i + 1})`;
const mm = (v: number) => String(Math.round(v * 10) / 10);

/**
 * `element.diameter-mismatch` warnings (KERNEL §16.15): one per joint whose walls do not line up, on the element that
 * is not the shell where there is one. Diameters mm.
 */
export function jointDiagnostics(elements: readonly Element[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const j of jointsOf(elements)) {
    if (linedUp(elements, j) !== false) continue;
    const a = elements[j.a]!;
    const b = elements[j.b]!;
    // Report on the part that usually follows: the head, cone or skirt rather than the shell.
    const onA = a.type !== 'shell' && (b.type === 'shell' || a.type === 'skirt');
    const [e, i, end, o, k, oEnd] = onA ? [a, j.a, j.aEnd, b, j.b, j.bEnd] : [b, j.b, j.bEnd, a, j.a, j.aEnd];
    const we = wallAt(e, end);
    const wo = wallAt(o, oEnd);
    const text = nameOf(e, i);
    out.push({
      severity: 'warning',
      code: 'element.diameter-mismatch',
      message:
        `The ${text} does not fit the ${nameOf(o, k)}: ` +
        `ID ${mm(we.id)}, OD ${mm(we.od)} mm against ID ${mm(wo.id)}, OD ${mm(wo.od)} mm. Check the diameters.`,
      sourceId: e.id,
      path: `body.elements.${i}.${endField(e, end)}`,
    });
  }
  return out;
}

/** A diameter that followed an edit: `from` and `to` in the element's own basis, mm. */
export interface FollowedDiameter {
  elementId: string;
  index: number;
  field: 'diameter' | 'diameter2';
  from: number;
  to: number;
}

/**
 * Carries an edited diameter to the elements joined to it (KERNEL §16.15, PRD Q32). `before` and `after` are the stack on
 * either side of one edit, matched by id. From each element whose diameter at an end changed, a neighbour that was
 * lined up with it before and was not itself edited moves by the same amount (its own basis: a neighbour given by
 * OD follows the OD), and so on along the stack until a joint that was not lined up, or a tapered element, whose
 * far end stays. Returns the new stack and what moved, in stack order; `after` itself when nothing did.
 */
export function followDiameters(
  before: readonly Element[],
  after: readonly Element[],
): { elements: Element[]; moved: FollowedDiameter[] } {
  const oldIndex = new Map(before.map((e, i) => [e.id, i]));
  const elements = [...after];
  const old = (i: number): Element | undefined => {
    const k = oldIndex.get(after[i]!.id);
    return k === undefined ? undefined : before[k];
  };
  const wallChanged = (i: number, end: End): { id: number; od: number } | undefined => {
    const was = old(i);
    if (!was || was.type !== after[i]!.type) return undefined;
    const w0 = wallAt(was, end);
    const w1 = wallAt(elements[i]!, end);
    if (!known(w0) || !known(w1)) return undefined;
    const d = { id: w1.id - w0.id, od: w1.od - w0.od };
    return d.id === 0 && d.od === 0 ? undefined : d;
  };
  const edited = new Set<number>();
  after.forEach((e, i) => {
    if (old(i) !== e && (wallChanged(i, 'start') || wallChanged(i, 'end'))) edited.add(i);
  });

  const joints = jointsOf(after);
  const oldJoints = new Map(
    jointsOf(before).map((j) => [`${before[j.a]!.id}\u0000${before[j.b]!.id}`, j] as const),
  );
  const moved: FollowedDiameter[] = [];
  const queue = [...edited];
  const done = new Set(edited);
  while (queue.length > 0) {
    const i = queue.shift()!;
    for (const j of joints) {
      if (j.a !== i && j.b !== i) continue;
      const [n, end, nEnd] = j.a === i ? [j.b, j.aEnd, j.bEnd] : [j.a, j.bEnd, j.aEnd];
      if (done.has(n)) continue;
      const was = oldJoints.get(`${after[j.a]!.id}\u0000${after[j.b]!.id}`);
      if (!was || linedUp(before, was) !== true) continue;
      const delta = wallChanged(i, end);
      if (!delta) continue;
      const e = elements[n]!;
      const by = e.diameterBasis === 'OD' ? delta.od : delta.id;
      if (by === 0) continue;
      const field = endField(e, nEnd);
      const from = e[field] ?? 0;
      const to = from + by;
      if (!(to > 0)) continue;
      elements[n] = { ...e, [field]: to };
      moved.push({ elementId: e.id, index: n, field, from, to });
      done.add(n);
      queue.push(n);
    }
  }
  if (moved.length === 0) return { elements: after as Element[], moved };
  moved.sort((x, y) => x.index - y.index);
  return { elements, moved };
}
