// Package reading and validation (docs/KERNEL.md §18.3, PRD §18, ADR-0019): unzip → manifest → migrate the
// project → integrity (package and snapshot hashes) → typed contents. Never throws.
import { strFromU8 } from 'fflate';
import { migrate } from '../model/migrations/index';
import type { Diagnostic } from '../model/lines';
import {
  PackSchema,
  PartSchema,
  SizeTableSchema,
  type Pack,
  type Part,
  type SizeTable,
} from '../model/parts';
import type { ProjectDoc } from '../model/project';
import { MaterialSpecSchema, type MaterialSpec } from '../model/settings';
import { verifySnapshot } from '../snapshots/index';
import {
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
  PACKAGE_PATHS,
  PackageManifestSchema,
  PackagedOverridesSchema,
  type PackageManifest,
  type PackagedOverrides,
} from './manifest';
import { packageContentHash } from './write';
import { readZip } from './zip';

/** The typed contents of a package, as sent (nothing landed yet). */
export interface TonnagePackage {
  manifest: PackageManifest;
  /** The project document, migrated to the current schema. */
  project: ProjectDoc;
  /** User-library parts from `parts/`. */
  parts: Part[];
  /** Packs from `packs/`. */
  packs: Pack[];
  /** The sender's pack- and library-layer dataset overrides of the rows used. */
  datasetOverrides: PackagedOverrides;
  /** The sender's own support sizes for all projects, from `supports/sizes.json`. */
  sizeTables?: SizeTable[];
  /** User-library material specs from `materials/specs.json`. */
  specs: MaterialSpec[];
  /** Asset id → bytes. */
  assets: Record<string, Uint8Array>;
  /** Report file name → bytes. */
  reports: Record<string, Uint8Array>;
}

export type ReadPackageErrorCode =
  | 'package.not-a-zip'
  | 'package.too-large'
  | 'package.manifest-missing'
  | 'package.manifest-invalid'
  | 'package.bad-format'
  | 'package.newer-format'
  | 'package.project-missing'
  | 'package.project-invalid';

export type ReadPackageResult =
  | { ok: true; package: TonnagePackage; diagnostics: Diagnostic[] }
  | { ok: false; error: { code: ReadPackageErrorCode; message: string }; diagnostics: Diagnostic[] };

export interface ReadPackageOptions {
  /** Refuse archives that expand beyond this many bytes (default 256 MiB). */
  maxBytes?: number | undefined;
}

function safeDecode(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function parseJson(bytes: Uint8Array): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, value: JSON.parse(strFromU8(bytes)) as unknown };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Read a `.tonnage.zip` (KERNEL §18.3). Refused (`ok: false`) when the bytes are not a zip, the manifest is
 * missing or invalid, the format is not `tonnage-package`, the format version is newer than this kernel's, or
 * `project.json` is missing or fails `migrate()` (newer schema, invalid). Otherwise the package is returned with
 * diagnostics for what is wrong but survivable:
 *
 * - `package.hash-mismatch` (error): the files do not match the manifest's content hash (altered or damaged);
 * - `package.file-missing` / `package.file-unlisted` (error): `contents` and the archive disagree;
 * - `package.bad-path` (warning): unsafe entry names, skipped;
 * - `package.part-invalid`, `package.pack-invalid`, `package.overrides-invalid`, `package.specs-invalid`
 *   (error): a side file that does not parse, skipped;
 * - `snapshot.hash-mismatch` (error): an issued revision whose content no longer matches its hash.
 */
export function readPackage(bytes: Uint8Array, opts: ReadPackageOptions = {}): ReadPackageResult {
  const diagnostics: Diagnostic[] = [];
  /** `detail` is for whoever looks into a damaged file; the message is what the user reads. */
  const fail = (code: ReadPackageErrorCode, message: string, detail?: string): ReadPackageResult => {
    if (detail !== undefined) diagnostics.push({ severity: 'error', code, message: detail });
    return { ok: false, error: { code, message }, diagnostics };
  };

  const zip = readZip(bytes, opts.maxBytes);
  if (!zip.ok) {
    return zip.reason === 'too-large'
      ? fail('package.too-large', zip.message)
      : fail('package.not-a-zip', 'this is not a Tonnage project file.', zip.message);
  }
  for (const name of zip.skipped) {
    diagnostics.push({
      severity: 'warning',
      code: 'package.bad-path',
      message: `Skipped entry "${name}": unsafe path.`,
      path: name,
    });
  }
  const files = zip.files;

  const manifestBytes = files[PACKAGE_PATHS.manifest];
  if (!manifestBytes) return fail('package.manifest-missing', 'this is not a Tonnage project file.');
  const rawManifest = parseJson(manifestBytes);
  if (!rawManifest.ok)
    return fail(
      'package.manifest-invalid',
      'the file is damaged.',
      `manifest.json is not JSON: ${rawManifest.message}`,
    );
  const head = rawManifest.value as { format?: unknown; formatVersion?: unknown } | null;
  if (head === null || typeof head !== 'object' || head.format !== PACKAGE_FORMAT) {
    return fail('package.bad-format', 'this is not a Tonnage project file.');
  }
  if (typeof head.formatVersion === 'number' && head.formatVersion > PACKAGE_FORMAT_VERSION) {
    return fail(
      'package.newer-format',
      `The package uses format version ${head.formatVersion}; this app reads up to ${PACKAGE_FORMAT_VERSION}. Update the app to open it.`,
    );
  }
  const manifestParsed = PackageManifestSchema.safeParse(rawManifest.value);
  if (!manifestParsed.success) {
    const first = manifestParsed.error.issues[0];
    return fail(
      'package.manifest-invalid',
      'the file is damaged.',
      `manifest.json: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim(),
    );
  }
  const manifest = manifestParsed.data;

  const projectBytes = files[PACKAGE_PATHS.project];
  if (!projectBytes) return fail('package.project-missing', 'there is no project in the file.');
  const rawProject = parseJson(projectBytes);
  if (!rawProject.ok)
    return fail(
      'package.project-invalid',
      'the file is damaged.',
      `project.json is not JSON: ${rawProject.message}`,
    );
  const migrated = migrate(rawProject.value);
  if (!migrated.ok) {
    const issue = migrated.error.issues?.[0];
    return fail(
      'package.project-invalid',
      migrated.error.code === 'newer-version' ? migrated.error.message : 'the project in it cannot be read.',
      `project.json: ${migrated.error.message}${issue ? ` (${issue.path}: ${issue.message})` : ''} [${migrated.error.code}]`,
    );
  }
  const project = migrated.doc;

  // Integrity: the archive against the manifest.
  const present = Object.keys(files).filter((p) => p !== PACKAGE_PATHS.manifest);
  const listed = new Set(manifest.contents);
  for (const p of manifest.contents) {
    if (!(p in files)) {
      diagnostics.push({
        severity: 'error',
        code: 'package.file-missing',
        message: `${p} is listed in the manifest but missing.`,
        path: p,
      });
    }
  }
  for (const p of present) {
    if (!listed.has(p)) {
      diagnostics.push({
        severity: 'error',
        code: 'package.file-unlisted',
        message: `${p} is not listed in the manifest.`,
        path: p,
      });
    }
  }
  const actualHash = packageContentHash(files);
  if (actualHash !== manifest.contentHash) {
    diagnostics.push({
      severity: 'error',
      code: 'package.hash-mismatch',
      message: 'The file was changed after it was saved, or is damaged.',
      path: PACKAGE_PATHS.manifest,
    });
  }
  for (const s of project.snapshots) {
    const v = verifySnapshot(s);
    if (!v.ok) {
      diagnostics.push({
        severity: 'error',
        code: 'snapshot.hash-mismatch',
        message: `Revision ${s.rev} of ${s.inputs.tag} is not as it was when it was issued.`,
        sourceId: s.id,
        path: 'snapshots',
      });
    }
  }

  const parts: Part[] = [];
  const packs: Pack[] = [];
  const assets: Record<string, Uint8Array> = {};
  const reports: Record<string, Uint8Array> = {};
  let datasetOverrides: PackagedOverrides = { pack: [], library: [] };
  let specs: MaterialSpec[] = [];
  let sizeTables: SizeTable[] = [];

  const side = <T>(
    path: string,
    code: string,
    schema: {
      safeParse: (
        v: unknown,
      ) =>
        | { success: true; data: T }
        | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
    },
  ): T | undefined => {
    const raw = parseJson(files[path]!);
    if (!raw.ok) {
      diagnostics.push({
        severity: 'error',
        code,
        message: `${path} is not JSON: ${raw.message}; skipped.`,
        path,
      });
      return undefined;
    }
    const r = schema.safeParse(raw.value);
    if (!r.success) {
      const i = r.error.issues[0];
      diagnostics.push({
        severity: 'error',
        code,
        message: `${path}: ${i ? `${i.path.map(String).join('.')} ${i.message}` : 'invalid'}; skipped.`,
        path,
      });
      return undefined;
    }
    return r.data;
  };

  for (const path of Object.keys(files)) {
    if (path.startsWith(PACKAGE_PATHS.partsDir) && path.endsWith('.json')) {
      const part = side(path, 'package.part-invalid', PartSchema);
      if (part) parts.push(part);
    } else if (path.startsWith(PACKAGE_PATHS.packsDir) && path.endsWith('.json')) {
      const pack = side(path, 'package.pack-invalid', PackSchema);
      if (pack) packs.push(pack);
    } else if (path === PACKAGE_PATHS.datasetOverrides) {
      datasetOverrides = side(path, 'package.overrides-invalid', PackagedOverridesSchema) ?? datasetOverrides;
    } else if (path === PACKAGE_PATHS.sizeTables) {
      sizeTables = side(path, 'package.sizes-invalid', SizeTableSchema.array()) ?? sizeTables;
    } else if (path === PACKAGE_PATHS.specs) {
      specs = side(path, 'package.specs-invalid', MaterialSpecSchema.array()) ?? specs;
    } else if (path.startsWith(PACKAGE_PATHS.assetsDir)) {
      assets[safeDecode(path.slice(PACKAGE_PATHS.assetsDir.length))] = files[path]!;
    } else if (path.startsWith(PACKAGE_PATHS.reportsDir)) {
      reports[path.slice(PACKAGE_PATHS.reportsDir.length)] = files[path]!;
    }
  }

  return {
    ok: true,
    package: { manifest, project, parts, packs, datasetOverrides, sizeTables, specs, assets, reports },
    diagnostics,
  };
}
