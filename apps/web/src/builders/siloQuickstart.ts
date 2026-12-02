// Silo / hopper quick-start (PRD §11 template row, ADR-0084): a short form → a complete silo equipment (hopper cone
// or flat bottom, cylinder, flat or cone roof, legs or skirt, the stored material), every value editable afterwards
// in the tabs. Inputs only: the kernel weighs. There are no public steel-silo rules to take defaults from, so the
// bulk density, hopper angle, fill and the support proportions are product choices recorded in ADR-0084 and open for
// review (issue #144 "Review: silo quick-start defaults").
import type {
  Element,
  Equipment,
  LiquidSpec,
  PartInstance,
  SupportItem,
  UnitSystem,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { lengthText } from '../app/unitText';
import { tf } from '../components/table/text';
import { createEquipment } from '../store/defaults';

export type SiloBottom = 'cone' | 'flat';
export type SiloRoof = 'flat' | 'cone';
export type SiloSupport = 'legs' | 'skirt' | 'none';

/** The fields of the silo form. Lengths mm, angles degrees from horizontal, density kg/m³, fill %. */
export interface SiloQuickStartInput {
  tag: string;
  insideDiameter: number;
  /** Straight cylinder height, hopper-to-shell junction to roof. */
  cylinderHeight: number;
  shellThickness: number;
  bottom: SiloBottom;
  /** Hopper wall angle from horizontal (cone bottom), 0 < α < 90. */
  hopperAngleDeg: number;
  /** Hopper outlet inside diameter (cone bottom). */
  outletDiameter: number;
  /** Hopper cone or flat bottom plate thickness. */
  bottomThickness: number;
  roof: SiloRoof;
  roofThickness: number;
  support: SiloSupport;
  /** Clear height from grade to the outlet (cone) or the bottom plate (flat); sets the leg and skirt lengths. */
  clearance: number;
  /** Stored material name for the line label; blank → none. */
  materialName: string;
  bulkDensity: number;
  /** Fill level as % of the hopper + cylinder height, from the outlet. */
  fillPct: number;
  /** Plate spec id; the project plate form-default when unchanged. */
  plateSpecId: string;
}
export type SiloQuickStartField = keyof SiloQuickStartInput;
export type SiloQuickStartErrors = Partial<Record<SiloQuickStartField, string>>;

export const SILO_BOTTOMS: readonly SiloBottom[] = ['cone', 'flat'];
export const SILO_ROOFS: readonly SiloRoof[] = ['flat', 'cone'];
export const SILO_SUPPORTS: readonly SiloSupport[] = ['legs', 'skirt', 'none'];

/** Cone roof: slope from horizontal and the crown opening (vent / manway ring) it stops at (ADR-0084). */
export const SILO_ROOF_ANGLE_DEG = 15;
export const SILO_ROOF_OPENING_MM = 600;
/** Length of each leg up the shell above the hopper-to-shell junction (flat: the bottom plate), mm (ADR-0084). */
export const SILO_LEG_OVERLAP_MM = 600;

/** Built-in parts per support choice (ADR-0025); a skirt is a body element plus these parts. */
export const SILO_SUPPORT_PARTS: Readonly<Record<SiloSupport, readonly string[]>> = {
  legs: ['builtin.leg-set'],
  skirt: ['builtin.base-ring', 'builtin.anchor-chairs'],
  none: [],
};

/** Legs by inside diameter: 4 up to 4000 mm, 6 up to 6000 mm, else 8 (product choice, ADR-0084). */
export function siloLegCount(insideDiameter: number): number {
  return insideDiameter <= 4000 ? 4 : insideDiameter <= 6000 ? 6 : 8;
}

/** Height of a cone from diameter `d1` to `d2` with its wall at `angleDeg` from horizontal: |d1 − d2|/2 · tan α, mm. */
export function coneHeightMm(d1: number, d2: number, angleDeg: number): number {
  return (Math.abs(d1 - d2) / 2) * Math.tan((angleDeg * Math.PI) / 180);
}

/** Hopper height of the form (0 for a flat bottom), mm. */
export function siloHopperHeight(input: SiloQuickStartInput): number {
  return input.bottom === 'cone'
    ? coneHeightMm(input.insideDiameter, input.outletDiameter, input.hopperAngleDeg)
    : 0;
}

/**
 * Form values the dialog opens with: a 4 m × 8 m silo on legs with a 60° hopper to a 400 mm outlet, flat roof,
 * full of a stored material at 800 kg/m³ (product choices, ADR-0084; the user enters the real bulk density).
 */
export function defaultSiloQuickStart(tag = ''): SiloQuickStartInput {
  return {
    tag,
    insideDiameter: 4000,
    cylinderHeight: 8000,
    shellThickness: 8,
    bottom: 'cone',
    hopperAngleDeg: 60,
    outletDiameter: 400,
    bottomThickness: 10,
    roof: 'flat',
    roofThickness: 6,
    support: 'legs',
    clearance: 1500,
    materialName: '',
    bulkDensity: 800,
    fillPct: 100,
    plateSpecId: '',
  };
}

/** Field → message for every value that cannot build a silo; `{}` when the form can be created. */
export function validateSiloQuickStart(
  input: SiloQuickStartInput,
  unitSystem: UnitSystem = 'metric',
): SiloQuickStartErrors {
  const errors: SiloQuickStartErrors = {};
  const positive = (field: SiloQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  positive('insideDiameter', input.insideDiameter);
  positive('cylinderHeight', input.cylinderHeight);
  positive('shellThickness', input.shellThickness);
  positive('bottomThickness', input.bottomThickness);
  positive('roofThickness', input.roofThickness);
  positive('bulkDensity', input.bulkDensity);
  if (!(Number.isFinite(input.clearance) && input.clearance >= 0))
    errors.clearance = t('quickstart.error.notNegative');
  if (!(Number.isFinite(input.fillPct) && input.fillPct >= 0 && input.fillPct <= 100))
    errors.fillPct = t('quickstart.silo.error.fill');
  if (input.bottom === 'cone') {
    if (!(Number.isFinite(input.hopperAngleDeg) && input.hopperAngleDeg > 0 && input.hopperAngleDeg < 90))
      errors.hopperAngleDeg = t('quickstart.silo.error.angle');
    positive('outletDiameter', input.outletDiameter);
    if (
      errors.outletDiameter === undefined &&
      errors.insideDiameter === undefined &&
      !(input.outletDiameter < input.insideDiameter)
    )
      errors.outletDiameter = tf('quickstart.silo.error.outlet', {
        max: lengthText(input.insideDiameter, unitSystem),
      });
  }
  if (
    input.roof === 'cone' &&
    errors.insideDiameter === undefined &&
    !(input.insideDiameter > SILO_ROOF_OPENING_MM)
  )
    errors.roof = tf('quickstart.silo.error.coneRoof', { min: lengthText(SILO_ROOF_OPENING_MM, unitSystem) });
  if (!SILO_BOTTOMS.includes(input.bottom)) errors.bottom = t('quickstart.error.positive');
  if (!SILO_ROOFS.includes(input.roof)) errors.roof = t('quickstart.error.positive');
  if (!SILO_SUPPORTS.includes(input.support)) errors.support = t('quickstart.error.support');
  return errors;
}

export interface SiloQuickStartContext {
  newId: () => string;
  subCategoryId: string;
  /** The project's plate form-default; a different `plateSpecId` becomes the equipment's override. */
  projectPlateSpecId: string | undefined;
  /** Version of a built-in part, or undefined when the environment does not have it (left out). */
  partVersion: (partId: string) => string | undefined;
}

/**
 * A complete silo equipment from the form (PRD §11). Stack bottom → top (ADR-0022 additive, ADR-0084): [skirt,]
 * hopper cone (outlet → ID) or flat bottom plate, cylinder, flat roof plate or cone roof (ID → crown opening). The
 * datum is the outlet (cone) or the bottom plate (flat); the stored material fills from there to `fillPct` % of the
 * hopper + cylinder height. Call only when `validateSiloQuickStart` is `{}`.
 */
export function siloQuickStartEquipment(input: SiloQuickStartInput, ctx: SiloQuickStartContext): Equipment {
  const { newId } = ctx;
  const id = newId();
  const D = input.insideDiameter;
  const t = input.shellThickness;
  const hopper = siloHopperHeight(input);

  const elements: Element[] = [];
  if (input.support === 'skirt') {
    // Skirt OD flush with the shell OD, shell thickness, from grade to the hopper-to-shell junction: it surrounds
    // the hopper (the layout ends it at the cone top, ADR-0084) or meets the flat bottom plate.
    elements.push({
      id: newId(),
      type: 'skirt',
      diameterBasis: 'OD',
      diameter: D + 2 * t,
      thickness: t,
      length: input.clearance + hopper,
    });
  }
  if (input.bottom === 'cone') {
    elements.push({
      id: newId(),
      type: 'cone',
      diameterBasis: 'ID',
      diameter: input.outletDiameter,
      diameter2: D,
      thickness: input.bottomThickness,
      length: hopper,
    });
  } else {
    elements.push({
      id: newId(),
      type: 'head-flat',
      diameterBasis: 'ID',
      diameter: D,
      thickness: input.bottomThickness,
    });
  }
  elements.push({
    id: newId(),
    type: 'shell',
    diameterBasis: 'ID',
    diameter: D,
    thickness: t,
    length: input.cylinderHeight,
  });
  if (input.roof === 'cone') {
    elements.push({
      id: newId(),
      type: 'cone',
      diameterBasis: 'ID',
      diameter: D,
      diameter2: SILO_ROOF_OPENING_MM,
      thickness: input.roofThickness,
      length: coneHeightMm(D, SILO_ROOF_OPENING_MM, SILO_ROOF_ANGLE_DEG),
    });
  } else {
    elements.push({
      id: newId(),
      type: 'head-flat',
      diameterBasis: 'ID',
      diameter: D,
      thickness: input.roofThickness,
    });
  }

  const supports: SupportItem[] = [];
  for (const partId of SILO_SUPPORT_PARTS[input.support]) {
    const version = ctx.partVersion(partId);
    if (version === undefined) continue;
    const part: PartInstance = { partId, partVersion: version, qty: 1 };
    if (partId === 'builtin.leg-set') {
      // Legs from grade, past the hopper, up the shell (ADR-0084); pipe size and bracing keep the part defaults.
      part.inputValues = {
        n_legs: siloLegCount(D),
        L_leg: input.clearance + hopper + SILO_LEG_OVERLAP_MM,
      };
    }
    supports.push({ id: newId(), part });
  }

  const name = input.materialName.trim();
  const stored: LiquidSpec = {
    levelMm: ((hopper + input.cylinderHeight) * input.fillPct) / 100,
    density: input.bulkDensity,
    ...(name !== '' && { label: name }),
  };

  const base = createEquipment({ newId: () => id, subCategoryId: ctx.subCategoryId, tag: input.tag.trim() });
  const plate = input.plateSpecId;
  return {
    ...base,
    type: 'silo',
    body: { kind: 'vessel', orientation: 'vertical', elements },
    supports,
    liquids: [stored],
    // An atmospheric silo is not shop-tested; the site fill stays (conservative, editable): ADR-0084.
    hydrotest: { shopFill: 'none', siteFill: 'full' },
    ...(plate !== '' && plate !== ctx.projectPlateSpecId ? { formDefaultsOverride: { plate } } : {}),
  };
}
