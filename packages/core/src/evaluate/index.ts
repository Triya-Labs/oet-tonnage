// evaluate/: the one entry point, evaluateEquipment() / evaluateProject() (docs/KERNEL.md §16, ARCHITECTURE §3).
export { bodyBindings, elementBindings, equipmentBindings, nozzleBindings } from './bindings';
export { placedInstance, repeatLevels } from './placement';
export {
  ATTACHMENT_DETAILS,
  TABLE_SIZED_ATTACHMENTS,
  chooseAttachment,
  type AttachmentChoice,
  type AttachmentChoiceInput,
} from './attachmentChoice';
export {
  BUILDER_SECTIONS,
  attachmentsBuilder,
  customBodyBuilder,
  supportsBuilder,
  type Builder,
  type BuilderContext,
  type BuilderOutput,
  type BuilderSection,
  type Builders,
  type BuiltItem,
  type ItemPlacement,
  type PartRef,
} from './builders';
export { DEFAULT_BUILDERS } from './defaults';
export {
  ELEMENT_TYPE_NAMES,
  elementDiameters,
  elementHeadGeometry,
  elementOutsideAreaM2,
  elementStackBodyBuilder,
  bodyCompartment,
  headInput,
} from './elements';
export { insulationBuilder } from './insulation';
export {
  DEFAULT_DIMPLE_PRESET,
  JACKET_KIND_NAMES,
  jacketItems,
  vesselJacketGeometry,
  type JacketClosure,
  type JacketGeometry,
} from './jackets';
export * from './tank/index';
export { liningBuilder } from './lining';
export { DEFAULT_COIL_PITCH_ADD_MM, FITTING_KINDS_WITH_DATA, pipingBuilder } from './piping';
export {
  OUTLINE_ARC_POINTS,
  bodyLayout,
  dishOutline,
  type BodyLayout,
  type ElementLayout,
  type OutlinePoint,
} from './layout';
export {
  DEFAULT_DEMISTER_PAD_MM,
  DEFAULT_TRAY_PRESET,
  DEFAULT_TRAY_RING,
  PACKING_HOLDDOWN_PRESET_GROUP,
  PACKING_SUPPORT_PRESET_GROUP,
  hostElement,
  internalsBuilder,
  presetNumber,
  trayCount,
  type HostElement,
  type PresetNumber,
} from './internals';
export {
  DEFAULT_FLANGE_CATALOGUE,
  boltingPrimitives,
  createNozzleBuilder,
  nozzleBuilder,
  nozzleItems,
  projectionFor,
  type BoltingParts,
  type NozzleBuilderOptions,
} from './nozzles';
export {
  DEFAULT_CAGE_PRESET,
  DEFAULT_HANDRAIL_PRESET,
  DEFAULT_LADDER_PRESET,
  DEFAULT_PLATFORM_CLEARANCE_MM,
  insulationThicknessOn,
  ladderPrimitives,
  platformsBuilder,
  rateOrPreset,
  tankInsulationThickness,
  type LadderSpec,
} from './platforms';
export {
  createEvaluationContext,
  evaluateEquipment,
  type EquipmentEvaluation,
  type EquipmentResolved,
  type EvaluationContext,
  type EvaluationEnvironment,
} from './equipment';
export { evaluatePart, type PartEvaluation, type PartEvaluationOptions } from './part';
export { evaluatePrimitive, localPrimitiveId, type PrimitiveDeps, type PrimitiveOutcome } from './primitive';
export { evaluateProject, type ProjectResult, type SoftItem } from './project';
export { resolveSettings } from './settings';
export { centreOfGravity } from './cg';
export { createPositioner, outsideRadiusAtMm, type PositionFrame, type Positioner } from './position';
export {
  JOINT_TOLERANCE_MM,
  LAP_TOLERANCE_MM,
  followDiameters,
  jointDiagnostics,
  type FollowedDiameter,
} from './joints';
