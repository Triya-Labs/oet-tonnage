// Settings in force for one equipment (docs/KERNEL.md §16.1, ARCHITECTURE §3 step 1, DATA-MODEL §2).
import type { RuleMatrix, ProjectSettings, SettingsOverride } from '../model/settings';

/**
 * Effective settings of one equipment: each field of `Equipment.settingsOverride` that is set replaces the
 * project's, and the rule matrix is overridden row by row. Allowance cells (`allowanceOverride`) and
 * form-defaults (`formDefaultsOverride`) have their own override fields and are applied where they are read
 * (`allowance/`, `materials/`). Returns a new object; the inputs are not modified. Implements KERNEL §16.1.
 */
export function resolveSettings(
  project: ProjectSettings,
  override: SettingsOverride | undefined,
): ProjectSettings {
  const ruleMatrix = {} as RuleMatrix;
  for (const [row, flags] of Object.entries(project.ruleMatrix) as [
    keyof RuleMatrix,
    RuleMatrix[keyof RuleMatrix],
  ][])
    ruleMatrix[row] = { ...flags };
  const out: ProjectSettings = { ...project, ruleMatrix };
  if (!override) return out;
  const { ruleMatrix: rows, ...rest } = override;
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  for (const [row, flags] of Object.entries(rows ?? {}) as [
    keyof RuleMatrix,
    RuleMatrix[keyof RuleMatrix] | undefined,
  ][]) {
    if (flags !== undefined) ruleMatrix[row] = { ...flags };
  }
  return out;
}
