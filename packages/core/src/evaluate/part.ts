// One part use weighed on its own (docs/KERNEL.md §16.11, PRD §12.6 test harness, ADR-0050): the part authoring
// screen previews a draft part at entered binding values ("evaluate at shell ID = 3000") without an equipment.
// Same materials, dataset rows and pack tables as evaluateEquipment. Pure; never throws.
import { fmtSig } from '../geometry/format';
import { sumLineMass } from '../geometry/primitives';
import { createDatasetResolver } from '../datasets/resolve';
import { createMaterialResolver } from '../materials/resolve';
import type { Diagnostic, PrimitiveResult } from '../model/lines';
import type { Part } from '../model/parts';
import { compilePart, type CompiledPart } from '../parts/compile';
import { expandPart, type BindingValues, type ExpandedPart, type PartUse } from '../parts/expand';
import type { Equipment } from '../model/equipment';
import type { EvaluationContext } from './equipment';
import { withInstanceMaterial } from './instanceMaterial';
import { evaluatePrimitive, localPrimitiveId } from './primitive';

export interface PartEvaluationOptions {
  /** Values of the equipment properties bound inputs read (`shell.ID` mm, `nozzle.NPS`, `equipment.emptyKg` kg…). */
  bindings?: BindingValues | undefined;
  /** Line id and prefix of the derived primitive ids (`<id>:<primitive id>`). Default `preview`. */
  id?: string | undefined;
  /** The equipment's own form-defaults, so the part weighs what it does on that equipment. */
  formDefaults?: Equipment['formDefaultsOverride'];
}

export interface PartEvaluation {
  /** Resolved inputs (value and source), basis lines and provenance of the expansion (KERNEL §15.4). */
  expansion: ExpandedPart;
  /** One per part primitive, in part order: signed kg × qty, area, length, material, basis. */
  primitives: PrimitiveResult[];
  /** Σ primitives, floored at 0 (KERNEL §1 line rule), kg. */
  finishedKg: number;
  /** As an evaluated line's basis: `<id>: <basis>; … ⇒ <kg> kg`. */
  basis: string;
  /** Compile, input, material, geometry and line diagnostics, in that order. */
  diagnostics: Diagnostic[];
}

/**
 * Weigh one use of `part` (which need not be in any library: a draft being authored) with the context's
 * material library (project form-defaults), datasets and the pack tables of the packs the project references
 * (KERNEL §16.11). Bound inputs take their values from `options.bindings`; there is no second pass for
 * `equipment.*Kg`, the caller enters those like any other binding. Masses kg, areas m², lengths m.
 */
export function evaluatePart(
  ctx: EvaluationContext,
  part: Part | CompiledPart,
  use: PartUse,
  options: PartEvaluationOptions = {},
): PartEvaluation {
  const id = options.id ?? 'preview';
  const compiled = 'issues' in part ? part : compilePart(part, { tables: ctx.parts.tables });
  const expansion = expandPart(compiled, use, { idPrefix: id, bindings: options.bindings });
  withInstanceMaterial(ctx.materials, expansion.primitives, use.materialSpecId);
  const resolveMaterial = createMaterialResolver(ctx.materials, {
    project: ctx.project.settings.formDefaults,
    equipment: options.formDefaults,
  });
  const resolvers = createDatasetResolver(ctx.datasetIndex, ctx.datasetLayers).geometryResolvers();
  const diagnostics: Diagnostic[] = [...expansion.diagnostics];
  const primitives: PrimitiveResult[] = [];
  for (const p of expansion.primitives) {
    const o = evaluatePrimitive(p, id, { resolveMaterial, resolvers });
    diagnostics.push(...o.diagnostics);
    primitives.push(o.result);
  }
  const sum = sumLineMass(
    id,
    primitives.map((p) => p.finishedKg),
  );
  diagnostics.push(...sum.diagnostics);
  let basis: string;
  if (primitives.length === 0) basis = 'no primitives → 0 kg';
  else if (primitives.length === 1) basis = primitives[0]!.basis;
  else
    basis = `${primitives.map((p) => `${localPrimitiveId(id, p.id)}: ${p.basis}`).join('; ')} ⇒ ${fmtSig(sum.finishedKg)} kg`;
  return { expansion, primitives, finishedKg: sum.finishedKg, basis, diagnostics };
}
