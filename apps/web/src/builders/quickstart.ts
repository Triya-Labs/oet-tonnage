// Quick-start (PRD §8.1, UI-DESIGN §4 QuickStart dialog, ADR-0032): one compact datasheet form → a complete
// vessel equipment (element stack, support, insulation), every value editable afterwards in the tabs. Inputs
// only: the kernel weighs. Defaults the PRD does not state are product choices recorded in ADR-0032 and open
// for review (issue "Review: quick-start defaults").
import {
  createDatasetResolver,
  presetNumber,
  type Element,
  type EvaluationEnvironment,
  type Equipment,
  type HeadType,
  type InsulationLayer,
  type MaterialSpec,
  type PartInstance,
  type SupportItem,
  type UnitSystem,
} from '@oet/tonnage-core';
import { createEquipment } from '../store/defaults';
import { t } from '../app/i18n';
import { lengthText } from '../app/unitText';
import { tf } from '../components/table/text';
import { specChoices, tablesInUse, type ProjectValues } from '../library/available';

export type Orientation = 'vertical' | 'horizontal';
export type QuickStartSupport = 'skirt' | 'legs' | 'lugs' | 'ring-girder' | 'saddles' | 'none';

/** The ≤10 fields of the quick-start form (UI-DESIGN §4). Lengths mm. */
export interface QuickStartInput {
  tag: string;
  orientation: Orientation;
  insideDiameter: number;
  shellThickness: number;
  /** Tangent line to tangent line. */
  tlToTl: number;
  headType: HeadType;
  headThickness: number;
  /** Plate spec id; the project plate form-default when unchanged. */
  plateSpecId: string;
  support: QuickStartSupport;
  /** 0 = no insulation. */
  insulationThickness: number;
}

export type QuickStartField = keyof QuickStartInput;
export type QuickStartErrors = Partial<Record<QuickStartField, string>>;

/** Supports offered per orientation; the first is the default. */
export const SUPPORTS_BY_ORIENTATION: Readonly<Record<Orientation, readonly QuickStartSupport[]>> = {
  vertical: ['skirt', 'legs', 'lugs', 'ring-girder', 'none'],
  horizontal: ['saddles', 'none'],
};

/** Head types offered, most common first. */
export const QUICKSTART_HEAD_TYPES: readonly HeadType[] = [
  'head-ellip',
  'head-tori',
  'head-hemi',
  'head-flat',
];

/** Straight flange of a formed 2:1 or torispherical head, mm (product choice, ADR-0032). */
export const QUICKSTART_STRAIGHT_FLANGE_MM = 50;
/** Skirt height from the base to the bottom tangent line, mm (product choice, ADR-0032). */
export const QUICKSTART_SKIRT_LENGTH_MM = 2000;
/** Insulation area allowance for nozzles and attachments, fraction (product choice, ADR-0032). */
export const QUICKSTART_INSULATION_EXTRA = 0.1;
/** Preset rows the insulation layer reads its density and cladding from (ADR-0032). */
export const QUICKSTART_INSULATION_PRESET = { group: 'insulation', key: 'MINERAL WOOL WIRED MAT' } as const;
export const QUICKSTART_CLADDING_PRESET = { group: 'cladding', key: 'ALUMINIUM 0.032 IN' } as const;

/** Built-in parts per support choice (ADR-0025); a skirt is a body element plus its base. */
export const SUPPORT_PARTS: Readonly<Record<QuickStartSupport, readonly string[]>> = {
  skirt: ['builtin.skirt-base'],
  legs: ['builtin.leg-set'],
  lugs: ['builtin.support-lugs'],
  'ring-girder': ['builtin.ring-girder'],
  saddles: ['builtin.saddle-set'],
  none: [],
};

export function straightFlangeFor(type: HeadType): number {
  return type === 'head-ellip' || type === 'head-tori' ? QUICKSTART_STRAIGHT_FLANGE_MM : 0;
}

/** Form values the dialog opens with (product choices, ADR-0032). */
export function defaultQuickStart(orientation: Orientation, tag = ''): QuickStartInput {
  return {
    tag,
    orientation,
    insideDiameter: 2000,
    shellThickness: 12,
    tlToTl: 6000,
    headType: 'head-ellip',
    headThickness: 12,
    plateSpecId: '',
    support: SUPPORTS_BY_ORIENTATION[orientation][0]!,
    insulationThickness: 0,
  };
}

/** Field → message for every value that cannot build a vessel; `{}` when the form can be created. */
export function validateQuickStart(
  input: QuickStartInput,
  unitSystem: UnitSystem = 'metric',
): QuickStartErrors {
  const errors: QuickStartErrors = {};
  const positive = (field: QuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  positive('insideDiameter', input.insideDiameter);
  positive('shellThickness', input.shellThickness);
  positive('headThickness', input.headThickness);
  positive('tlToTl', input.tlToTl);
  const sf2 = 2 * straightFlangeFor(input.headType);
  if (errors.tlToTl === undefined && !(input.tlToTl > sf2)) {
    errors.tlToTl = tf('quickstart.error.tlToTl', { min: lengthText(sf2, unitSystem) });
  }
  if (!(Number.isFinite(input.insulationThickness) && input.insulationThickness >= 0)) {
    errors.insulationThickness = t('quickstart.error.notNegative');
  }
  if (!SUPPORTS_BY_ORIENTATION[input.orientation].includes(input.support)) {
    errors.support = t('quickstart.error.support');
  }
  return errors;
}

export interface QuickStartContext {
  newId: () => string;
  subCategoryId: string;
  /** The project's plate form-default; a different `plateSpecId` becomes the equipment's override. */
  projectPlateSpecId: string | undefined;
  /** Version of a built-in part, or undefined when the environment does not have it (left out). */
  partVersion: (partId: string) => string | undefined;
  /** Insulation density kg/m³ and cladding kg/m² (from the presets); undefined → no insulation layer. */
  insulation: { density: number; claddingKgPerM2: number } | undefined;
}

/** A complete equipment from the form (PRD §8.1). Call only when `validateQuickStart` is `{}`. */
export function quickStartEquipment(input: QuickStartInput, ctx: QuickStartContext): Equipment {
  const { newId } = ctx;
  const id = newId();
  const D = input.insideDiameter;
  const t = input.shellThickness;
  const sf = straightFlangeFor(input.headType);
  const head = (): Element => ({
    id: newId(),
    type: input.headType,
    diameterBasis: 'ID',
    diameter: D,
    thickness: input.headThickness,
    ...(sf > 0 ? { straightFlange: sf } : {}),
  });
  const elements: Element[] = [];
  if (input.support === 'skirt') {
    // Skirt OD flush with the shell OD, shell thickness; it ends at the bottom tangent line (ADR-0032).
    elements.push({
      id: newId(),
      type: 'skirt',
      diameterBasis: 'OD',
      diameter: D + 2 * t,
      thickness: t,
      length: QUICKSTART_SKIRT_LENGTH_MM,
    });
  }
  elements.push(head());
  // Elements are additive (ADR-0022): the shell between the heads' straight flanges.
  elements.push({
    id: newId(),
    type: 'shell',
    diameterBasis: 'ID',
    diameter: D,
    thickness: t,
    length: input.tlToTl - 2 * sf,
  });
  elements.push(head());

  const supports: SupportItem[] = [];
  for (const partId of SUPPORT_PARTS[input.support]) {
    const version = ctx.partVersion(partId);
    if (version === undefined) continue;
    const part: PartInstance = { partId, partVersion: version, qty: 1 };
    supports.push({ id: newId(), part });
  }

  const insulation: InsulationLayer[] = [];
  if (input.insulationThickness > 0 && ctx.insulation) {
    insulation.push({
      id: newId(),
      elementIds: [],
      kind: 'hot',
      thickness: input.insulationThickness,
      density: ctx.insulation.density,
      claddingKgPerM2: ctx.insulation.claddingKgPerM2,
      extraPct: QUICKSTART_INSULATION_EXTRA,
    });
  }

  const base = createEquipment({ newId: () => id, subCategoryId: ctx.subCategoryId, tag: input.tag.trim() });
  const plate = input.plateSpecId;
  return {
    ...base,
    type: input.orientation === 'vertical' ? 'vessel-vertical' : 'vessel-horizontal',
    body: { kind: 'vessel', orientation: input.orientation, elements },
    supports,
    insulation,
    ...(plate !== '' && plate !== ctx.projectPlateSpecId ? { formDefaultsOverride: { plate } } : {}),
  };
}

export interface QuickStartEnvDefaults {
  partVersion: (partId: string) => string | undefined;
  insulation: QuickStartContext['insulation'];
  /** Plate specs in catalogue order (the material picker). */
  plateSpecs: MaterialSpec[];
}

/** What the form needs from the tables in use: part versions, insulation presets, plate specs. */
export function quickStartDefaultsFromEnv(
  env: EvaluationEnvironment,
  project?: ProjectValues,
): QuickStartEnvDefaults {
  const parts = new Map((env.parts?.builtin ?? []).map((p) => [p.id, p.version]));
  let insulation: QuickStartContext['insulation'];
  const plateSpecs = specChoices(env, project).filter((s) => s.form === 'plate');
  const tables = tablesInUse(env, project?.datasetOverrides);
  if (tables) {
    const resolver = createDatasetResolver(tables);
    const density = presetNumber(
      resolver,
      QUICKSTART_INSULATION_PRESET.group,
      QUICKSTART_INSULATION_PRESET.key,
      'kgPerM3',
    );
    const cladding = presetNumber(
      resolver,
      QUICKSTART_CLADDING_PRESET.group,
      QUICKSTART_CLADDING_PRESET.key,
      'kgPerM2',
    );
    if (density.ok && cladding.ok) insulation = { density: density.value, claddingKgPerM2: cladding.value };
  }
  return { partVersion: (id) => parts.get(id), insulation, plateSpecs };
}
