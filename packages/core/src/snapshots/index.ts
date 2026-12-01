// snapshots/: issue revision, content hash, verification (docs/KERNEL.md §17, DATA-MODEL §7, PRD §17, ADR-0019).
// A snapshot freezes one equipment's inputs, the resolved settings, part versions and dataset rows, and the full
// result. Pure: ids, timestamps and the engineer profile are passed in.
import { evaluateEquipment, type EquipmentEvaluation, type EvaluationContext } from '../evaluate/equipment';
import type { Equipment } from '../model/equipment';
import type { Diagnostic } from '../model/lines';
import { SnapshotSchema, type ProjectDoc, type Snapshot } from '../model/project';
import { CURRENT_SCHEMA_VERSION } from '../model/scalars';
import type { EngineerProfile, ProjectSettings } from '../model/settings';
import { cloneJson, contentHash } from './hash';

export { canonicalJson, cloneJson, contentHash, sha256Hex, utf8 } from './hash';

/** The three parts of a snapshot its `contentHash` covers. */
export type SnapshotContent = Pick<Snapshot, 'inputs' | 'resolved' | 'result'>;

const { inputs: InputsSchema, resolved: ResolvedSchema, result: ResultSchema } = SnapshotSchema.shape;

/** Settings without the rate card: cost data is not hashed (KERNEL §17.1), so stripping it keeps hashes valid. */
function withoutCost(settings: ProjectSettings): ProjectSettings {
  const { rateCard: _rateCard, ...rest } = settings;
  return rest;
}

/**
 * The content hash of a snapshot (KERNEL §17.1): `sha256-` + hex SHA-256 of the canonical JSON of
 * `{ inputs, resolved, result }`, each first normalised through its schema (so a snapshot and its JSON round
 * trip hash the same) and with `resolved.settings.rateCard` left out (cost is not part of the weight record,
 * and a package exported with "strip cost data" must still verify). Metadata (id, rev, reason, issuedAt,
 * preparedBy, appVersion, datasetVersions) is not hashed: the rows themselves are. Never throws on valid input.
 */
export function snapshotContentHash(content: SnapshotContent): string {
  const inputs = InputsSchema.parse(content.inputs);
  const resolved = ResolvedSchema.parse(content.resolved);
  const result = ResultSchema.parse(content.result);
  return contentHash({ inputs, resolved: { ...resolved, settings: withoutCost(resolved.settings) }, result });
}

export interface SnapshotVerification {
  ok: boolean;
  /** The hash recorded on the snapshot. */
  recorded: string;
  /** The hash recomputed from its content. */
  actual: string;
}

/** Recompute a snapshot's content hash and compare it with the recorded one (KERNEL §17.1). Never throws. */
export function verifySnapshot(snapshot: Snapshot): SnapshotVerification {
  let actual: string;
  try {
    actual = snapshotContentHash(snapshot);
  } catch {
    actual = 'invalid';
  }
  return { ok: actual === snapshot.contentHash, recorded: snapshot.contentHash, actual };
}

/**
 * The next working revision label after issuing `rev` (KERNEL §17.2): a trailing number is incremented keeping
 * its width (`0` → `1`, `R09` → `R10`, `9` → `10`); trailing letters count like a spreadsheet column, keeping
 * case (`A` → `B`, `Z` → `AA`, `rev b` → `rev c`); anything else gets `-1` appended (`IFC-` → `IFC--1`).
 */
export function nextRevLabel(rev: string): string {
  const num = /^(.*?)(\d+)$/.exec(rev);
  if (num) {
    const digits = num[2]!;
    const next = String(BigInt(digits) + 1n).padStart(digits.length, '0');
    return num[1]! + next;
  }
  const letters = /^(.*?)([A-Za-z]+)$/.exec(rev);
  if (letters) {
    const tail = letters[2]!;
    const upper = tail === tail.toUpperCase();
    const chars = tail.toUpperCase().split('');
    let i = chars.length - 1;
    for (; i >= 0; i--) {
      if (chars[i] === 'Z') chars[i] = 'A';
      else {
        chars[i] = String.fromCharCode(chars[i]!.charCodeAt(0) + 1);
        break;
      }
    }
    const next = (i < 0 ? 'A' : '') + chars.join('');
    return letters[1]! + (upper ? next : next.toLowerCase());
  }
  return `${rev}-1`;
}

export interface SnapshotMeta {
  /** New snapshot id (a UUID; the app mints v7). */
  id: string;
  /** ISO date-time with offset. */
  issuedAt: string;
  preparedBy: EngineerProfile;
  /** App version string (`package.json` of the web app). */
  appVersion: string;
  /** Revision label; defaults to the equipment's `workingRev`. */
  rev?: string | undefined;
  reason?: string | undefined;
}

/**
 * Build a snapshot from an equipment and its evaluation (DATA-MODEL §7, KERNEL §17.2): deep copies of the
 * inputs, `evaluation.resolved` (settings, parts, dataset rows), `evaluation.result`, the dataset versions and
 * the content hash. Validated against `SnapshotSchema`: invalid metadata (a non-UUID id, a bad timestamp)
 * returns `snapshot.invalid` instead of a snapshot. Never throws.
 */
export function buildSnapshot(
  equipment: Equipment,
  evaluation: EquipmentEvaluation,
  meta: SnapshotMeta,
): { ok: true; snapshot: Snapshot } | { ok: false; diagnostics: Diagnostic[] } {
  const draft = {
    id: meta.id,
    equipmentId: equipment.id,
    rev: meta.rev ?? equipment.workingRev,
    ...(meta.reason === undefined ? {} : { reason: meta.reason }),
    issuedAt: meta.issuedAt,
    preparedBy: meta.preparedBy,
    appVersion: meta.appVersion,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    datasetVersions: { ...evaluation.resolved.datasetVersions },
    inputs: equipment,
    resolved: {
      settings: evaluation.resolved.settings,
      parts: evaluation.resolved.parts,
      datasetRows: evaluation.resolved.datasetRows,
    },
    result: evaluation.result,
    contentHash: `sha256-${'0'.repeat(64)}`,
  };
  // Parsing deep-copies and normalises (unknown keys of inputs dropped, result kept), so later edits to the
  // working equipment can never reach the snapshot.
  const parsed = SnapshotSchema.safeParse(cloneJson(draft));
  if (!parsed.success) {
    return {
      ok: false,
      diagnostics: parsed.error.issues.map((i) => ({
        severity: 'error' as const,
        code: 'snapshot.invalid',
        message: `Snapshot ${i.path.join('.') || '(root)'}: ${i.message}`,
        sourceId: equipment.id,
        path: i.path.join('.'),
      })),
    };
  }
  const snapshot = parsed.data;
  snapshot.contentHash = snapshotContentHash(snapshot);
  return { ok: true, snapshot };
}

export interface IssueRevisionOptions extends SnapshotMeta {
  /** Working revision after issue; defaults to `nextRevLabel(rev)`. */
  nextWorkingRev?: string | undefined;
}

export type IssueRevisionResult =
  | { ok: true; snapshot: Snapshot; project: ProjectDoc; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

/**
 * Issue a revision of one equipment of `ctx.project` (PRD §17, KERNEL §17.2): evaluate it, freeze the snapshot,
 * and return a new project with the snapshot appended, the equipment's `workingRev` advanced and `updatedAt` set
 * to `issuedAt`. The input project is not modified. Refused (no project returned) when the equipment is unknown
 * (`snapshot.equipment-unknown`), the rev label is already issued for it (`snapshot.rev-exists`: snapshots are
 * immutable), or the metadata is invalid (`snapshot.invalid`). Evaluation diagnostics stay on the snapshot's
 * result; a result with errors is still issued, with a `snapshot.has-errors` warning. Never throws.
 */
export function issueRevision(
  ctx: EvaluationContext,
  equipmentId: string,
  opts: IssueRevisionOptions,
): IssueRevisionResult {
  const project = ctx.project;
  const equipment = project.equipment.find((e) => e.id === equipmentId);
  if (!equipment) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'error',
          code: 'snapshot.equipment-unknown',
          message: `No equipment ${equipmentId} in project ${project.name}.`,
          sourceId: equipmentId,
        },
      ],
    };
  }
  const rev = opts.rev ?? equipment.workingRev;
  const clash = project.snapshots.find((s) => s.equipmentId === equipmentId && s.rev === rev);
  if (clash) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'error',
          code: 'snapshot.rev-exists',
          message: `${equipment.tag} rev ${rev} was already issued on ${clash.issuedAt}; issued revisions are immutable. Use another rev label.`,
          sourceId: equipmentId,
          path: 'workingRev',
        },
      ],
    };
  }
  const built = buildSnapshot(equipment, evaluateEquipment(ctx, equipment), { ...opts, rev });
  if (!built.ok) return built;
  const snapshot = built.snapshot;

  const diagnostics: Diagnostic[] = [];
  const errors = snapshot.result.diagnostics.filter((d) => d.severity === 'error').length;
  if (errors > 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'snapshot.has-errors',
      message: `${equipment.tag} rev ${rev} was issued with ${errors} evaluation error${errors === 1 ? '' : 's'}.`,
      sourceId: equipmentId,
    });
  }
  const nextRev = opts.nextWorkingRev ?? nextRevLabel(rev);
  const next: ProjectDoc = {
    ...project,
    updatedAt: opts.issuedAt,
    equipment: project.equipment.map((e) => (e.id === equipmentId ? { ...e, workingRev: nextRev } : e)),
    snapshots: [...project.snapshots, snapshot],
  };
  return { ok: true, snapshot, project: next, diagnostics };
}

/** The snapshots of one equipment in issue order (as stored). */
export function snapshotsOf(project: ProjectDoc, equipmentId: string): Snapshot[] {
  return project.snapshots.filter((s) => s.equipmentId === equipmentId);
}
