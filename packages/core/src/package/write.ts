// Package export (docs/KERNEL.md §18.2, PRD §18, ADR-0019): a self-contained `.tonnage.zip` with the project (or
// selected equipment), the custom data it references from outside the project, assets and optional reports.
import { datasetKey, groupOf } from '../datasets/keys';
import {
  createEvaluationContext,
  evaluateEquipment,
  type EquipmentEvaluation,
  type EvaluationEnvironment,
} from '../evaluate/equipment';
import { MATERIALS_DATASET } from '../materials/dataset';
import { specById } from '../materials/library';
import type { Diagnostic } from '../model/lines';
import type { Pack, Part } from '../model/parts';
import type { ProjectDoc } from '../model/project';
import { CURRENT_SCHEMA_VERSION } from '../model/scalars';
import type { DatasetOverride, EngineerProfile, MaterialSpec } from '../model/settings';
import { canonicalJson, cloneJson, contentHash, sha256Hex, utf8 } from '../snapshots/hash';
import {
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
  PACKAGE_PATHS,
  versionedFileName,
  type PackageKind,
  type PackageManifest,
  type PackagedOverrides,
} from './manifest';
import { isSafePackagePath, writeZip, type PackageFileMap } from './zip';

export interface ExportPackageOptions {
  kind: PackageKind;
  /** Equipment to include in an `equipment` package, in project order. Ignored for a `project` package. */
  equipmentIds?: readonly string[] | undefined;
  /** ISO date-time with offset. */
  exportedAt: string;
  appVersion: string;
  sender: EngineerProfile;
  /** "Strip cost data" (PRD §16): drop the rate card from the project and its snapshots. */
  stripCost?: boolean | undefined;
  /** Asset id → bytes. Only assets the package references are written. */
  assets?: Readonly<Record<string, Uint8Array>> | undefined;
  /** Report file name → bytes, written under `reports/` (e.g. the generated PDFs). */
  reports?: Readonly<Record<string, Uint8Array>> | undefined;
}

export type BuildPackageResult =
  | { ok: true; manifest: PackageManifest; files: PackageFileMap; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

export type ExportPackageResult =
  | { ok: true; bytes: Uint8Array; manifest: PackageManifest; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

const json = (v: unknown): Uint8Array => utf8(`${JSON.stringify(v, null, 2)}\n`);

/**
 * A hashed JSON file: pretty-printed with every object's keys sorted (the key order of `canonicalJson`), so the
 * bytes, and the package `contentHash` over them, depend on content only, not on the key order an in-memory
 * document picked up from its edits (issue #58).
 */
const sortedJson = (v: unknown): Uint8Array => json(JSON.parse(canonicalJson(v)));

/** The package `contentHash` (KERNEL §18.1): hash of `{ files: { path: sha256-<hex> } }` over every file but the manifest. */
export function packageContentHash(files: PackageFileMap): string {
  const hashes: Record<string, string> = {};
  for (const path of Object.keys(files).sort()) {
    if (path === PACKAGE_PATHS.manifest) continue;
    hashes[path] = `sha256-${sha256Hex(files[path]!)}`;
  }
  return contentHash({ files: hashes });
}

/** Every `imageAssetId` value anywhere in `value`, in first-found order. */
function collectAssetIds(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const v of value) collectAssetIds(v, into);
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'imageAssetId' && typeof v === 'string') into.add(v);
      else collectAssetIds(v, into);
    }
  }
}

function err(code: string, message: string, extra: Partial<Diagnostic> = {}): Diagnostic {
  return { severity: 'error', code, message, ...extra };
}

/**
 * The project document a package carries (KERNEL §18.2). A `project` package carries the whole project; an
 * `equipment` package carries the selected equipment, their snapshots, the sub-categories they use and the
 * project's scoped data that the evaluations use. With `stripCost` the rate card is removed from the settings
 * and from every snapshot's resolved settings (their content hashes stay valid: cost is not hashed).
 */
function packagedProject(
  project: ProjectDoc,
  ids: ReadonlySet<string>,
  kind: PackageKind,
  evaluations: readonly EquipmentEvaluation[],
  stripCost: boolean,
): ProjectDoc {
  const doc = cloneJson(project);
  if (kind === 'equipment') {
    doc.equipment = doc.equipment.filter((e) => ids.has(e.id));
    doc.snapshots = doc.snapshots.filter((s) => ids.has(s.equipmentId));
    const subs = new Set(doc.equipment.map((e) => e.subCategoryId));
    doc.subCategories = doc.subCategories.filter((s) => subs.has(s.id));
    const usedParts = new Set(
      evaluations.flatMap((ev) =>
        (ev.result.parts ?? [])
          .filter((u) => u.layer === 'project')
          .map((u) => `${u.partId}@${u.partVersion}`),
      ),
    );
    doc.scoped.parts = doc.scoped.parts.filter((p) => usedParts.has(`${p.id}@${p.version}`));
    const usedSpecs = specIdsUsed(doc, evaluations);
    doc.scoped.specs = doc.scoped.specs.filter((s) => usedSpecs.has(s.id));
    const usedRows = rowKeysUsed(evaluations);
    doc.scoped.datasetOverrides = doc.scoped.datasetOverrides.filter((o) => overrideMatters(o, usedRows));
    if (doc.scoped.sizeTables) {
      const tables = tableNamesUsed(evaluations);
      doc.scoped.sizeTables = doc.scoped.sizeTables.filter((s) => tables.has(s.table));
    }
  }
  if (stripCost) {
    delete doc.settings.rateCard;
    for (const s of doc.snapshots) delete s.resolved.settings.rateCard;
  }
  return doc;
}

/** Spec ids the evaluations resolved, plus every spec id the form-defaults name. */
function specIdsUsed(project: ProjectDoc, evaluations: readonly EquipmentEvaluation[]): Set<string> {
  const ids = new Set<string>();
  for (const ev of evaluations) {
    for (const p of ev.result.primitives ?? []) if (p.material) ids.add(p.material.specId);
  }
  for (const id of Object.values(project.settings.formDefaults)) ids.add(id);
  for (const e of project.equipment)
    for (const id of Object.values(e.formDefaultsOverride ?? {})) ids.add(id);
  return ids;
}

/** `<dataset>|<canonical key>` of every dataset row the evaluations served. */
function rowKeysUsed(evaluations: readonly EquipmentEvaluation[]): Set<string> {
  return new Set(evaluations.flatMap((ev) => Object.keys(ev.resolved.datasetRows)));
}

/** `<dataset>|<canonical key>` of an override, or its raw key when it does not parse (then it matches nothing). */
function overrideRowKey(o: DatasetOverride): string {
  const k = datasetKey(o.dataset, o.key);
  return k.ok ? `${o.dataset}|${k.key}` : `\u0000${o.dataset}|${o.key}`;
}

/**
 * Whether the exported weights can depend on an override: its row was served, or it belongs to a table that is read as a
 * whole (material densities; the load-rated support sizes a size is picked from).
 */
function overrideMatters(o: DatasetOverride, usedRows: ReadonlySet<string>): boolean {
  return (
    usedRows.has(overrideRowKey(o)) || o.dataset === MATERIALS_DATASET || groupOf(o.dataset) === 'support'
  );
}

/** Names of the lookup tables of every part the evaluations expanded. */
function tableNamesUsed(evaluations: readonly EquipmentEvaluation[]): Set<string> {
  return new Set(
    evaluations.flatMap((ev) => ev.resolved.parts.flatMap((p) => (p.tables ?? []).map((t) => t.name))),
  );
}

/**
 * Assemble a package's files without zipping them (KERNEL §18.2). Evaluates the exported equipment with `env`
 * (the sender's datasets, libraries and packs) to find what they reference from outside the project:
 *
 * - `project.json`: the project (or the selected equipment, see `packagedProject`), cost stripped if asked;
 * - `parts/<id>@<version>.json`: user-library parts the evaluations expanded (built-in parts ship with the app,
 *   project parts are in `project.json`, pack parts travel in their pack);
 * - `packs/<id>@<version>.json`: installed packs the project references in `scoped.packs`;
 * - `datasets/overrides.json`: pack- and library-layer dataset overrides of rows the evaluations used;
 * - `supports/sizes.json`: the sender's own support sizes for all projects, for the tables used (§15.8);
 * - `materials/specs.json`: user-library material specs the evaluations or form-defaults use;
 * - `assets/<id>`: every `imageAssetId` referenced anywhere in those files; `reports/<name>`: `opts.reports`;
 * - `manifest.json` (DATA-MODEL §8) with the dataset versions, sorted contents and the package content hash.
 *
 * Missing pieces are diagnostics, not failures: a referenced pack not installed (`package.pack-missing`) or an
 * asset without bytes (`package.asset-missing`). Refused: an `equipment` package naming no or unknown equipment
 * (`package.equipment-unknown`, `package.no-equipment`) and unsafe report names (`package.bad-path`). Pure.
 */
export function buildPackage(
  project: ProjectDoc,
  env: EvaluationEnvironment,
  opts: ExportPackageOptions,
): BuildPackageResult {
  const diagnostics: Diagnostic[] = [];
  let ids: Set<string>;
  if (opts.kind === 'equipment') {
    const wanted = opts.equipmentIds ?? [];
    if (wanted.length === 0) {
      return {
        ok: false,
        diagnostics: [err('package.no-equipment', 'An equipment package needs at least one equipment.')],
      };
    }
    const known = new Set(project.equipment.map((e) => e.id));
    const unknown = wanted.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      return {
        ok: false,
        diagnostics: unknown.map((id) =>
          err('package.equipment-unknown', `No equipment ${id} in project ${project.name}.`, {
            sourceId: id,
          }),
        ),
      };
    }
    ids = new Set(wanted);
  } else {
    ids = new Set(project.equipment.map((e) => e.id));
  }
  for (const name of Object.keys(opts.reports ?? {})) {
    if (!isSafePackagePath(name) || name.includes('/')) {
      return {
        ok: false,
        diagnostics: [err('package.bad-path', `Report name "${name}" is not a plain file name.`)],
      };
    }
  }

  const ctx = createEvaluationContext(project, env);
  const evaluations = project.equipment.filter((e) => ids.has(e.id)).map((e) => evaluateEquipment(ctx, e));
  const stripCost = opts.stripCost === true;
  const doc = packagedProject(project, ids, opts.kind, evaluations, stripCost);

  const files: PackageFileMap = {};
  files[PACKAGE_PATHS.project] = sortedJson(doc);

  // Library parts expanded (resolved.parts holds the effective Part of each id@version used).
  const libraryParts = new Map<string, Part>();
  for (const ev of evaluations) {
    for (const use of ev.result.parts ?? []) {
      if (use.layer !== 'library') continue;
      const key = `${use.partId}@${use.partVersion}`;
      const part = ev.resolved.parts.find((p) => p.id === use.partId && p.version === use.partVersion);
      if (part && !libraryParts.has(key)) libraryParts.set(key, part);
    }
  }
  for (const part of libraryParts.values()) {
    files[versionedFileName(PACKAGE_PATHS.partsDir, part.id, part.version)] = sortedJson(part);
  }

  // Packs the project references.
  const packs: Pack[] = [];
  for (const ref of doc.scoped.packs) {
    const pack = (env.packs ?? []).find((p) => p.id === ref.packId);
    if (!pack) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.pack-missing',
        message: `Pack ${ref.name} (${ref.packId} v${ref.version}) is referenced but not installed, so it is not in the package.`,
        sourceId: ref.packId,
        path: 'scoped.packs',
      });
      continue;
    }
    packs.push(pack);
    files[versionedFileName(PACKAGE_PATHS.packsDir, pack.id, pack.version)] = sortedJson(pack);
  }

  // Dataset overrides from outside the project, for the rows used.
  const usedRows = rowKeysUsed(evaluations);
  const pick = (list: readonly DatasetOverride[] | undefined): DatasetOverride[] =>
    (list ?? []).filter((o) => overrideMatters(o, usedRows));
  const overrides: PackagedOverrides = {
    pack: pick(env.datasetOverrides?.pack),
    library: pick(env.datasetOverrides?.library),
  };
  if (overrides.pack.length + overrides.library.length > 0)
    files[PACKAGE_PATHS.datasetOverrides] = sortedJson(overrides);

  // Own support sizes for all projects, for the tables used.
  const tables = tableNamesUsed(evaluations);
  const sizeTables = (env.sizeTables ?? []).filter((s) => tables.has(s.table));
  if (sizeTables.length > 0) files[PACKAGE_PATHS.sizeTables] = sortedJson(sizeTables);

  // Library material specs used.
  const specs: MaterialSpec[] = [];
  for (const id of specIdsUsed(doc, evaluations)) {
    const found = specById(ctx.materials, id);
    if (found && found.layer === 'library') specs.push(found.spec);
  }
  specs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (specs.length > 0) files[PACKAGE_PATHS.specs] = sortedJson(specs);

  // Assets referenced anywhere in what the package carries.
  const assetIds = new Set<string>();
  collectAssetIds([doc, [...libraryParts.values()], packs], assetIds);
  for (const id of assetIds) {
    const bytes = opts.assets?.[id];
    if (bytes === undefined) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.asset-missing',
        message: `Reference image ${id} is referenced but its file was not supplied; the package opens without it.`,
        sourceId: id,
      });
      continue;
    }
    files[`${PACKAGE_PATHS.assetsDir}${encodeURIComponent(id)}`] = bytes;
  }
  for (const [name, bytes] of Object.entries(opts.reports ?? {}))
    files[`${PACKAGE_PATHS.reportsDir}${name}`] = bytes;

  const datasetVersions: Record<string, string> = {};
  for (const ev of evaluations) Object.assign(datasetVersions, ev.resolved.datasetVersions);
  const sortedVersions: Record<string, string> = {};
  for (const k of Object.keys(datasetVersions).sort()) sortedVersions[k] = datasetVersions[k]!;

  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appVersion: opts.appVersion,
    kind: opts.kind,
    exportedAt: opts.exportedAt,
    sender: opts.sender,
    datasetVersions: sortedVersions,
    contents: Object.keys(files).sort(),
    stripped: { cost: stripCost },
    contentHash: packageContentHash(files),
  };
  files[PACKAGE_PATHS.manifest] = json(manifest);
  return { ok: true, manifest, files, diagnostics };
}

/**
 * Export a `.tonnage.zip` package (PRD §18, KERNEL §18.2): `buildPackage` then a deterministic zip, so the same
 * project, environment and options give the same bytes. Pure; never throws.
 */
export function exportPackage(
  project: ProjectDoc,
  env: EvaluationEnvironment,
  opts: ExportPackageOptions,
): ExportPackageResult {
  const built = buildPackage(project, env, opts);
  if (!built.ok) return built;
  return { ok: true, bytes: writeZip(built.files), manifest: built.manifest, diagnostics: built.diagnostics };
}
