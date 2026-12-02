// Tank quick-start (PRD §8.1, §10, ADR-0077): a short datasheet form → a complete tank equipment (courses, bottom,
// roof), every value editable afterwards on the Tank tab. Inputs only: the kernel weighs. Defaults the PRD does not
// state are product choices recorded in ADR-0077 and open for review (issue "Review: tank quick-start defaults").
import type { Equipment, TankBody } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { lengthText } from '../app/unitText';
import type { UnitSystem } from '@oet/tonnage-core';
import { tf } from '../components/table/text';
import { createEquipment } from '../store/defaults';
import { DEFAULT_ROOF_SLOPE, type RoofType } from './tank';

export type TankQuickStartPlate = 6000 | 8000 | 10000;
/** Standard plate lengths offered, mm (DATA-MODEL: 6000/8000/10000). */
export const TANK_PLATE_LENGTHS: readonly TankQuickStartPlate[] = [10000, 8000, 6000];

/** The fields of the tank form. Lengths mm. */
export interface TankQuickStartInput {
  tag: string;
  insideDiameter: number;
  /** Total shell height, Σ course heights. */
  shellHeight: number;
  /** Target plate width of a course; the course count is ceil(shellHeight ÷ courseHeight). */
  courseHeight: number;
  /** Plate thickness of the bottom and the top course; the courses between step evenly (rounded up to 1 mm). */
  bottomCourseThickness: number;
  topCourseThickness: number;
  plateLength: TankQuickStartPlate;
  roofType: RoofType;
  roofThickness: number;
  /** Bottom sketch plate thickness. */
  bottomThickness: number;
}
export type TankQuickStartField = keyof TankQuickStartInput;
export type TankQuickStartErrors = Partial<Record<TankQuickStartField, string>>;

/** Course plate width a new tank is cut into, mm (product choice, ADR-0077: a common 2.4 m plate). */
export const QUICKSTART_TANK_COURSE_HEIGHT_MM = 2400;

/** Form values the dialog opens with: a 20 m × 12 m cone-roof tank (product choices, ADR-0077). */
export function defaultTankQuickStart(tag = ''): TankQuickStartInput {
  return {
    tag,
    insideDiameter: 20000,
    shellHeight: 12000,
    courseHeight: QUICKSTART_TANK_COURSE_HEIGHT_MM,
    bottomCourseThickness: 14,
    topCourseThickness: 6,
    plateLength: 10000,
    roofType: 'cone-self',
    roofThickness: 5,
    bottomThickness: 6,
  };
}

export const TANK_QUICKSTART_ROOF_TYPES: readonly RoofType[] = [
  'cone-self',
  'cone-supported',
  'dome',
  'flat',
];

/** Field → message for every value that cannot build a tank; `{}` when the form can be created. */
export function validateTankQuickStart(
  input: TankQuickStartInput,
  unitSystem: UnitSystem = 'metric',
): TankQuickStartErrors {
  const errors: TankQuickStartErrors = {};
  const positive = (field: TankQuickStartField, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) errors[field] = t('quickstart.error.positive');
  };
  if (input.tag.trim() === '') errors.tag = t('equipment.tagRequired');
  positive('insideDiameter', input.insideDiameter);
  positive('shellHeight', input.shellHeight);
  positive('courseHeight', input.courseHeight);
  positive('bottomCourseThickness', input.bottomCourseThickness);
  positive('topCourseThickness', input.topCourseThickness);
  positive('roofThickness', input.roofThickness);
  positive('bottomThickness', input.bottomThickness);
  if (errors.courseHeight === undefined && errors.shellHeight === undefined) {
    if (input.courseHeight > input.shellHeight)
      errors.courseHeight = tf('quickstart.tank.error.courseHeight', {
        max: lengthText(input.shellHeight, unitSystem),
      });
    else if (Math.ceil(input.shellHeight / input.courseHeight) > 40)
      errors.courseHeight = t('quickstart.tank.error.tooManyCourses');
  }
  if (!TANK_PLATE_LENGTHS.includes(input.plateLength)) errors.plateLength = t('quickstart.error.positive');
  return errors;
}

/** Course heights and thicknesses: `n` equal courses, thickness stepping from the bottom to the top value. */
export function quickStartCourses(input: TankQuickStartInput): TankBody['courses'] {
  const n = Math.max(1, Math.ceil(input.shellHeight / input.courseHeight));
  const height = input.shellHeight / n;
  return Array.from({ length: n }, (_, i) => ({
    height,
    thickness:
      n === 1
        ? input.bottomCourseThickness
        : Math.ceil(
            input.topCourseThickness +
              ((input.bottomCourseThickness - input.topCourseThickness) * (n - 1 - i)) / (n - 1) -
              1e-9,
          ),
  }));
}

export interface TankQuickStartContext {
  newId: () => string;
  subCategoryId: string;
}

/** A complete tank equipment from the form (PRD §8.1). Call only when `validateTankQuickStart` is `{}`. */
export function tankQuickStartEquipment(input: TankQuickStartInput, ctx: TankQuickStartContext): Equipment {
  const base = createEquipment({
    newId: ctx.newId,
    subCategoryId: ctx.subCategoryId,
    tag: input.tag.trim(),
  });
  const cone = input.roofType === 'cone-self' || input.roofType === 'cone-supported';
  const body: TankBody = {
    kind: 'tank',
    diameter: input.insideDiameter,
    courses: quickStartCourses(input),
    plateLength: input.plateLength,
    bottom: { type: 'flat', sketchThickness: input.bottomThickness },
    roof: {
      type: input.roofType,
      thickness: input.roofThickness,
      ...(cone && { slope: DEFAULT_ROOF_SLOPE }),
      ...(input.roofType === 'dome' && { domeRadius: input.insideDiameter }),
    },
    windGirders: [],
  };
  // A tank is field-erected: no shop test by default (ADR-0077); the site test fills it.
  return { ...base, type: 'tank', body, hydrotest: { shopFill: 'none', siteFill: 'full' } };
}
