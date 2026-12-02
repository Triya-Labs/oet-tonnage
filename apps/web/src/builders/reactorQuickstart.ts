// Jacketed reactor quick-start (PRD §11 template row "Vessel + jacket elements + closure rings; agitator and drive as
// loose weights; nozzle for agitator mount", ADR-0086): the vessel quick-start's stack and support plus a jacket round
// the bottom head, an agitator nozzle on the top head and two loose weights for the agitator and its drive. Inputs only:
// the kernel weighs (KERNEL §16.12, ADR-0085). Defaults the PRD does not state are product choices recorded in
// ADR-0086 and open for review (issue "Review: jacketed reactor quick-start defaults"). Agitator and drive masses and a
// limpet kg/m² have no dataset: they are user entries, never typed defaults. A dimple jacket without a kg/m² is weighed
// by the kernel from the preset.dimple sheet thickness (ADR-0097).
import type {
  AttachmentItem,
  Equipment,
  HeadType,
  JacketKind,
  NozzleRow,
  VesselJacket,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { lengthText } from '../app/unitText';
import type { UnitSystem } from '@oet/tonnage-core';
import { tf } from '../components/table/text';
import {
  quickStartEquipment,
  straightFlangeFor,
  type QuickStartContext,
  type QuickStartSupport,
} from './quickstart';

export type ReactorJacket = JacketKind | 'none';
export type ReactorSupport = Extract<QuickStartSupport, 'lugs' | 'legs' | 'skirt' | 'none'>;

/** The fields of the reactor form. Lengths mm, masses kg, kg/m². */
export interface ReactorQuickStartInput {
  tag: string;
  insideDiameter: number;
  /** Tangent line to tangent line. */
  tlToTl: number;
  shellThickness: number;
  headType: HeadType;
  headThickness: number;
  /** Plate spec id; the project plate form-default when unchanged. */
  plateSpecId: string;
  support: ReactorSupport;
  jacket: ReactorJacket;
  /** Top of the jacket above the bottom tangent line; the jacket covers the bottom head. */
  jacketHeight: number;
  /** Conventional: annular gap; dimple/limpet: mean channel depth. */
  jacketGap: number;
  /** Conventional jacket wall. */
  jacketThickness: number;
  /** Dimple/limpet: mass per covered area, kg/m² (entered; dimple 0 → the kernel's preset.dimple sheet, ADR-0097). */
  jacketKgPerM2: number;
  /** Agitator nozzle NPS on the top head. */
  agitatorNps: number;
  /** Agitator (shaft and impellers) and drive (motor and gearbox), kg; 0 until the vendor gives them. */
  agitatorKg: number;
  driveKg: number;
}
export type ReactorQuickStartField = keyof ReactorQuickStartInput;
export type ReactorQuickStartErrors = Partial<Record<ReactorQuickStartField, string>>;

export const REACTOR_SUPPORTS: readonly ReactorSupport[] = ['lugs', 'legs', 'skirt', 'none'];
export const REACTOR_JACKETS: readonly ReactorJacket[] = ['conventional', 'dimple', 'limpet', 'none'];
/** Agitator nozzle sizes offered; the neck is Sch 40, class 150 WN, no blind (the agitator flange closes it). */
export const REACTOR_AGITATOR_NPS: readonly number[] = [4, 6, 8, 10, 12, 14, 16];
export const REACTOR_AGITATOR_SCHEDULE = '40';
export const REACTOR_AGITATOR_CLASS = 150;
/** The jacket height default as a fraction of TL–TL (product choice, ADR-0086). */
export const REACTOR_JACKET_HEIGHT_FRACTION = 0.8;

/** Form values the dialog opens with (product choices, ADR-0086). */
export function defaultReactorQuickStart(tag = ''): ReactorQuickStartInput {
  const tlToTl = 3000;
  return {
    tag,
    insideDiameter: 2000,
    tlToTl,
    shellThickness: 12,
    headType: 'head-ellip',
    headThickness: 12,
    plateSpecId: '',
    support: 'lugs',
    jacket: 'conventional',
    jacketHeight: REACTOR_JACKET_HEIGHT_FRACTION * tlToTl,
    jacketGap: 50,
    jacketThickness: 8,
    jacketKgPerM2: 0,
    agitatorNps: 8,
    agitatorKg: 0,
    driveKg: 0,
  };
}

/** Field → message for every value that cannot build a reactor; `{}` when the form can be created. */
export function validateReactorQuickStart(
  input: ReactorQuickStartInput,
  unitSystem: UnitSystem = 'metric',
): ReactorQuickStartErrors {
  const errors: ReactorQuickStartErrors = {};
  const positive = (field: ReactorQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  const notNegative = (field: ReactorQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v >= 0)) errors[field] = t('quickstart.error.notNegative');
  };
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  positive('insideDiameter', input.insideDiameter);
  positive('shellThickness', input.shellThickness);
  positive('headThickness', input.headThickness);
  positive('tlToTl', input.tlToTl);
  const sf2 = 2 * straightFlangeFor(input.headType);
  if (errors.tlToTl === undefined && !(input.tlToTl > sf2))
    errors.tlToTl = tf('quickstart.error.tlToTl', { min: lengthText(sf2, unitSystem) });
  if (input.jacket !== 'none') {
    positive('jacketHeight', input.jacketHeight);
    if (errors.jacketHeight === undefined && errors.tlToTl === undefined && input.jacketHeight > input.tlToTl)
      errors.jacketHeight = tf('template.reactor.error.jacketHeight', {
        max: lengthText(input.tlToTl, unitSystem),
      });
    if (input.jacket === 'conventional') {
      positive('jacketGap', input.jacketGap);
      positive('jacketThickness', input.jacketThickness);
    } else {
      notNegative('jacketGap', input.jacketGap);
      if (input.jacket === 'limpet') positive('jacketKgPerM2', input.jacketKgPerM2);
      else notNegative('jacketKgPerM2', input.jacketKgPerM2);
    }
    // The jacket covers the bottom head, which must be dished (KERNEL §16.12).
    if (input.headType === 'head-flat') errors.headType = t('template.reactor.error.flatHead');
  }
  notNegative('agitatorKg', input.agitatorKg);
  notNegative('driveKg', input.driveKg);
  if (!REACTOR_AGITATOR_NPS.includes(input.agitatorNps)) errors.agitatorNps = t('quickstart.error.positive');
  return errors;
}

/** The jacket of the form: round the bottom head, from it to `jacketHeight` (ADR-0085, ADR-0086). */
export function reactorJacket(input: ReactorQuickStartInput, id: string): VesselJacket | undefined {
  if (input.jacket === 'none') return undefined;
  const common = { id, kind: input.jacket, bottomHead: true, top: input.jacketHeight } as const;
  if (input.jacket === 'conventional')
    return { ...common, gap: input.jacketGap, thickness: input.jacketThickness };
  return {
    ...common,
    ...(input.jacket === 'limpet' || input.jacketKgPerM2 > 0 ? { kgPerM2: input.jacketKgPerM2 } : {}),
    ...(input.jacketGap > 0 ? { gap: input.jacketGap } : {}),
  };
}

/** A complete reactor equipment (PRD §11). Call only when `validateReactorQuickStart` is `{}`. */
export function reactorQuickStartEquipment(input: ReactorQuickStartInput, ctx: QuickStartContext): Equipment {
  const vessel = quickStartEquipment(
    {
      tag: input.tag,
      orientation: 'vertical',
      insideDiameter: input.insideDiameter,
      shellThickness: input.shellThickness,
      tlToTl: input.tlToTl,
      headType: input.headType,
      headThickness: input.headThickness,
      plateSpecId: input.plateSpecId,
      support: input.support,
      insulationThickness: 0,
    },
    ctx,
  );
  if (vessel.body.kind !== 'vessel') return vessel;
  const elements = vessel.body.elements;
  const topHead = elements[elements.length - 1]!;
  const jacket = reactorJacket(input, ctx.newId());
  const nozzle: NozzleRow = {
    id: ctx.newId(),
    mark: 'A1',
    qty: 1,
    nps: input.agitatorNps,
    cls: REACTOR_AGITATOR_CLASS,
    flangeType: 'WN',
    schedule: REACTOR_AGITATOR_SCHEDULE,
    blind: false,
    davit: false,
    elementId: topHead.id,
  };
  const loose = (description: string, kg: number): AttachmentItem => ({
    id: ctx.newId(),
    loose: { description, kg, bucket: 'operating' },
  });
  return {
    ...vessel,
    type: 'reactor',
    service: t('template.reactor.service'),
    body: { ...vessel.body, ...(jacket ? { jackets: [jacket] } : {}) },
    nozzles: [nozzle],
    attachments: [
      loose(t('template.reactor.agitatorDescription'), input.agitatorKg),
      loose(t('template.reactor.driveDescription'), input.driveKg),
    ],
  };
}
