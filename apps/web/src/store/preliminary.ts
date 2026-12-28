// Keeps the preliminary thicknesses up to date (ADR-0138, ADR-0140): after every edit the kernel fills what the app
// fills, in the same undo step. Nothing is worked out here; the kernel's `settlePreliminaryThickness` decides.
import {
  createEvaluationContext,
  settlePreliminaryThickness,
  type EvaluationContext,
  type EvaluationEnvironment,
  type ProjectDoc,
} from '@oet/tonnage-core';

let last:
  | {
      settings: ProjectDoc['settings'];
      scoped: ProjectDoc['scoped'];
      env: EvaluationEnvironment;
      ctx: EvaluationContext;
    }
  | undefined;

/** The libraries of a project, built once while its settings, own parts and tables stay the same. */
export function contextFor(doc: ProjectDoc, env: EvaluationEnvironment): EvaluationContext {
  if (!last || last.settings !== doc.settings || last.scoped !== doc.scoped || last.env !== env)
    last = { settings: doc.settings, scoped: doc.scoped, env, ctx: createEvaluationContext(doc, env) };
  return last.ctx;
}

const isFilled = (e: ProjectDoc['equipment'][number]): boolean =>
  e.design !== undefined ||
  (e.body.kind === 'tank'
    ? e.body.courses.some((c) => c.autoThickness !== undefined)
    : 'elements' in e.body && e.body.elements.some((x) => x.autoThickness !== undefined));

/** `after` with the thicknesses the app fills worked out again; the same object when nothing changed. */
export function settleProject(
  before: ProjectDoc | undefined,
  after: ProjectDoc,
  env: EvaluationEnvironment,
): ProjectDoc {
  const all = !before || before.settings !== after.settings || before.scoped !== after.scoped;
  if (!all && before.equipment === after.equipment) return after;
  const old = new Map(before?.equipment.map((e) => [e.id, e]));
  let changed = false;
  const equipment = after.equipment.map((e) => {
    const was = old.get(e.id);
    if ((!all && was === e) || !isFilled(e)) return e;
    const next = settlePreliminaryThickness(contextFor(after, env), was, e);
    if (next !== e) changed = true;
    return next;
  });
  return changed ? { ...after, equipment } : after;
}
