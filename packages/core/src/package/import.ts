// Project-scoped import (docs/KERNEL.md §18.4, PRD §18, ADR-0019): custom data from a package lands as
// project-scoped copies, never in the recipient's global library; equipment and line ids are preserved; an
// equipment that already exists is merged as a new revision or added as a copy. Pure; never throws.
import { datasetKey } from '../datasets/keys';
import { rowName, tableName } from '../datasets/names';
import type { Equipment } from '../model/equipment';
import { isUuid } from '../model/ids';
import type { Diagnostic } from '../model/lines';
import type { Pack, Part, SizeTable } from '../model/parts';
import type { ProjectDoc, Snapshot } from '../model/project';
import type { DatasetOverride, MaterialSpec } from '../model/settings';
import { canonicalJson, cloneJson } from '../snapshots/hash';
import type { TonnagePackage } from './read';

export interface LandPackageOptions {
  /** Dataset name → version loaded on this machine; versions that differ from the manifest are reported. */
  datasetVersions?: Readonly<Record<string, string>> | undefined;
}

export interface LandedPackage {
  /** The package project with the sender's library parts, specs and dataset overrides as project-scoped copies. */
  project: ProjectDoc;
  /** Packs carried by the package, for the caller to make available to the evaluation (`env.packs`). */
  packs: Pack[];
  assets: Record<string, Uint8Array>;
  reports: Record<string, Uint8Array>;
  diagnostics: Diagnostic[];
}

const same = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);

function rowKey(o: DatasetOverride): string {
  const k = datasetKey(o.dataset, o.key);
  return k.ok ? `${o.dataset}|${k.key}` : `\u0000${o.dataset}|${o.key}`;
}

/**
 * Collapse the sender's pack and library overrides into the project layer (KERNEL §18.4): per dataset row,
 * values apply pack ← library ← project (the same order the resolver uses), and the result is one project
 * override keeping the id and note of its highest-layer source. Rows only the project overrides are unchanged;
 * the original project order is kept and new rows follow in package order.
 */
function collapseOverrides(
  project: readonly DatasetOverride[],
  pack: readonly DatasetOverride[],
  library: readonly DatasetOverride[],
): DatasetOverride[] {
  const below = new Map<string, DatasetOverride>();
  for (const o of [...pack, ...library]) {
    const k = rowKey(o);
    const prev = below.get(k);
    below.set(
      k,
      prev ? { ...o, values: { ...prev.values, ...o.values } } : { ...o, values: { ...o.values } },
    );
  }
  const out: DatasetOverride[] = [];
  for (const o of project) {
    const k = rowKey(o);
    const b = below.get(k);
    if (b) {
      out.push({ ...o, values: { ...b.values, ...o.values } });
      below.delete(k);
    } else out.push(o);
  }
  // A project with two overrides of one row keeps both; the lower ones were merged into the first.
  return [...out, ...below.values()];
}

/** The sender's own sizes for all projects under the project's own (KERNEL §15.8, §18.4). */
function collapseSizeTables(project: readonly SizeTable[], library: readonly SizeTable[]): SizeTable[] {
  const out = [...project];
  for (const lib of library) {
    const i = out.findIndex((s) => s.table === lib.table);
    const mine = out[i];
    if (!mine) out.push(lib);
    else if (!mine.whole) {
      const rows = new Map(lib.rows.map((r) => [r.key, r]));
      for (const r of mine.rows) {
        const below = rows.get(r.key);
        rows.set(r.key, {
          key: r.key,
          values: { ...below?.values, ...r.values },
          ...(below?.sections || r.sections ? { sections: { ...below?.sections, ...r.sections } } : {}),
        });
      }
      out[i] = {
        ...mine,
        whole: lib.whole,
        ...(lib.upTo === undefined ? {} : { upTo: lib.upTo }),
        rows: [...rows.values()].sort((a, b) => a.key - b.key),
      };
    }
  }
  return out;
}

/**
 * Land a read package as a self-contained project (KERNEL §18.4): the user-library parts and material specs it
 * carries become `scoped.parts` / `scoped.specs` with `scope: 'project'`; the sender's pack and library dataset
 * overrides are collapsed into `scoped.datasetOverrides`. Entries the project already has (same part id and
 * version, same spec id) are kept; a different body under the same identity is `package.part-conflict` /
 * `package.spec-conflict` (warning, the project copy wins). Packs are returned, not installed. With
 * `opts.datasetVersions`, a dataset the manifest pins at another version gives `package.dataset-version`
 * (warning: built-in rows may differ; issued revisions keep their frozen rows) and one not loaded gives
 * `package.dataset-missing`. Nothing enters the global library.
 */
export function landPackage(pkg: TonnagePackage, opts: LandPackageOptions = {}): LandedPackage {
  const diagnostics: Diagnostic[] = [];
  const project = cloneJson(pkg.project);

  const parts: Part[] = [...project.scoped.parts];
  for (const p of pkg.parts) {
    const existing = parts.find((q) => q.id === p.id && q.version === p.version);
    const landed: Part = { ...cloneJson(p), scope: 'project' };
    if (!existing) parts.push(landed);
    else if (!same({ ...existing, scope: 'project' }, landed)) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.part-conflict',
        message: `${p.name} is in the file twice with different sizes; the one of the project is kept.`,
        sourceId: p.id,
        path: 'scoped.parts',
      });
    }
  }
  const specs: MaterialSpec[] = [...project.scoped.specs];
  for (const s of pkg.specs) {
    const existing = specs.find((q) => q.id === s.id);
    const landed: MaterialSpec = { ...cloneJson(s), scope: 'project' };
    if (!existing) specs.push(landed);
    else if (!same({ ...existing, scope: 'project' }, landed)) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.spec-conflict',
        message: `The grade ${s.name} is in the file twice with different values; the one of the project is kept.`,
        sourceId: s.id,
        path: 'scoped.specs',
      });
    }
  }
  project.scoped.parts = parts;
  project.scoped.specs = specs;
  project.scoped.datasetOverrides = collapseOverrides(
    project.scoped.datasetOverrides,
    cloneJson(pkg.datasetOverrides.pack),
    cloneJson(pkg.datasetOverrides.library),
  );
  const sizeTables = collapseSizeTables(project.scoped.sizeTables ?? [], cloneJson(pkg.sizeTables ?? []));
  if (sizeTables.length > 0) project.scoped.sizeTables = sizeTables;

  if (opts.datasetVersions) {
    for (const [name, version] of Object.entries(pkg.manifest.datasetVersions)) {
      const here = opts.datasetVersions[name];
      if (here === undefined) {
        diagnostics.push({
          severity: 'warning',
          code: 'package.dataset-missing',
          message: `The file uses a ${tableName(name)} that is not loaded here; what needs it cannot be weighed.`,
          sourceId: name,
        });
      } else if (here !== version) {
        diagnostics.push({
          severity: 'warning',
          code: 'package.dataset-version',
          message: `The file was saved with another issue of the ${tableName(name)}. Weights may differ a little; issued revisions keep theirs.`,
          sourceId: name,
        });
      }
    }
  }

  return {
    project,
    packs: cloneJson(pkg.packs),
    assets: { ...pkg.assets },
    reports: { ...pkg.reports },
    diagnostics,
  };
}

export type ImportMode = 'merge' | 'copy';

export interface ImportEquipmentOptions {
  /**
   * What to do with an equipment whose id the target already has: `merge` replaces the working state and adds
   * the package's revisions (PRD §18 "same ID → new revision"); `copy` adds it under new ids. An equipment the
   * target does not have is added as-is in both modes.
   */
  mode: ImportMode;
  /** ISO date-time; becomes the target's `updatedAt`. */
  importedAt: string;
  /** Mints new UUIDs for `copy` (the app passes its v7 factory). Required when a copy is needed. */
  newId?: (() => string) | undefined;
  /** Equipment of the source to import; default all, in source order. */
  equipmentIds?: readonly string[] | undefined;
}

export interface ImportEquipmentResult {
  project: ProjectDoc;
  /** Ids added without a collision. */
  added: string[];
  /** Ids merged into existing equipment. */
  merged: string[];
  /** Collisions added as copies: source id → new id. */
  copied: { from: string; to: string }[];
  diagnostics: Diagnostic[];
}

/**
 * Give an equipment fresh ids (KERNEL §18.4 copy): every UUID under an `id` key (the equipment, elements, rows,
 * items, layers) is replaced by `newId()` — the equipment's first, then in sorted-key walk order — and every string equal to a replaced id anywhere in the
 * equipment (e.g. `elementId`) follows. References outside the equipment (sub-category, parts, specs) are kept.
 */
export function remapEquipmentIds(
  equipment: Equipment,
  newId: () => string,
): { equipment: Equipment; map: Map<string, string> } {
  const map = new Map<string, string>();
  const collect = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v !== null && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      for (const k of Object.keys(o).sort()) {
        const x = o[k];
        if (k === 'id' && typeof x === 'string' && isUuid(x) && !map.has(x)) map.set(x, newId());
        else collect(x);
      }
    }
  };
  // The equipment's own id first, then the rest in sorted-key order (independent of how the JSON was written).
  if (isUuid(equipment.id)) map.set(equipment.id, newId());
  collect(equipment);
  const rewrite = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v;
    if (Array.isArray(v)) return v.map(rewrite);
    if (v !== null && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = rewrite(x);
      return out;
    }
    return v;
  };
  return { equipment: rewrite(equipment) as Equipment, map };
}

/**
 * Import equipment from a landed package project into a target project (PRD §18, KERNEL §18.4). Returns a new
 * target; the inputs are not modified.
 *
 * - **No collision:** the equipment is added with its ids and its revisions.
 * - **merge:** the working state replaces the target's; the package's revisions the target lacks (by snapshot id)
 *   are appended. A snapshot id present on both with different content keeps the target's
 *   (`package.snapshot-conflict`); a new revision whose rev label the target already issued is still added
 *   (`package.rev-duplicate`, warning) so neither side's record is lost.
 * - **copy:** the equipment is added under new ids (`remapEquipmentIds`); its revisions belong to the original
 *   and are not copied (`package.copy-revisions-skipped`, info). Without `newId` it is skipped
 *   (`package.copy-needs-ids`).
 * - Sub-categories the target lacks are added from the source (same id, ordered after the target's).
 * - Project-scoped data is merged by identity (part id + version, spec id, override dataset row, pack id); the
 *   target's entry wins a conflict (`package.part-conflict`, `package.spec-conflict`, `package.override-conflict`,
 *   `package.pack-version`, warnings). Project settings stay the target's; when the source's differ (rate card
 *   aside) a `package.settings-differ` info says so, since weights follow the target's rule and allowance matrices.
 * - An id the source does not have is `package.equipment-unknown` (error, skipped).
 */
export function importEquipment(
  target: ProjectDoc,
  source: ProjectDoc,
  opts: ImportEquipmentOptions,
): ImportEquipmentResult {
  const diagnostics: Diagnostic[] = [];
  const project = cloneJson(target);
  const added: string[] = [];
  const merged: string[] = [];
  const copied: { from: string; to: string }[] = [];

  const ids = opts.equipmentIds ?? source.equipment.map((e) => e.id);
  const subIds = new Set(project.subCategories.map((s) => s.id));
  let nextOrder = project.subCategories.reduce((m, s) => Math.max(m, s.order + 1), 0);
  const addSubCategory = (id: string): void => {
    if (subIds.has(id)) return;
    const sub = source.subCategories.find((s) => s.id === id);
    if (!sub) return;
    project.subCategories.push({ ...sub, order: nextOrder++ });
    subIds.add(id);
  };

  for (const id of ids) {
    const eq = source.equipment.find((e) => e.id === id);
    if (!eq) {
      diagnostics.push({
        severity: 'error',
        code: 'package.equipment-unknown',
        message: 'An equipment you picked is not in the file.',
        sourceId: id,
      });
      continue;
    }
    const snaps = source.snapshots.filter((s) => s.equipmentId === id);
    const at = project.equipment.findIndex((e) => e.id === id);
    if (at < 0) {
      project.equipment.push(cloneJson(eq));
      project.snapshots.push(...cloneJson(snaps));
      addSubCategory(eq.subCategoryId);
      added.push(id);
      continue;
    }
    if (opts.mode === 'merge') {
      project.equipment[at] = cloneJson(eq);
      for (const s of snaps) mergeSnapshot(project, s, eq.tag, diagnostics);
      addSubCategory(eq.subCategoryId);
      merged.push(id);
      continue;
    }
    if (!opts.newId) {
      diagnostics.push({
        severity: 'error',
        code: 'package.copy-needs-ids',
        message: `${eq.tag} already exists; adding it as a copy needs new ids, and none were supplied.`,
        sourceId: id,
      });
      continue;
    }
    const { equipment: copy } = remapEquipmentIds(cloneJson(eq), opts.newId);
    project.equipment.push(copy);
    addSubCategory(copy.subCategoryId);
    copied.push({ from: id, to: copy.id });
    if (snaps.length > 0) {
      diagnostics.push({
        severity: 'info',
        code: 'package.copy-revisions-skipped',
        message: `${eq.tag} was added as a copy; its ${snaps.length} issued revision${snaps.length === 1 ? '' : 's'} stay with the original.`,
        sourceId: copy.id,
      });
    }
  }

  mergeScoped(project, source, diagnostics);
  const { rateCard: _a, ...ts } = project.settings;
  const { rateCard: _b, ...ss } = source.settings;
  if (!same(ts, ss)) {
    diagnostics.push({
      severity: 'info',
      code: 'package.settings-differ',
      message: `The package's project settings differ from this project's; imported equipment is weighed with this project's settings.`,
      path: 'settings',
    });
  }
  project.updatedAt = opts.importedAt;
  return { project, added, merged, copied, diagnostics };
}

function mergeSnapshot(project: ProjectDoc, s: Snapshot, tag: string, diagnostics: Diagnostic[]): void {
  const existing = project.snapshots.find((x) => x.id === s.id);
  if (existing) {
    if (existing.contentHash !== s.contentHash) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.snapshot-conflict',
        message: `${tag} revision ${s.rev} in the file differs from the one in this project; the one in this project is kept.`,
        sourceId: s.id,
        path: 'snapshots',
      });
    }
    return;
  }
  if (project.snapshots.some((x) => x.equipmentId === s.equipmentId && x.rev === s.rev)) {
    diagnostics.push({
      severity: 'warning',
      code: 'package.rev-duplicate',
      message: `${tag} rev ${s.rev} in the file was issued separately from this project's rev ${s.rev}; both are kept.`,
      sourceId: s.id,
      path: 'snapshots',
    });
  }
  project.snapshots.push(cloneJson(s));
}

function mergeScoped(project: ProjectDoc, source: ProjectDoc, diagnostics: Diagnostic[]): void {
  const scoped = project.scoped;
  for (const p of source.scoped.parts) {
    const existing = scoped.parts.find((q) => q.id === p.id && q.version === p.version);
    if (!existing) scoped.parts.push(cloneJson(p));
    else if (!same(existing, p)) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.part-conflict',
        message: `${p.name} in the file differs from the one in this project; the one in this project is kept.`,
        sourceId: p.id,
        path: 'scoped.parts',
      });
    }
  }
  for (const s of source.scoped.specs) {
    const existing = scoped.specs.find((q) => q.id === s.id);
    if (!existing) scoped.specs.push(cloneJson(s));
    else if (!same(existing, s)) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.spec-conflict',
        message: `The grade ${s.name} in the file differs from the one in this project; the one in this project is kept.`,
        sourceId: s.id,
        path: 'scoped.specs',
      });
    }
  }
  const byRow = new Map<string, DatasetOverride[]>();
  for (const o of scoped.datasetOverrides) {
    const k = rowKey(o);
    byRow.set(k, [...(byRow.get(k) ?? []), o]);
  }
  for (const o of source.scoped.datasetOverrides) {
    const mine = byRow.get(rowKey(o));
    if (!mine) {
      scoped.datasetOverrides.push(cloneJson(o));
      byRow.set(rowKey(o), [o]);
    } else if (!mine.some((m) => same(m.values, o.values))) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.override-conflict',
        message: `The ${tableName(o.dataset)} has another value for ${rowName(o.key)} in the file than in this project; the one in this project is kept.`,
        sourceId: o.id,
        path: 'scoped.datasetOverrides',
      });
    }
  }
  for (const s of source.scoped.sizeTables ?? []) {
    const existing = (scoped.sizeTables ?? []).find((q) => q.table === s.table);
    if (!existing) scoped.sizeTables = [...(scoped.sizeTables ?? []), cloneJson(s)];
    else if (!same({ ...existing, id: '' }, { ...s, id: '' })) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.sizes-conflict',
        message:
          "The file has support sizes of its own that differ from this project's; those of this project are kept.",
        sourceId: s.id,
        path: 'scoped.sizeTables',
      });
    }
  }
  for (const ref of source.scoped.packs) {
    const existing = scoped.packs.find((r) => r.packId === ref.packId);
    if (!existing) scoped.packs.push({ ...ref });
    else if (existing.version !== ref.version) {
      diagnostics.push({
        severity: 'warning',
        code: 'package.pack-version',
        message: `The file uses another issue of the company standard ${ref.name}; the one of this project is kept.`,
        sourceId: ref.packId,
        path: 'scoped.packs',
      });
    }
  }
}
