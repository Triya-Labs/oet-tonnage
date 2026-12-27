// materials/: family → spec × form, layered library, form-defaults, aliases/equivalents (docs/KERNEL.md §14).
export {
  MATERIAL_LAYERS,
  MaterialFamilySchema,
  createMaterialLibrary,
  familyById,
  listFamilies,
  listSpecs,
  normalizeMaterialName,
  specById,
  type LibrarySpec,
  type MaterialCatalog,
  type MaterialFamily,
  type MaterialLayer,
  type MaterialLibrary,
} from './library';
export {
  MATERIAL_DIAGNOSTIC_CODES,
  createMaterialResolver,
  defaultFormForKind,
  effectiveFormDefaults,
  materialGeometryContext,
  primitiveMaterialRequest,
  resolveMaterial,
  type MaterialDefaults,
  type MaterialDiagnosticCode,
  type MaterialMatch,
  type MaterialRequest,
  type MaterialResolution,
  type ResolvedMaterial,
} from './resolve';
export { MAIN_MATERIAL_FORMS, mainMaterialDefaults, matchingSpec } from './matching';
export { MATERIALS_DATASET, materialCatalogFromDataset, withMaterialOverrides } from './dataset';
