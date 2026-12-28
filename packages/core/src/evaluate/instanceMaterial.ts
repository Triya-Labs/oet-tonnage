// The material of a whole part instance (docs/KERNEL.md §14.6): shared by the equipment evaluation and the preview of
// one part, so both weigh the same.
import { specById, type MaterialLibrary } from '../materials/library';
import { matchingSpec } from '../materials/matching';
import { defaultFormForKind } from '../materials/resolve';
import type { Primitive } from '../model/lines';

/**
 * Give each primitive without a material the spec of its form that goes with `specId`. Changes `primitives` in place.
 * False when `specId` is set but not in the library (nothing is changed).
 */
export function withInstanceMaterial(
  materials: MaterialLibrary,
  primitives: readonly Primitive[],
  specId: string | undefined,
): boolean {
  if (specId === undefined) return true;
  const spec = specById(materials, specId)?.spec;
  if (!spec) return false;
  const all = materials.specs.map((s) => s.spec);
  for (const p of primitives) {
    if (p.materialSpecId !== undefined) continue;
    const form = p.form ?? defaultFormForKind(p.kind, p.params);
    const match = form && matchingSpec(all, spec, form);
    if (match) p.materialSpecId = match.id;
  }
  return true;
}
