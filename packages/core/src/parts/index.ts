// parts/: parametric parts, lookup tables, library scopes, packs (docs/KERNEL.md §15, PRD §12, ADR-0017).
export {
  LABEL_PARAMS,
  PART_DIAGNOSTIC_CODES,
  compilePart,
  parsePart,
  validatePart,
  type ActiveTable,
  type CompileOptions,
  type CompiledParam,
  type CompiledPart,
  type PackTable,
  type ParsePartResult,
  type PartDiagnosticCode,
  type PartIssue,
} from './compile';
export { lookupTableRow, type LookupRow, type TableLookup } from './lookup';
export {
  expandPart,
  partLineItem,
  resolvePartInputs,
  type BindingValues,
  type ExpandOptions,
  type ExpandedPart,
  type InputSource,
  type PartLineOptions,
  type PartUse,
  type ResolvedInputs,
  type ResolvedPartInput,
} from './expand';
export {
  PART_LAYERS,
  compareSemver,
  createPartLibrary,
  findPart,
  listParts,
  partVersions,
  promotePart,
  type FindPartResult,
  type LibraryPart,
  type PartLayer,
  type PartLibrary,
  type PartLibraryInput,
} from './library';
export { loadPack, type LoadPackResult } from './pack';
