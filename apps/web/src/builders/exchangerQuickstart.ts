// Exchanger quick-start (PRD §8.1, §9, UI-DESIGN §4, ADR-0058): the shell-and-tube basics from a datasheet →
// a complete exchanger equipment (TEMA stack, tubesheets, baffles), every value editable afterwards on the
// Elements and Exchanger tabs. Inputs only: the kernel weighs. Defaults the PRD does not state are product
// choices recorded in ADR-0058 and open for review.
import {
  DEFAULT_TEMA_STACK,
  parseTema,
  temaConfig,
  temaDefaultBundleParts,
  temaDefaultStack,
  temaDefaultTubesheets,
  type Equipment,
  type ExchangerBody,
  type TubeLayoutDeg,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { createEquipment } from '../store/defaults';
import { DEFAULT_TUBESHEET_THICKNESS_MM, HARDWARE_SEEDS, seedHardware, type PartVersion } from './exchanger';

/** The fields of the exchanger form. Lengths mm. */
export interface ExchangerQuickStartInput {
  tag: string;
  front: string;
  shell: string;
  rear: string;
  shellId: number;
  shellThickness: number;
  tubeOd: number;
  /** Tube wall thickness, mm (a BWG gauge is entered on the Exchanger tab). */
  tubeWall: number;
  tubeLength: number;
  pitch: number;
  passes: number;
}

export type ExchangerQuickStartField = keyof ExchangerQuickStartInput;
export type ExchangerQuickStartErrors = Partial<Record<ExchangerQuickStartField, string>>;

/** 30° triangular layout for a new exchanger (product choice, ADR-0058); change it on the Exchanger tab. */
export const QUICKSTART_LAYOUT_DEG: TubeLayoutDeg = 30;

/** Form values the dialog opens with: a BEU bundle, 19.05 mm tubes at 25 mm pitch (product choices, ADR-0058). */
export function defaultExchangerQuickStart(tag = ''): ExchangerQuickStartInput {
  return {
    tag,
    front: 'B',
    shell: 'E',
    rear: 'U',
    shellId: 600,
    shellThickness: 10,
    tubeOd: 19.05,
    tubeWall: 2,
    tubeLength: 6000,
    pitch: 25,
    passes: 2,
  };
}

/** Field → message for every value that cannot build an exchanger; `{}` when the form can be created. */
export function validateExchangerQuickStart(input: ExchangerQuickStartInput): ExchangerQuickStartErrors {
  const errors: ExchangerQuickStartErrors = {};
  const positive = (field: ExchangerQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  positive('shellId', input.shellId);
  positive('shellThickness', input.shellThickness);
  positive('tubeOd', input.tubeOd);
  positive('tubeWall', input.tubeWall);
  positive('tubeLength', input.tubeLength);
  positive('pitch', input.pitch);
  if (errors.pitch === undefined && errors.tubeOd === undefined && !(input.pitch > input.tubeOd)) {
    errors.pitch = t('quickstart.exchanger.errorPitch');
  }
  if (errors.tubeLength === undefined && !(input.tubeLength > 2 * DEFAULT_TUBESHEET_THICKNESS_MM)) {
    errors.tubeLength = t('quickstart.exchanger.errorLength');
  }
  const p = parseTema({ front: input.front, shell: input.shell, rear: input.rear });
  if (!p.shell || !p.rear) errors.shell = t('quickstart.exchanger.errorLetters');
  const evenOnly = p.rear === 'U';
  if (!(Number.isInteger(input.passes) && input.passes >= 1) || (evenOnly && input.passes % 2 !== 0)) {
    errors.passes = t('quickstart.exchanger.errorPasses');
  }
  return errors;
}

export interface ExchangerQuickStartContext {
  newId: () => string;
  subCategoryId: string;
  /** Version of a built-in part; the floating head parts of S and T are left out when it has none. */
  partVersion: PartVersion;
}

/** A complete exchanger from the form. Call only when `validateExchangerQuickStart` is `{}`. */
export function exchangerQuickStartEquipment(
  input: ExchangerQuickStartInput,
  ctx: ExchangerQuickStartContext,
): Equipment {
  // The shell runs between the tubesheets; the straight tube length is its product-choice stand-in.
  return buildExchanger(input, ctx, { shellLength: input.tubeLength });
}

function buildExchanger(
  input: ExchangerQuickStartInput,
  ctx: ExchangerQuickStartContext,
  size: { shellLength: number; kettleId?: number },
): Equipment {
  const p = parseTema({ front: input.front, shell: input.shell, rear: input.rear });
  const tema = { front: p.front ?? input.front.trim().toUpperCase(), shell: p.shell!, rear: p.rear! };
  const stack = temaDefaultStack(
    {
      tema,
      shellId: input.shellId,
      shellThickness: input.shellThickness,
      shellLength: size.shellLength,
      ...(size.kettleId !== undefined ? { kettleId: size.kettleId } : {}),
    },
    ctx.newId,
  );
  let body: ExchangerBody = {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements: stack.elements,
    tema,
    tubes: {
      od: input.tubeOd,
      wall: input.tubeWall,
      wallBasis: 'mm',
      length: input.tubeLength,
      pitch: input.pitch,
      layoutDeg: QUICKSTART_LAYOUT_DEG,
      passes: input.passes,
      uTube: p.rear === 'U',
    },
    tubesheets: temaDefaultTubesheets(tema, DEFAULT_TUBESHEET_THICKNESS_MM),
    baffles: {
      type: 'single',
      cutPct: HARDWARE_SEEDS.baffleCutPct,
      spacing: Math.round(input.shellId * HARDWARE_SEEDS.baffleSpacingFactor),
      thickness: HARDWARE_SEEDS.baffleThicknessMm,
    },
    ...temaDefaultBundleParts(tema, ctx.partVersion),
  };
  if (temaConfig(tema)?.longitudinalBaffle) body = seedHardware(body, 'longitudinalBaffle');
  const base = createEquipment({ newId: ctx.newId, subCategoryId: ctx.subCategoryId, tag: input.tag.trim() });
  return { ...base, type: 'exchanger', body };
}

// ── Kettle reboiler template (PRD §9.7, §11, ADR-0064) ───────────────────────────────────────────────

/**
 * The kettle reboiler form: the exchanger fields with the shell fixed at TEMA K, plus the kettle (enlarged
 * shell) ID, the shell-side length (port shell + cone + kettle shell, from the front tubesheet) and the
 * operating liquid: its level from the bottom of the kettle shell (the overflow weir height) and density.
 * Lengths mm, density kg/m³.
 */
export interface KettleQuickStartInput extends ExchangerQuickStartInput {
  kettleId: number;
  shellLength: number;
  liquidLevel: number;
  liquidDensity: number;
}

export type KettleQuickStartField = keyof KettleQuickStartInput;
export type KettleQuickStartErrors = Partial<Record<KettleQuickStartField, string>>;

/**
 * Seeds of a new kettle (product choices, ADR-0064, review issue): a BKU bundle sized as the exchanger form;
 * kettle ID = `DEFAULT_TEMA_STACK.kettleDiameterFactor` × shell ID (900); the shell side 600 mm longer than the
 * tubes (U-bends and the overflow compartment beyond the weir); the level 50 mm over the top of the bundle's
 * shell (650, the bundle resting on the kettle bottom) and a boiling hydrocarbon at 800 kg/m³.
 */
export const KETTLE_SEEDS = Object.freeze({
  shellLengthOverTubesMm: 600,
  levelOverBundleMm: 50,
  liquidDensity: 800,
});

/** Form values the kettle dialog opens with. */
export function defaultKettleQuickStart(tag = ''): KettleQuickStartInput {
  const base = defaultExchangerQuickStart(tag);
  return {
    ...base,
    shell: 'K',
    kettleId: DEFAULT_TEMA_STACK.kettleDiameterFactor * base.shellId,
    shellLength: base.tubeLength + KETTLE_SEEDS.shellLengthOverTubesMm,
    liquidLevel: base.shellId + KETTLE_SEEDS.levelOverBundleMm,
    liquidDensity: KETTLE_SEEDS.liquidDensity,
  };
}

/** Field → message for every value that cannot build a kettle; `{}` when the form can be created. */
export function validateKettleQuickStart(input: KettleQuickStartInput): KettleQuickStartErrors {
  const errors: KettleQuickStartErrors = validateExchangerQuickStart({ ...input, shell: 'K' });
  const positive = (field: KettleQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  positive('kettleId', input.kettleId);
  positive('shellLength', input.shellLength);
  positive('liquidLevel', input.liquidLevel);
  positive('liquidDensity', input.liquidDensity);
  if (errors.kettleId === undefined && errors.shellId === undefined && !(input.kettleId > input.shellId)) {
    errors.kettleId = t('quickstart.kettle.errorKettleId');
  }
  if (
    errors.liquidLevel === undefined &&
    errors.kettleId === undefined &&
    input.liquidLevel > input.kettleId
  ) {
    errors.liquidLevel = t('quickstart.kettle.errorLevel');
  }
  if (
    errors.shellLength === undefined &&
    errors.tubeLength === undefined &&
    input.shellLength < input.tubeLength
  ) {
    errors.shellLength = t('quickstart.kettle.errorShellTubes');
  }
  if (Object.keys(errors).length === 0) {
    // The kernel's stack seeds say whether the port shell and cone leave room for the kettle shell.
    const stack = temaDefaultStack(
      {
        tema: { front: 'B', shell: 'K', rear: 'U' },
        shellId: input.shellId,
        shellThickness: input.shellThickness,
        shellLength: input.shellLength,
        kettleId: input.kettleId,
      },
      () => 'check',
    );
    if (stack.diagnostics.some((d) => d.code === 'tema.stack-length')) {
      errors.shellLength = t('quickstart.kettle.errorShellPort');
    }
  }
  return errors;
}

/**
 * A complete kettle reboiler (TEMA K) from the form: the exchanger's bundle, the kettle stack (port shell, 30°
 * cone, kettle shell, rear head on the kettle diameter) and one shell-side operating liquid at the level. Call
 * only when `validateKettleQuickStart` is `{}`.
 */
export function kettleQuickStartEquipment(
  input: KettleQuickStartInput,
  ctx: ExchangerQuickStartContext,
): Equipment {
  const eq = buildExchanger({ ...input, shell: 'K' }, ctx, {
    shellLength: input.shellLength,
    kettleId: input.kettleId,
  });
  return {
    ...eq,
    service: t('quickstart.kettle.service'),
    liquids: [{ side: 'shell', levelMm: input.liquidLevel, density: input.liquidDensity }],
  };
}
