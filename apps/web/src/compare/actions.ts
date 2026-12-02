// Package and project compare for the app (PRD §18, KERNEL §18.5, ADR-0093, ADR-0094): reads two packages, or the
// open project written as a package, and hands them to the kernel's `diffPackages`. The open project goes through
// `exportPackage` so it is landed exactly as a package from a file is (library parts become project-scoped, packs
// travel), which makes "open project against a returned package" the same comparison as "package against
// package". Pure apart from the environment passed in; never throws.
import {
  diffPackages,
  readPackage,
  type Diagnostic,
  type EvaluationEnvironment,
  type PackageCompare,
  type ProjectDiff,
  type ProjectDoc,
  type ProjectEquipmentDiff,
} from '@oet/tonnage-core';
import { buildPackageFile } from '../package/actions';

/** One side of a compare as the dialog holds it: package bytes with a display name. */
export interface PackageSource {
  name: string;
  bytes: Uint8Array;
}

export type CompareResult =
  | {
      ok: true;
      compare: PackageCompare;
      /** Display names of the two sides. */
      names: { a: string; b: string };
      /** Read diagnostics of each package that are worth showing (hash mismatches, skipped files). */
      notes: { side: 'a' | 'b'; diagnostic: Diagnostic }[];
      /** The sides whose package no longer matches its recorded hashes. */
      tampered: { a: boolean; b: boolean };
    }
  | { ok: false; side?: 'a' | 'b'; code: string; message: string };

export interface CompareOptions {
  env: EvaluationEnvironment;
  /** `auto` (default) compares only the equipment an equipment package carries; `all` compares everything. */
  scope?: 'auto' | 'all';
}

const TAMPERED = new Set(['package.hash-mismatch', 'snapshot.hash-mismatch']);

/** The open project as a package source: the working state, cost data kept (a rate card makes a cost delta). */
export async function projectSource(
  doc: ProjectDoc,
  env: EvaluationEnvironment,
  now: number,
): Promise<PackageSource | { error: string }> {
  const built = await buildPackageFile(
    doc,
    { kind: 'project', stripCost: false, sender: { name: doc.name }, now },
    env,
  );
  if (!built.ok)
    return { error: built.diagnostics[0]?.message ?? 'The project could not be written as a package.' };
  return { name: doc.name, bytes: built.bytes };
}

/** Reads both packages and diffs them (`diffPackages`). Dataset versions are this machine's, as for an import. */
export function comparePackages(a: PackageSource, b: PackageSource, options: CompareOptions): CompareResult {
  const datasetVersions: Record<string, string> = {};
  for (const [name, ds] of options.env.datasets?.datasets ?? []) datasetVersions[name] = ds.version;
  const ra = readPackage(a.bytes);
  if (!ra.ok) return { ok: false, side: 'a', ...ra.error };
  const rb = readPackage(b.bytes);
  if (!rb.ok) return { ok: false, side: 'b', ...rb.error };
  const compare = diffPackages(ra.package, rb.package, {
    env: options.env,
    datasetVersions,
    scope: options.scope ?? 'auto',
  });
  const notes = [
    ...ra.diagnostics.map((diagnostic) => ({ side: 'a' as const, diagnostic })),
    ...rb.diagnostics.map((diagnostic) => ({ side: 'b' as const, diagnostic })),
  ].filter((n) => n.diagnostic.severity !== 'info');
  return {
    ok: true,
    compare,
    names: { a: a.name, b: b.name },
    notes,
    tampered: {
      a: ra.diagnostics.some((d) => TAMPERED.has(d.code)),
      b: rb.diagnostics.some((d) => TAMPERED.has(d.code)),
    },
  };
}

/** One row of the equipment table. */
export interface EquipmentRow {
  id: string;
  tag: string;
  status: ProjectEquipmentDiff['status'];
  /** "2", "2 → 3", or "—" for the side without it. */
  qty: string;
  /** Fabrication and operating change, × qty, kg (total of modelled + allowance). */
  fabricationKg: number;
  operatingKg: number;
  /** Cost change × qty, when both sides carry a rate card in one currency. */
  costDelta: number | undefined;
  /** Modelled part of the fabrication change, kg (the number a vendor "added 2.3 t" refers to). */
  fabricationModelledKg: number;
}

function qtyText(e: ProjectEquipmentDiff): string {
  const a = e.qtyA;
  const b = e.qtyB;
  if (a === undefined) return String(b ?? '—');
  if (b === undefined) return String(a);
  return a === b ? String(a) : `${a} → ${b}`;
}

/**
 * Equipment table rows in the kernel's order (B's order, then A-only). Tags come from B's project, else A's.
 * `showUnchanged` false leaves out equipment that weighs and is built the same on both sides.
 */
export function equipmentRows(compare: PackageCompare, showUnchanged: boolean): EquipmentRow[] {
  const tags = new Map<string, string>();
  for (const e of compare.a.project.equipment) tags.set(e.id, e.tag);
  for (const e of compare.b.project.equipment) tags.set(e.id, e.tag);
  return compare.diff.equipment
    .filter((e) => showUnchanged || e.status !== 'unchanged')
    .map((e) => ({
      id: e.equipmentId,
      tag: tags.get(e.equipmentId) ?? e.equipmentId,
      status: e.status,
      qty: qtyText(e),
      fabricationKg: e.weights.fabrication.delta.total,
      operatingKg: e.weights.operating.delta.total,
      fabricationModelledKg: e.weights.fabrication.delta.modelled,
      costDelta: e.cost?.total.delta.total,
    }));
}

/** Count of equipment by status. */
export function statusCounts(diff: ProjectDiff): Record<ProjectEquipmentDiff['status'], number> {
  const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  for (const e of diff.equipment) counts[e.status]++;
  return counts;
}
