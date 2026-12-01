// evaluate/: the one entry point, evaluateEquipment() / evaluateProject() (docs/KERNEL.md §16, ARCHITECTURE §3).
export { bodyBindings, elementBindings } from './bindings';
export {
  BUILDER_SECTIONS,
  DEFAULT_BUILDERS,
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
