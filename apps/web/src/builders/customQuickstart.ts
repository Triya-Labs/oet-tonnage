// Custom equipment template (PRD §11, ADR-0081): no builder, a lump weight per bucket, a maturity tag and notes — for
// air coolers, plate exchangers and packaged items. The kernel turns each lump into one `fixed` line in its own
// bucket (KERNEL §16.2) and the maturity allowance applies to it like any other line. Inputs only: nothing here weighs.
import { BUCKETS, type Bucket, type Equipment, type Maturity } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { createEquipment } from '../store/defaults';

/** The fields of the custom form. Lumps kg, per bucket; a bucket left out is not weighed (no line, no allowance). */
export interface CustomQuickStartInput {
  tag: string;
  /** What the item is (`CustomBody.description`). */
  description: string;
  lump: Partial<Record<Bucket, number>>;
  maturity: Maturity;
  notes: string;
}
export type CustomQuickStartField = 'tag' | 'lump' | `lump.${Bucket}`;
export type CustomQuickStartErrors = Partial<Record<CustomQuickStartField, string>>;

/** The form opens empty on Datasheet, the least mature tag (the largest allowance until the user says otherwise). */
export function defaultCustomQuickStart(tag = ''): CustomQuickStartInput {
  return { tag, description: '', lump: {}, maturity: 'datasheet', notes: '' };
}

/** Field → message for every value that cannot build the equipment; `{}` when the form can be created. */
export function validateCustomQuickStart(input: CustomQuickStartInput): CustomQuickStartErrors {
  const errors: CustomQuickStartErrors = {};
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  for (const b of BUCKETS) {
    const kg = input.lump[b];
    if (kg !== undefined && !(Number.isFinite(kg) && kg >= 0))
      errors[`lump.${b}`] = t('quickstart.error.notNegative');
  }
  if (!BUCKETS.some((b) => input.lump[b] !== undefined)) errors.lump = t('template.custom.error.noWeight');
  return errors;
}

export interface CustomQuickStartContext {
  newId: () => string;
  subCategoryId: string;
}

/** A custom equipment from the form. Call only when `validateCustomQuickStart` is `{}`. */
export function customQuickStartEquipment(
  input: CustomQuickStartInput,
  ctx: CustomQuickStartContext,
): Equipment {
  const base = createEquipment({ newId: ctx.newId, subCategoryId: ctx.subCategoryId, tag: input.tag.trim() });
  const description = input.description.trim();
  const notes = input.notes.trim();
  const lump: Partial<Record<Bucket, number>> = {};
  for (const b of BUCKETS) {
    const kg = input.lump[b];
    if (kg !== undefined) lump[b] = kg;
  }
  return {
    ...base,
    maturity: input.maturity,
    ...(notes !== '' ? { notes } : {}),
    body: { kind: 'custom', lump, ...(description !== '' ? { description } : {}) },
  };
}
