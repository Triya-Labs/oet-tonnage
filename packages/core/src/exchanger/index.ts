// Exchanger specifics (docs/KERNEL.md §6, ADR-0055): TEMA type, default stack, outer tube limit.
export {
  DEFAULT_TEMA_STACK,
  OTL_PRESET_KEY,
  TEMA_FRONT,
  TEMA_NAMES,
  TEMA_REAR,
  TEMA_SHELL,
  parseTema,
  temaConfig,
  temaDefaultStack,
  temaDefaultTubesheets,
  temaDiagnostics,
  temaTubesheetTypes,
  type TemaConfig,
  type TemaFront,
  type TemaLetters,
  type TemaRear,
  type TemaShell,
  type TemaStack,
  type TemaStackInput,
  type TemaStackRole,
  type TubesheetType,
} from './tema';
export { exchangerOtl, otlClearanceMm, type ExchangerOtl, type OtlClearanceRow } from './otl';
export {
  DEFAULT_TUBE_LAYOUT,
  tubeCountFormula,
  tubeLanes,
  tubeLayout,
  tubeLayoutDiagnostic,
  type TubeHole,
  type TubeLane,
  type TubeLayout,
  type TubeLayoutDeg,
  type TubeLayoutInput,
} from './layout';
export { exchangerTubeCount, type ExchangerTubeCount, type TubeCountOptions } from './count';
