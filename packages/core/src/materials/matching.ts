// The spec of another product form that goes with a given one (docs/KERNEL.md §14.6, PRD §14, ADR-0117): choosing
// SA-240 316/316L for the plate means SA-182 F316L flanges, SA-312 TP316L pipe and SA-193 B8M studs. Pure.
import type { MaterialForm } from '../model/scalars';
import type { MaterialSpec } from '../model/settings';
import { normalizeMaterialName } from './library';

/** The forms one main material sets (PRD Q32): tubes, castings and structural sections stay their own choice. */
export const MAIN_MATERIAL_FORMS = [
  'forging',
  'pipe',
  'fitting',
  'bolting',
] as const satisfies readonly MaterialForm[];

/** Duplex plates are named by UNS number and their forgings by ASTM A182 F-grade: the pairs that go together. */
const GRADE_PAIRS: Readonly<Record<string, string>> = { '31803': '51', '32205': '51', '32750': '53' };

/** Grade numbers in a spec name, without the standard's own number: `SA-387 Gr.11` → 11, `SA-182 F316L` → 316. */
function grades(spec: MaterialSpec): Set<string> {
  const text = spec.name.replace(/^\s*(?:S?[AB]|IS)[\s-]*\d+/i, '');
  const out = new Set(text.match(/\d+/g) ?? []);
  for (const g of [...out]) if (GRADE_PAIRS[g]) out.add(GRADE_PAIRS[g]);
  return out;
}

/**
 * The spec made as `form` that goes with `spec` (KERNEL §14.6): `spec` itself when that is its form; else, among the
 * specs of its family in that form, the one of the same name (Monel 400), else the first sharing a grade number
 * (Gr.22 → F22), else the only one there is. `undefined` when the family has none or the choice is not clear.
 */
export function matchingSpec(
  specs: readonly MaterialSpec[],
  spec: MaterialSpec,
  form: MaterialForm,
): MaterialSpec | undefined {
  if (spec.form === form) return spec;
  const candidates = specs.filter((s) => s.familyId === spec.familyId && s.form === form);
  const name = normalizeMaterialName(spec.name);
  const own = grades(spec);
  return (
    candidates.find((s) => normalizeMaterialName(s.name) === name) ??
    candidates.find((s) => [...grades(s)].some((g) => own.has(g))) ??
    (candidates.length === 1 ? candidates[0] : undefined)
  );
}

/**
 * Form-defaults that go with a main plate material (KERNEL §14.6): for each form of `MAIN_MATERIAL_FORMS` whose
 * `current` default is of another family, the matching spec. `missing` lists the forms that family has no clear spec
 * for; they keep their current default and evaluation reports it (`material.default-differs`).
 */
export function mainMaterialDefaults(
  specs: readonly MaterialSpec[],
  plate: MaterialSpec,
  current: Readonly<Partial<Record<MaterialForm, string>>>,
): { defaults: Partial<Record<MaterialForm, string>>; missing: MaterialForm[] } {
  const defaults: Partial<Record<MaterialForm, string>> = {};
  const missing: MaterialForm[] = [];
  for (const form of MAIN_MATERIAL_FORMS) {
    const now = specs.find((s) => s.id === current[form]);
    if (now && now.familyId === plate.familyId) continue;
    const match = matchingSpec(specs, plate, form);
    if (match) defaults[form] = match.id;
    else missing.push(form);
  }
  return { defaults, missing };
}
