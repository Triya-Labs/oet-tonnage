// Revisions (PRD §17, KERNEL §17–18, ADR-0033): issue a revision of one equipment, list its snapshots, verify
// their hashes and compare any two of {issued snapshots, working state}. Thin wrappers over the kernel's
// snapshots/ and package/diff: the snapshot, its hash and every weight and delta come from `@oet/tonnage-core`
// (rules/web.md). Pure: ids, clock, profile and environment are passed in.
import {
  canonicalJson,
  createEvaluationContext,
  diffCosts,
  diffEquipmentResults,
  equipmentCost,
  snapshotCost,
  issueRevision,
  nextRevLabel,
  snapshotsOf,
  verifySnapshot,
  type EngineerProfile,
  type CostDiff,
  type Diagnostic,
  type EquipmentCost,
  type Equipment,
  type EquipmentDiff,
  type EquipmentResult,
  type EvaluationEnvironment,
  type IssueRevisionResult,
  type ProjectDoc,
  type Snapshot,
} from '@oet/tonnage-core';

/** What the "Issue revision" form holds. Strings as typed; trimmed on issue. */
export interface IssueForm {
  /** Label of the revision being issued; defaults to the equipment's working rev. */
  rev: string;
  /** Working rev after issue; defaults to the kernel's `nextRevLabel(rev)`. */
  nextWorkingRev: string;
  reason: string;
  preparedBy: EngineerProfile;
}

export type IssueField = 'rev' | 'nextWorkingRev' | 'name';
export type IssueProblem = 'required' | 'revExists' | 'nextSameAsRev' | 'nextExists';
export type IssueErrors = Partial<Record<IssueField, IssueProblem>>;

/** Form defaults: rev = working rev, next = `nextRevLabel(rev)`, prepared-by from the stored profile. */
export function issueDefaults(
  equipment: Pick<Equipment, 'workingRev'>,
  profile?: EngineerProfile,
): IssueForm {
  return {
    rev: equipment.workingRev,
    nextWorkingRev: nextRevLabel(equipment.workingRev),
    reason: '',
    preparedBy: profile ? { ...profile } : { name: '' },
  };
}

/** Rev labels already issued for an equipment (issue order). */
export function issuedRevs(doc: ProjectDoc, equipmentId: string): string[] {
  return snapshotsOf(doc, equipmentId).map((s) => s.rev);
}

/**
 * Problems that would make the kernel refuse the issue, or leave the equipment in a state that cannot be issued
 * next time: a blank rev or name, a rev label already issued (snapshots are immutable), a next working rev equal
 * to the rev being issued or already issued. Empty object = can issue.
 */
export function validateIssue(doc: ProjectDoc, equipmentId: string, form: IssueForm): IssueErrors {
  const errors: IssueErrors = {};
  const issued = new Set(issuedRevs(doc, equipmentId));
  const rev = form.rev.trim();
  const next = form.nextWorkingRev.trim();
  if (rev === '') errors.rev = 'required';
  else if (issued.has(rev)) errors.rev = 'revExists';
  if (next === '') errors.nextWorkingRev = 'required';
  else if (next === rev) errors.nextWorkingRev = 'nextSameAsRev';
  else if (issued.has(next)) errors.nextWorkingRev = 'nextExists';
  if (form.preparedBy.name.trim() === '') errors.name = 'required';
  return errors;
}

/** The profile as stored and stamped: trimmed, empty optional fields dropped. */
export function cleanProfile(p: EngineerProfile): EngineerProfile {
  const out: EngineerProfile = { name: p.name.trim() };
  for (const k of ['initials', 'company', 'role', 'contact'] as const) {
    const v = p[k]?.trim();
    if (v) out[k] = v;
  }
  return out;
}

export interface IssueMeta {
  /** New snapshot id (UUID v7). */
  id: string;
  /** ISO date-time. */
  issuedAt: string;
  appVersion: string;
}

/**
 * Issue a revision of `equipmentId` (PRD §17): the kernel evaluates the equipment against `env` (the same
 * environment the live panel uses, so the snapshot's weights are the ones on screen), freezes the snapshot with
 * its content hash and returns the next project with the working rev advanced. A form that fails
 * `validateIssue` is refused before the kernel is called.
 */
export function issueEquipmentRevision(
  doc: ProjectDoc,
  env: EvaluationEnvironment,
  equipmentId: string,
  form: IssueForm,
  meta: IssueMeta,
): IssueRevisionResult {
  const errors = validateIssue(doc, equipmentId, form);
  const first = Object.entries(errors)[0];
  if (first) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'error',
          code: 'revisions.form-invalid',
          message: `${first[0]}: ${first[1]}`,
          sourceId: equipmentId,
          path: first[0],
        },
      ],
    };
  }
  const reason = form.reason.trim();
  return issueRevision(createEvaluationContext(doc, env), equipmentId, {
    id: meta.id,
    issuedAt: meta.issuedAt,
    appVersion: meta.appVersion,
    preparedBy: cleanProfile(form.preparedBy),
    rev: form.rev.trim(),
    nextWorkingRev: form.nextWorkingRev.trim(),
    ...(reason === '' ? {} : { reason }),
  });
}

/** One issued revision as the list shows it. */
export interface RevisionRow {
  id: string;
  rev: string;
  issuedAt: string;
  preparedBy: string;
  reason: string;
  /** Fabrication total per unit, kg (from the frozen result). */
  fabricationKg: number;
  /** Operating total per unit, kg. */
  operatingKg: number;
  errors: number;
  contentHash: string;
  /** The recorded hash matches the content recomputed now (KERNEL §17.1). */
  verified: boolean;
}

function profileText(p: EngineerProfile): string {
  return [p.name, p.initials && `(${p.initials})`, p.company && `· ${p.company}`].filter(Boolean).join(' ');
}

/** Rows for the revision list, newest first, each with its hash verified. */
export function revisionRows(doc: ProjectDoc, equipmentId: string): RevisionRow[] {
  return snapshotsOf(doc, equipmentId)
    .map((s) => ({
      id: s.id,
      rev: s.rev,
      issuedAt: s.issuedAt,
      preparedBy: profileText(s.preparedBy),
      reason: s.reason ?? '',
      fabricationKg: s.result.weights.fabrication.total,
      operatingKg: s.result.weights.operating.total,
      errors: s.result.diagnostics.filter((d) => d.severity === 'error').length,
      contentHash: s.contentHash,
      verified: verifySnapshot(s).ok,
    }))
    .reverse();
}

/** A side of a comparison: the working state or an issued snapshot. */
export type CompareSide = 'working' | { snapshotId: string };

/** Equipment inputs compared field by field; `workingRev` always differs after an issue and is left out. */
const IGNORED_INPUTS = new Set(['workingRev']);

/**
 * Top-level equipment fields whose values differ (canonical JSON, absent = undefined), in `b`'s key order then
 * `a`-only keys. `workingRev` is ignored. Tells the user *what* they changed; the line diff tells them what it
 * weighed.
 */
export function changedInputs(a: Equipment, b: Equipment): string[] {
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  const ra = a as unknown as Record<string, unknown>;
  const rb = b as unknown as Record<string, unknown>;
  return keys.filter(
    (k) => !IGNORED_INPUTS.has(k) && canonicalJson(ra[k] ?? null) !== canonicalJson(rb[k] ?? null),
  );
}

export interface Comparison {
  /** Rev labels; the working side reads "<rev> (working)" in the UI. */
  revA: string;
  revB: string;
  workingA: boolean;
  workingB: boolean;
  diff: EquipmentDiff;
  /** Equipment fields that differ (see `changedInputs`). */
  inputs: string[];
  /** Cost per unit when both sides carry a rate card in one currency (ADR-0093). */
  cost?: CostDiff;
  /** Why there is no cost delta (`diff.cost-one-side`, `diff.cost-currency-mismatch`). */
  costDiagnostics: Diagnostic[];
}

interface Side {
  rev: string;
  working: boolean;
  inputs: Equipment;
  result: EquipmentResult;
  cost: EquipmentCost | undefined;
}

function resolveSide(
  doc: ProjectDoc,
  working: { equipment: Equipment; result: EquipmentResult } | null,
  side: CompareSide,
): Side | null {
  if (side === 'working') {
    if (!working) return null;
    return {
      rev: working.equipment.workingRev,
      working: true,
      inputs: working.equipment,
      result: working.result,
      // The working state is priced with the project's card now, as a snapshot is with the card it froze.
      cost: equipmentCost(working.equipment, working.result, doc.settings.rateCard, {
        scrapPct: working.equipment.settingsOverride?.scrapPct ?? doc.settings.scrapPct,
      }),
    };
  }
  const s: Snapshot | undefined = doc.snapshots.find((x) => x.id === side.snapshotId);
  return s ? { rev: s.rev, working: false, inputs: s.inputs, result: s.result, cost: snapshotCost(s) } : null;
}

/**
 * Compare two sides of one equipment (PRD §18 diff view): per-bucket weights and line changes from the kernel's
 * `diffEquipmentResults` (deltas are B − A, per unit), plus the changed input fields. `working` is the live
 * evaluation of the equipment (null while it is being evaluated). Null when a side is missing.
 */
export function compareRevisions(
  doc: ProjectDoc,
  working: { equipment: Equipment; result: EquipmentResult } | null,
  a: CompareSide,
  b: CompareSide,
): Comparison | null {
  const sa = resolveSide(doc, working, a);
  const sb = resolveSide(doc, working, b);
  if (!sa || !sb) return null;
  const { cost, diagnostics } = diffCosts(sa.cost, sb.cost);
  return {
    revA: sa.rev,
    revB: sb.rev,
    workingA: sa.working,
    workingB: sb.working,
    diff: diffEquipmentResults(sa.result, sb.result),
    inputs: changedInputs(sa.inputs, sb.inputs),
    ...(cost ? { cost } : {}),
    costDiagnostics: diagnostics,
  };
}

/** Default comparison: the latest issued revision → the working state; null when nothing is issued. */
export function defaultSides(rows: readonly RevisionRow[]): { a: CompareSide; b: CompareSide } | null {
  const latest = rows[0];
  if (!latest) return null;
  return { a: { snapshotId: latest.id }, b: 'working' };
}

/** `CompareSide` ⇄ `<select>` value. */
export function sideKey(side: CompareSide): string {
  return side === 'working' ? 'working' : side.snapshotId;
}
export function sideFromKey(key: string): CompareSide {
  return key === 'working' ? 'working' : { snapshotId: key };
}
