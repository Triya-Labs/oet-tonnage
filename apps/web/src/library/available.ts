// What the pickers offer (ADR-0049): material specs and parts from every scope, layered the way the kernel
// resolves them (KERNEL §14.1, §15.5), so a picker never lists an id the evaluation would not use.
import {
  materialCatalogFromDataset,
  type EvaluationEnvironment,
  type MaterialSpec,
  type Part,
} from '@oet/tonnage-core';

/** The built-in specs: from `env.materials` when given, else from the `materials` dataset (ADR-0026). */
export function builtinSpecs(env: EvaluationEnvironment | null): readonly MaterialSpec[] {
  return (
    env?.materials?.builtin ??
    (env?.datasets ? materialCatalogFromDataset(env.datasets).catalog.builtin : undefined) ??
    []
  );
}

/** Specs layered built-in ← library ← project by id: a higher layer replaces a lower one in place. */
export function specChoices(
  env: EvaluationEnvironment | null,
  projectSpecs: readonly MaterialSpec[] | undefined,
): MaterialSpec[] {
  const byId = new Map<string, MaterialSpec>();
  for (const layer of [builtinSpecs(env), env?.materials?.library ?? [], projectSpecs ?? []])
    for (const s of layer) byId.set(s.id, s);
  return [...byId.values()];
}

/** Every part of every scope (built-in, library, project); the table pickers group versions themselves. */
export function partChoices(
  env: EvaluationEnvironment | null,
  projectParts: readonly Part[] | undefined,
): Part[] {
  return [...(env?.parts?.builtin ?? []), ...(env?.parts?.library ?? []), ...(projectParts ?? [])];
}
