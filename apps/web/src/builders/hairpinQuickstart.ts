// Hairpin / double-pipe template (PRD §9.7, §11, ADR-0087): a short form → a hairpin equipment over the piping list,
// a vessel body with no elements and three pipe runs, every value editable afterwards on the Piping/coils tab:
// - inner pipe (tube side): two legs of leg length + 2 × the inner pipe's reach beyond the outer pipe, one return
//   bend, two flanges (inlet, outlet) and two flange pairs (the bend bolted to each leg);
// - outer pipe (shell side): two legs, the annulus round the inner pipe, four closure rings;
// - annulus nozzles and crossover (shell side): four stubs, one return bend between the legs, two flanges.
// Inputs only: the kernel weighs the runs and computes both sides (KERNEL §16.9, §16.13).
import type { Equipment, LiquidSpec, PipingItem } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { createEquipment } from '../store/defaults';

/** How far the inner pipe runs past each end of the outer pipe (through the closure to its flange or bend), mm. */
export const HAIRPIN_INNER_REACH_MM = 150;
/** Length of one annulus nozzle or crossover stub, mm (four per hairpin). */
export const HAIRPIN_STUB_MM = 150;

/** The fields of the hairpin form. Lengths mm, densities kg/m³, NPS as numbers, schedules as labels. */
export interface HairpinQuickStartInput {
  tag: string;
  /** Outer pipe length of one leg. */
  legLength: number;
  innerNps: number;
  innerSchedule: string;
  outerNps: number;
  outerSchedule: string;
  /** Annulus nozzles and crossover; the inner pipe's schedule. */
  nozzleNps: number;
  flangeClass: number;
  closureThickness: number;
  tubeDensity: number;
  shellDensity: number;
}
export type HairpinQuickStartField = keyof HairpinQuickStartInput;
export type HairpinQuickStartErrors = Partial<Record<HairpinQuickStartField, string>>;

/**
 * Form values the dialog opens with: the hairpin-double-pipe reference case (NPS 2 SCH 40 in NPS 4 SCH 40, two 6 m
 * legs, NPS 2 annulus nozzles, class 150 WN flanges, 10 mm closures), water on both sides. Product choices, open for
 * review (ADR-0087).
 */
export function defaultHairpinQuickStart(tag = ''): HairpinQuickStartInput {
  return {
    tag,
    legLength: 6000,
    innerNps: 2,
    innerSchedule: '40',
    outerNps: 4,
    outerSchedule: '40',
    nozzleNps: 2,
    flangeClass: 150,
    closureThickness: 10,
    tubeDensity: 1000,
    shellDensity: 1000,
  };
}

/** Field → message for every value that cannot build a hairpin; `{}` when the form can be created. */
export function validateHairpinQuickStart(input: HairpinQuickStartInput): HairpinQuickStartErrors {
  const errors: HairpinQuickStartErrors = {};
  const positive = (field: HairpinQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  positive('legLength', input.legLength);
  positive('innerNps', input.innerNps);
  positive('outerNps', input.outerNps);
  positive('nozzleNps', input.nozzleNps);
  positive('closureThickness', input.closureThickness);
  if (!(Number.isFinite(input.tubeDensity) && input.tubeDensity >= 0))
    errors.tubeDensity = t('template.hairpin.error.density');
  if (!(Number.isFinite(input.shellDensity) && input.shellDensity >= 0))
    errors.shellDensity = t('template.hairpin.error.density');
  if (!(Number.isInteger(input.flangeClass) && input.flangeClass > 0))
    errors.flangeClass = t('template.hairpin.error.flangeClass');
  if (input.innerSchedule.trim() === '') errors.innerSchedule = t('template.hairpin.error.schedule');
  if (input.outerSchedule.trim() === '') errors.outerSchedule = t('template.hairpin.error.schedule');
  if (errors.innerNps === undefined && errors.outerNps === undefined && !(input.innerNps < input.outerNps))
    errors.outerNps = t('template.hairpin.error.outerNps');
  return errors;
}

export interface HairpinQuickStartContext {
  newId: () => string;
  subCategoryId: string;
}

/** The three piping runs of a hairpin (ids from `newId`). */
export function hairpinRuns(input: HairpinQuickStartInput, newId: () => string): PipingItem[] {
  const flange = { cls: input.flangeClass, type: 'WN' as const };
  const common = { location: 'external' as const, shopFitted: true };
  const innerId = newId();
  return [
    {
      id: innerId,
      kind: 'run',
      ...common,
      label: t('template.hairpin.run.inner'),
      nps: input.innerNps,
      schedule: input.innerSchedule.trim(),
      length: 2 * (input.legLength + 2 * HAIRPIN_INNER_REACH_MM),
      fittings: { returnBend: 1, flange: 2, flangePair: 2 },
      flange,
      side: 'tube',
    },
    {
      id: newId(),
      kind: 'run',
      ...common,
      label: t('template.hairpin.run.outer'),
      nps: input.outerNps,
      schedule: input.outerSchedule.trim(),
      length: 2 * input.legLength,
      annulusOf: innerId,
      closures: { count: 4, thickness: input.closureThickness },
      side: 'shell',
    },
    {
      id: newId(),
      kind: 'run',
      ...common,
      label: t('template.hairpin.run.nozzles'),
      nps: input.nozzleNps,
      schedule: input.innerSchedule.trim(),
      length: 4 * HAIRPIN_STUB_MM,
      fittings: { returnBend: 1, flange: 2 },
      flange,
      side: 'shell',
    },
  ];
}

/** A hairpin equipment from the form. Call only when `validateHairpinQuickStart` is `{}`. */
export function hairpinQuickStartEquipment(
  input: HairpinQuickStartInput,
  ctx: HairpinQuickStartContext,
): Equipment {
  const base = createEquipment({ newId: ctx.newId, subCategoryId: ctx.subCategoryId, tag: input.tag.trim() });
  const liquids: LiquidSpec[] = [
    { side: 'tube', density: input.tubeDensity },
    { side: 'shell', density: input.shellDensity },
  ];
  return {
    ...base,
    type: 'hairpin',
    body: { kind: 'vessel', orientation: 'horizontal', elements: [] },
    piping: hairpinRuns(input, ctx.newId),
    liquids,
    hydrotest: { shopFill: 'full', siteFill: 'full' },
  };
}
