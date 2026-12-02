// Storage sphere template (PRD §11, ADR-0083): a short form → a sphere equipment (one sphere shell, columns from the
// section datasets, X-bracing), every value editable afterwards (shell on the Elements tab, columns and bracing on the
// Supports tab). Column count and equator height prefill from the kernel's `sphereDefaultSupports` (a stated rule,
// Review issue #141); inputs only, the kernel weighs.
import { sphereDefaultSupports, type Equipment, type SphereSupports } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { createEquipment } from '../store/defaults';

/** The fields of the sphere form. Lengths mm. */
export interface SphereQuickStartInput {
  tag: string;
  insideDiameter: number;
  thickness: number;
  columnCount: number;
  /** `section.*` designation of the columns. */
  columnSection: string;
  /** Sphere centre above the column bases. */
  equatorHeight: number;
  /** `section.*` designation of the X-bracing; blank = no bracing. */
  bracingSection: string;
}
export type SphereQuickStartField = keyof SphereQuickStartInput;
export type SphereQuickStartErrors = Partial<Record<SphereQuickStartField, string>>;

/**
 * Form values the dialog opens with: a 12 m sphere 40 mm thick (the sphere-storage reference case), its column count
 * and equator height from `sphereDefaultSupports`, IS 808 sections the vendored `section.is` lists (product choices,
 * ADR-0083, Review issue #141).
 */
export function defaultSphereQuickStart(tag = ''): SphereQuickStartInput {
  const base = { insideDiameter: 12000, thickness: 40 };
  return {
    tag,
    ...base,
    // A positive OD always has a default; the zeros only satisfy the type.
    columnCount: 0,
    equatorHeight: 0,
    ...sphereSupportDefaults(base.insideDiameter, base.thickness),
    columnSection: 'ISHB 450',
    bracingSection: 'ISA 100X100X10',
  };
}

/** Column count and equator height for an ID and t (OD = ID + 2t), from the kernel rule; `{}` when it has none. */
export function sphereSupportDefaults(
  insideDiameter: number,
  thickness: number,
): Partial<Pick<SphereQuickStartInput, 'columnCount' | 'equatorHeight'>> {
  const d = sphereDefaultSupports(insideDiameter + 2 * thickness);
  return d ? { columnCount: d.columnCount, equatorHeight: d.equatorHeightMm } : {};
}

/** Field → message for every value that cannot build a sphere; `{}` when the form can be created. */
export function validateSphereQuickStart(input: SphereQuickStartInput): SphereQuickStartErrors {
  const errors: SphereQuickStartErrors = {};
  const positive = (field: SphereQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  positive('insideDiameter', input.insideDiameter);
  positive('thickness', input.thickness);
  positive('equatorHeight', input.equatorHeight);
  if (!(Number.isInteger(input.columnCount) && input.columnCount >= 3 && input.columnCount <= 64))
    errors.columnCount = t('template.sphere.error.columnCount');
  if (input.columnSection.trim() === '') errors.columnSection = t('template.sphere.error.section');
  return errors;
}

export interface SphereQuickStartContext {
  newId: () => string;
  subCategoryId: string;
}

/** A sphere equipment from the form. Call only when `validateSphereQuickStart` is `{}`. */
export function sphereQuickStartEquipment(
  input: SphereQuickStartInput,
  ctx: SphereQuickStartContext,
): Equipment {
  const base = createEquipment({ newId: ctx.newId, subCategoryId: ctx.subCategoryId, tag: input.tag.trim() });
  const bracing = input.bracingSection.trim();
  const sphere: SphereSupports = {
    equatorHeight: input.equatorHeight,
    columns: { sectionId: input.columnSection.trim(), count: input.columnCount },
    ...(bracing !== '' && { bracing: { sectionId: bracing } }),
  };
  return {
    ...base,
    type: 'sphere',
    body: {
      kind: 'vessel',
      orientation: 'vertical',
      elements: [
        {
          id: ctx.newId(),
          type: 'sphere-shell',
          diameterBasis: 'ID',
          diameter: input.insideDiameter,
          thickness: input.thickness,
        },
      ],
      sphere,
    },
    // A storage sphere is field-erected: no shop test, the site test fills it (ADR-0075, ADR-0083).
    hydrotest: { shopFill: 'none', siteFill: 'full' },
  };
}
