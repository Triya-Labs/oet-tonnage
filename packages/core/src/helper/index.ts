// Quick-thickness helper (docs/KERNEL.md §20, PRD §15, ADR-0088).
export {
  HELPER_MIN_THICKNESS_MM,
  applyThicknessHelper,
  quickThickness,
  thicknessHelperGeometry,
  type HelperComponent,
  type ThicknessHelperGeometry,
  type ThicknessHelperInput,
  type ThicknessHelperOptions,
  type ThicknessHelperResult,
  type ThicknessHelperStress,
} from './thickness';
export { STRESS_DATASET, allowableStress, stressSpecs, type AllowableStress } from './stress';
export {
  designInUse,
  practicalMinimumMm,
  preliminaryStressSpec,
  preliminaryThickness,
  settlePreliminaryThickness,
  tankCourseThicknessMm,
  type PreliminaryThickness,
} from './preliminary';
export { STATED_DIFFERENCE_LIMIT, compareStated, type StatedComparison } from './stated';
