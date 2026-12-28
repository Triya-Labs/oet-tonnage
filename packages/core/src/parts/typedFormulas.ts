// Formulas an engineer types for the sizes of a part in use (docs/KERNEL.md §15.10, ADR-0133): the same language as the
// formulas inside a part, over the part's inputs and the vessel's main sizes.
import { parseExpression } from '../expr/parse';
import type { Binding, Part, PartInput } from '../model/parts';
import { compileFormulas, type CompiledPart, type PartIssue } from './compile';

/** Sizes of the vessel a formula can use although the part has no such input. */
export const VESSEL_INPUTS: readonly { name: string; label: string; binding: Binding }[] = [
  { name: 'Shell_ID', label: 'Shell ID', binding: 'shell.ID' },
  { name: 'Shell_OD', label: 'Shell OD', binding: 'shell.OD' },
  { name: 'Shell_thickness', label: 'Shell thickness', binding: 'shell.t' },
  { name: 'TL_to_TL', label: 'TL to TL', binding: 'body.length' },
];

/**
 * The part with some inputs worked out by typed formulas instead of its own. A vessel size a formula names becomes an
 * extra bound input. Problems (`expr.*`, `part.formula-cycle`, `part.formula-key`) are added to the part's issues and
 * the input keeps its automatic value. `unit` is the one the formulas were typed in, whatever the part's own is.
 */
export function withTypedFormulas(
  compiled: CompiledPart,
  formulas: Readonly<Record<string, string>> | undefined,
  unit?: Part['lengthUnit'],
): CompiledPart {
  const typed = Object.entries(formulas ?? {}).filter(([n]) =>
    compiled.part.inputs.some((i) => i.name === n),
  );
  if (typed.length === 0) return compiled;
  const own = new Map(typed);
  const inputs: PartInput[] = compiled.part.inputs.map((i) =>
    own.has(i.name) ? { ...i, formula: own.get(i.name)! } : i,
  );
  const names = [...inputs.map((i) => i.name), ...VESSEL_INPUTS.map((v) => v.name)];
  const used = new Set(
    typed.flatMap(([, text]) => {
      const p = parseExpression(text, { names });
      return p.ok ? p.expr.identifiers : [];
    }),
  );
  for (const v of VESSEL_INPUTS)
    if (used.has(v.name) && !inputs.some((i) => i.name === v.name))
      inputs.push({ name: v.name, label: v.label, unit: 'mm', default: 0, binding: v.binding });
  const part = { ...compiled.part, inputs };
  const all: PartIssue[] = [];
  const result = compileFormulas(part, all);
  const known = new Set(compiled.issues.map((i) => `${i.code} ${i.path}`));
  return {
    ...compiled,
    part,
    formulas: result,
    issues: [...compiled.issues, ...all.filter((i) => !known.has(`${i.code} ${i.path}`))],
    typedOver: compiled,
    typed: { inputs: new Set(own.keys()), unit },
  };
}
