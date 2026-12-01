// What the pickers offer (ADR-0049): material specs and parts from every scope, layered the way the kernel
// resolves them (KERNEL §14.1, §15.5), so a picker never lists an id the evaluation would not use.
import {
  materialCatalogFromDataset,
  type EvaluationEnvironment,
  type MaterialSpec,
  type PackRef,
  type Part,
} from '@oet/tonnage-core';
import { usedPackParts } from '../packs/model';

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

/**
 * Every part of every scope (built-in, the installed packs the project uses, library, project); the table
 * pickers group versions themselves.
 */
export function partChoices(
  env: EvaluationEnvironment | null,
  projectParts: readonly Part[] | undefined,
  packRefs?: readonly PackRef[] | undefined,
): Part[] {
  return [
    ...(env?.parts?.builtin ?? []),
    ...usedPackParts(env?.packs, packRefs),
    ...(env?.parts?.library ?? []),
    ...(projectParts ?? []),
  ];
}
