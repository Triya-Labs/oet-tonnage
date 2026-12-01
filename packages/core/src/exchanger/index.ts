// Exchanger specifics (docs/KERNEL.md §6, ADR-0055, ADR-0057): TEMA type, default stack, outer tube limit,
// bundle hardware.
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
  BUNDLE_LINE,
  BUNDLE_PARTS,
  bundleHardwareDiagnostics,
  bundleHardwareItems,
  bundleLineId,
  exchangerTubeDims,
  temaDefaultBundleParts,
  type BundleLineKey,
  type ExchangerTubeDims,
} from './hardware';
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
export {
  DEFAULT_TUBESHEET,
  tubeBundleItems,
  tubeLineId,
  tubesheetLineId,
  uTubeMeanBendRadiusMm,
  type ExchangerTubeGeometry,
  type TubeBundleOptions,
} from './tubes';
export {
  BAFFLE_LINE,
  BAFFLE_TYPE_NAMES,
  DEFAULT_BAFFLES,
  baffleCount,
  baffleItems,
  baffleLineId,
  bafflePlates,
  circleSegmentArea,
  exchangerBaffles,
  type BaffleOptions,
  type BafflePlateGroup,
  type BafflePlates,
  type BafflePlatesInput,
  type BaffleType,
  type ExchangerBaffles,
} from './baffles';
export {
  exchangerSideElements,
  placeBundleItems,
  tubeBoreM3,
  tubeOutsideInShellM3,
  type ExchangerSideElements,
} from './sides';
export { ntiwBandMm } from './count';
