// One main material (PRD Q32, ADR-0117): the plate chosen for an equipment also sets its flanges, pipe, fittings and
// bolting, and leaves the skirt and the supports in carbon steel. Everything set here is an ordinary value the user
// can change afterwards in Settings, Elements or Supports; nothing is applied to an issued or imported document.
import {
  mainMaterialDefaults,
  type Element,
  type Equipment,
  type MaterialForm,
  type MaterialSpec,
  type SupportItem,
} from '@oet/tonnage-core';
import { DEFAULT_FORM_DEFAULTS } from '../store/defaults';

type FormDefaults = Readonly<Partial<Record<MaterialForm, string>>>;

const CARBON_STEEL = 'cs';

/**
 * The plate spec a skirt or support is made of when the equipment's own plate is not carbon steel: the project's plate
 * if that is carbon steel, else the app's default. `undefined` when the plate is carbon steel (nothing to set) or
 * the specs are not loaded.
 */
export function supportSpecId(
  specs: readonly MaterialSpec[],
  plateId: string | undefined,
  project: FormDefaults,
): string | undefined {
  const plate = specs.find((s) => s.id === plateId);
  if (!plate || plate.familyId === CARBON_STEEL) return undefined;
  return [project.plate, DEFAULT_FORM_DEFAULTS.plate].find((id) =>
    specs.some((s) => s.id === id && s.familyId === CARBON_STEEL),
  );
}

export const effectivePlate = (e: Equipment, project: FormDefaults): string | undefined =>
  e.formDefaultsOverride?.plate ?? project.plate;

/** `supportSpecId` for an equipment as it stands. */
export const supportSpecOf = (e: Equipment, specs: readonly MaterialSpec[], project: FormDefaults) =>
  supportSpecId(specs, effectivePlate(e, project), project);

const skirtIn = (e: Element, spec: string): Element =>
  e.type === 'skirt' && e.materialSpecId === undefined ? { ...e, materialSpecId: spec } : e;

const supportIn = (s: SupportItem, spec: string): SupportItem =>
  s.part.materialSpecId === undefined ? { ...s, part: { ...s.part, materialSpecId: spec } } : s;

/**
 * The equipment with the forms, skirt and supports that go with its plate. A form the user set to something else than
 * what `before` (the plate it had) implied is kept; a skirt or support with its own material is kept.
 */
export function withMainMaterial(
  e: Equipment,
  specs: readonly MaterialSpec[],
  project: FormDefaults,
  before?: string | undefined,
): Equipment {
  const plate = specs.find((s) => s.id === effectivePlate(e, project));
  if (!plate) return e;
  const old = specs.find((s) => s.id === before);
  const oldDefaults = old ? mainMaterialDefaults(specs, old, project).defaults : {};
  const next: Partial<Record<MaterialForm, string>> = { ...e.formDefaultsOverride };
  for (const [form, id] of Object.entries(oldDefaults) as [MaterialForm, string][])
    if (next[form] === id) delete next[form];
  const wanted = mainMaterialDefaults(specs, plate, project).defaults;
  for (const [form, id] of Object.entries(wanted) as [MaterialForm, string][]) next[form] ??= id;

  const { formDefaultsOverride: _drop, ...rest } = e;
  const out: Equipment = Object.keys(next).length > 0 ? { ...rest, formDefaultsOverride: next } : rest;
  const support = supportSpecId(specs, plate.id, project);
  if (support === undefined) return out;
  const body =
    out.body.kind === 'vessel' || out.body.kind === 'exchanger'
      ? { ...out.body, elements: out.body.elements.map((x) => skirtIn(x, support)) }
      : out.body;
  return { ...out, body, supports: out.supports.map((s) => supportIn(s, support)) };
}
