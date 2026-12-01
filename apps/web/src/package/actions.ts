// Package export and import for the app (PRD §18, KERNEL §18, ADR-0019, ADR-0031): thin wrappers over the
// kernel's `exportPackage`, `readPackage` → `landPackage` and `importEquipment`. Pure apart from the
// environment passed in; the UI (./ExportDialog.tsx, ./ImportDialog.tsx) and the linked local file
// (../store/projectFiles.ts) call these, and persistence stays in ../store/.
import {
  PACKAGE_EXTENSION,
  ProjectDocSchema,
  exportPackage,
  importEquipment,
  landPackage,
  readPackage,
  type Diagnostic,
  type EngineerProfile,
  type EvaluationEnvironment,
  type ImportEquipmentResult,
  type ImportMode,
  type Pack,
  type PackageKind,
  type PackageManifest,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { APP_VERSION } from '../app/version';

/** File-system characters refused on Windows, macOS or Linux, and control characters. */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\\/:*?"<>|\u0000-\u001f]/g;

const safePart = (s: string) => s.replace(UNSAFE, '-').replace(/\s+/g, ' ').trim().slice(0, 80);

/**
 * The download / suggested name of a package: `<project>.tonnage.zip`, `<project> <tag>.tonnage.zip` for one
 * equipment, `<project> <n> equipment.tonnage.zip` for several.
 */
export function packageFileName(
  doc: Pick<ProjectDoc, 'name'>,
  kind: PackageKind,
  tags: readonly string[],
): string {
  const name = safePart(doc.name) || 'project';
  if (kind === 'project' || tags.length === 0) return `${name}${PACKAGE_EXTENSION}`;
  const what = tags.length === 1 ? safePart(tags[0]!) : `${tags.length} equipment`;
  return `${name} ${what}${PACKAGE_EXTENSION}`;
}

export interface ExportRequest {
  kind: PackageKind;
  /** Equipment of an `equipment` package, in any order (written in project order). */
  equipmentIds?: readonly string[] | undefined;
  /** "Strip cost data" (PRD §16): the rate card is left out. */
  stripCost: boolean;
  sender: EngineerProfile;
  /** Clock, ms since the epoch. */
  now: number;
  appVersion?: string | undefined;
}

export type BuildPackageFileResult =
  | {
      ok: true;
      bytes: Uint8Array;
      fileName: string;
      manifest: PackageManifest;
      diagnostics: Diagnostic[];
    }
  | { ok: false; diagnostics: Diagnostic[] };

/** Builds a `.tonnage.zip` of `doc` (or some of its equipment) with the kernel. Never throws. */
export async function buildPackageFile(
  doc: ProjectDoc,
  req: ExportRequest,
  env: EvaluationEnvironment,
): Promise<BuildPackageFileResult> {
  const chosen = new Set(req.equipmentIds ?? []);
  const equipmentIds =
    req.kind === 'equipment' ? doc.equipment.filter((e) => chosen.has(e.id)).map((e) => e.id) : undefined;
  // Written in schema order: an in-memory document keeps the key order of its edits, a read one has the
  // schema's, and `project.json` is hashed as bytes — so a round trip must not depend on edit history.
  const parsed = ProjectDocSchema.safeParse(doc);
  const r = exportPackage(parsed.success ? parsed.data : doc, env, {
    kind: req.kind,
    equipmentIds,
    exportedAt: new Date(req.now).toISOString(),
    appVersion: req.appVersion ?? APP_VERSION,
    sender: req.sender,
    stripCost: req.stripCost,
  });
  if (!r.ok) return r;
  const tags = doc.equipment.filter((e) => equipmentIds?.includes(e.id)).map((e) => e.tag);
  return {
    ok: true,
    bytes: r.bytes,
    fileName: packageFileName(doc, req.kind, tags),
    manifest: r.manifest,
    diagnostics: r.diagnostics,
  };
}

/** A package read and landed, waiting for the user to choose where it goes. */
export interface ImportPreview {
  fileName: string;
  manifest: PackageManifest;
  /** The landed project: the sender's library data as project-scoped copies (KERNEL §18.4). */
  project: ProjectDoc;
  /** Packs the package carries (installed packs arrive with M4; see ADR-0031). */
  packs: Pack[];
  diagnostics: Diagnostic[];
  /** Ids of package equipment the open project already has (merge or copy applies to these). */
  collisions: string[];
  /** This browser already stores a project with the package project's id. */
  localCopy: boolean;
  /** The files or an issued revision no longer match their hashes: changed after export, or damaged. */
  tampered: boolean;
}

export type PreviewImportResult =
  | { ok: true; preview: ImportPreview }
  | { ok: false; code: string; message: string; diagnostics: Diagnostic[] };

export interface PreviewImportOptions {
  env: EvaluationEnvironment;
  /** The open project, if any. */
  current: ProjectDoc | null;
  /** Ids of projects stored in this browser. */
  localProjectIds: ReadonlySet<string>;
}

/** Reads and lands a package (KERNEL §18.3–18.4) without changing anything. Never throws. */
export async function previewImport(
  bytes: Uint8Array,
  fileName: string,
  { env, current, localProjectIds }: PreviewImportOptions,
): Promise<PreviewImportResult> {
  const read = readPackage(bytes);
  if (!read.ok) return { ok: false, ...read.error, diagnostics: read.diagnostics };
  const datasetVersions: Record<string, string> = {};
  for (const [name, ds] of env.datasets?.datasets ?? []) datasetVersions[name] = ds.version;
  const landed = landPackage(read.package, { datasetVersions });
  const diagnostics = [...read.diagnostics, ...landed.diagnostics];
  if (landed.packs.length > 0) {
    diagnostics.push({
      severity: 'info',
      code: 'app.packs-not-installed',
      message: `${landed.packs.length} standard pack(s) in the package are not installed; pack import arrives with custom parts and packs.`,
    });
  }
  const have = new Set(current?.equipment.map((e) => e.id) ?? []);
  return {
    ok: true,
    preview: {
      fileName,
      manifest: read.package.manifest,
      project: landed.project,
      packs: landed.packs,
      diagnostics,
      collisions: landed.project.equipment.filter((e) => have.has(e.id)).map((e) => e.id),
      localCopy: localProjectIds.has(landed.project.id),
      tampered: diagnostics.some(
        (d) => d.code === 'package.hash-mismatch' || d.code === 'snapshot.hash-mismatch',
      ),
    },
  };
}

/**
 * The project to open from a package. As sent, unless `newProjectId` is given (to keep both when this browser
 * already has the project): then the project gets that id and `name`, and equipment and line ids are kept so a
 * diff against the local project still pairs them (PRD §18).
 */
export function openAsProject(
  preview: Pick<ImportPreview, 'project'>,
  opts: { newProjectId?: string | undefined; name?: string | undefined } = {},
): ProjectDoc {
  if (opts.newProjectId === undefined) return preview.project;
  return { ...preview.project, id: opts.newProjectId, name: opts.name ?? preview.project.name };
}

/** Adds the package's equipment to the open project (PRD §18: merge = same id → new revision, or copy). */
export function importIntoProject(
  target: ProjectDoc,
  preview: Pick<ImportPreview, 'project'>,
  opts: { mode: ImportMode; now: number; newId: () => string },
): ImportEquipmentResult {
  return importEquipment(target, preview.project, {
    mode: opts.mode,
    importedAt: new Date(opts.now).toISOString(),
    newId: opts.newId,
  });
}
