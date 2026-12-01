// evaluate/: the one entry point, evaluateEquipment() / evaluateProject() (docs/KERNEL.md §16, ARCHITECTURE §3).
export { bodyBindings, elementBindings } from './bindings';
export {
  BUILDER_SECTIONS,
  attachmentsBuilder,
  customBodyBuilder,
  internalsBuilder,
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
  headInput,
} from './elements';
export { insulationBuilder } from './insulation';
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
  createEvaluationContext,
  evaluateEquipment,
  type EquipmentEvaluation,
  type EquipmentResolved,
  type EvaluationContext,
  type EvaluationEnvironment,
} from './equipment';
export { evaluateProject, type ProjectResult, type SoftItem } from './project';
export { resolveSettings } from './settings';
