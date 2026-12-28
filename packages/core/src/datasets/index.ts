// datasets/: dataset files, natural keys, override layering with provenance, lazy registry
// (docs/DATASETS.md §3, ARCHITECTURE §6, ADR-0016).
export {
  DATASET_GROUPS,
  META_COLUMNS,
  boltingDataset,
  datasetKey,
  groupLayout,
  groupOf,
  normalizeKeyPart,
  type DatasetGroup,
  type DatasetGroupName,
  type DatasetKeyResult,
  type KeyColumn,
  type KeyKind,
} from './keys';
export {
  DatasetFileSchema,
  buildDatasetIndex,
  datasetVersions,
  indexDataset,
  parseDatasetFile,
  type DatasetCell,
  type DatasetFile,
  type DatasetIndex,
  type DatasetRow,
  type DatasetValue,
  type IndexedDataset,
  type ParseDatasetResult,
} from './file';
export { rowName, tableName } from './names';
export {
  DATASET_LAYERS,
  OVERRIDE_LAYERS,
  createDatasetResolver,
  describeProvenance,
  type DatasetLayer,
  type DatasetResolver,
  type DatasetResult,
  type LayerTrace,
  type LookupOptions,
  type OverrideLayer,
  type OverrideLayerName,
  type PieceMass,
  type PipeDims,
  type ResolvedRow,
  type RowValues,
  type SectionMass,
  type TubeDims,
} from './resolve';
export { createDatasetRegistry, type DatasetLoader, type DatasetRegistry } from './registry';
