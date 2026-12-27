// The `.tonnage.zip` package manifest and file layout (docs/DATA-MODEL.md §8, KERNEL §18, ADR-0019).
import { z } from 'zod/v4';
import { ContentHashSchema } from '../model/project';
import { DatasetOverrideSchema, EngineerProfileSchema } from '../model/settings';
import { IsoDateTimeSchema, LabelSchema, PositiveCountSchema } from '../model/scalars';

export const PACKAGE_FORMAT = 'tonnage-package';
/** Bumped only when the zip layout changes; documents inside are versioned by `schemaVersion`. */
export const PACKAGE_FORMAT_VERSION = 1;
export const PACKAGE_EXTENSION = '.tonnage.zip';

/** Fixed file names (KERNEL §18.1). */
export const PACKAGE_PATHS = {
  manifest: 'manifest.json',
  project: 'project.json',
  datasetOverrides: 'datasets/overrides.json',
  specs: 'materials/specs.json',
  sizeTables: 'supports/sizes.json',
  partsDir: 'parts/',
  packsDir: 'packs/',
  assetsDir: 'assets/',
  reportsDir: 'reports/',
} as const;

export const PackageManifestSchema = z.object({
  format: z.literal(PACKAGE_FORMAT),
  formatVersion: PositiveCountSchema,
  schemaVersion: PositiveCountSchema,
  appVersion: LabelSchema,
  kind: z.enum(['project', 'equipment']),
  exportedAt: IsoDateTimeSchema,
  sender: EngineerProfileSchema,
  /** Dataset name → version of every dataset row the exported working state uses. */
  datasetVersions: z.record(z.string().min(1), z.string().min(1)),
  /** Every file in the package except `manifest.json`, sorted. */
  contents: z.array(z.string().min(1)),
  stripped: z.object({ cost: z.boolean() }),
  /** `sha256-` hash of the canonical JSON of `{ files: { <path>: "sha256-<hex of bytes>" } }` over `contents`. */
  contentHash: ContentHashSchema,
});
export type PackageManifest = z.infer<typeof PackageManifestSchema>;
export type PackageKind = PackageManifest['kind'];

/** `datasets/overrides.json`: the sender's pack- and library-layer overrides of the rows the package uses. */
export const PackagedOverridesSchema = z.object({
  pack: z.array(DatasetOverrideSchema),
  library: z.array(DatasetOverrideSchema),
});
export type PackagedOverrides = z.infer<typeof PackagedOverridesSchema>;

/** `parts/<id>@<version>.json`, `packs/<id>@<version>.json`: ids are URI-encoded so any ref is a safe name. */
export function versionedFileName(dir: string, id: string, version: string): string {
  return `${dir}${encodeURIComponent(id)}@${encodeURIComponent(version)}.json`;
}
