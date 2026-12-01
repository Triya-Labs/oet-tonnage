// package/: `.tonnage.zip` read/write, self-containment, project-scoped import, diff (docs/KERNEL.md §18, PRD §18).
export {
  LINE_DIFF_FIELDS,
  diffEquipmentResults,
  diffProjectResults,
  diffSnapshots,
  type EquipmentDiff,
  type LineChange,
  type LineDiffField,
  type ProjectDiff,
  type ProjectEquipmentDiff,
  type SnapshotDiff,
  type WeightDelta,
} from './diff';
export {
  importEquipment,
  landPackage,
  remapEquipmentIds,
  type ImportEquipmentOptions,
  type ImportEquipmentResult,
  type ImportMode,
  type LandPackageOptions,
  type LandedPackage,
} from './import';
export {
  PACKAGE_EXTENSION,
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
  PACKAGE_PATHS,
  PackageManifestSchema,
  PackagedOverridesSchema,
  versionedFileName,
  type PackageKind,
  type PackageManifest,
  type PackagedOverrides,
} from './manifest';
export {
  readPackage,
  type ReadPackageErrorCode,
  type ReadPackageOptions,
  type ReadPackageResult,
  type TonnagePackage,
} from './read';
export {
  buildPackage,
  exportPackage,
  packageContentHash,
  type BuildPackageResult,
  type ExportPackageOptions,
  type ExportPackageResult,
} from './write';
export { isSafePackagePath, readZip, writeZip, type PackageFileMap, type ReadZipResult } from './zip';
