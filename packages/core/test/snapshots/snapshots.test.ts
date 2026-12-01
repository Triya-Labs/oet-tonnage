// snapshots/ (docs/KERNEL.md §17, DATA-MODEL §7, PRD §17): issue revision, content hash, verification, rev labels.
// Weights: E1's support is the library plate, 1 m² × 0.010 m × 7850 = 78.5 kg; its spool is NPS 6 SCH 40 with
// the pack (OD 110) and library (wall 5) overrides: π/4 · (110² − 100²) mm² = 525π mm² → 525π · 1e-6 m² × 1 m ×
// 7850 = 4.12125π = 12.947288… kg. Fabrication modelled 78.5 + 12.947288… = 91.447288… kg; preliminary allowance
// 0.10 → 9.144728… kg.
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  SnapshotSchema,
  createEvaluationContext,
  evaluateEquipment,
  issueRevision,
  nextRevLabel,
  snapshotContentHash,
  snapshotsOf,
  verifySnapshot,
  type IssueRevisionOptions,
  type ProjectDoc,
} from '../../src/index';
import { E1, E2, PROFILE, SENDER_ENV, e1, senderProject, uid } from '../fixtures/package';

const META: IssueRevisionOptions = {
  id: uid('5001'),
  issuedAt: '2026-12-02T09:30:00+05:30',
  preparedBy: PROFILE,
  appVersion: '0.1.0',
  reason: 'Issued for enquiry',
};

function issue(project: ProjectDoc = senderProject(), id = E1, meta: Partial<IssueRevisionOptions> = {}) {
  return issueRevision(createEvaluationContext(project, SENDER_ENV), id, { ...META, ...meta });
}

function issued(project?: ProjectDoc) {
  const r = issue(project);
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r;
}

describe('nextRevLabel', () => {
  it.each([
    ['0', '1'],
    ['9', '10'],
    ['R09', 'R10'],
    ['Rev 1', 'Rev 2'],
    ['A', 'B'],
    ['Z', 'AA'],
    ['AZ', 'BA'],
    ['b', 'c'],
    ['rev z', 'rev aa'],
    ['P1-', 'P1--1'],
  ])('%s → %s', (rev, next) => {
    expect(nextRevLabel(rev)).toBe(next);
  });
});

describe('issueRevision', () => {
  it('freezes inputs, resolved data and the result, and advances the working rev', () => {
    const project = senderProject();
    const { snapshot, project: next, diagnostics } = issued(project);
    expect(diagnostics).toEqual([]);
    expect(snapshot).toMatchObject({
      id: uid('5001'),
      equipmentId: E1,
      rev: 'A',
      reason: 'Issued for enquiry',
      issuedAt: '2026-12-02T09:30:00+05:30',
      preparedBy: PROFILE,
      appVersion: '0.1.0',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      datasetVersions: { 'pipe.b36': '1.0.0' },
    });
    expect(SnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(snapshot.inputs).toEqual(e1());
    // The frozen evaluation is the pipeline's own.
    const ev = evaluateEquipment(createEvaluationContext(project, SENDER_ENV), e1());
    expect(snapshot.result).toEqual(ev.result);
    expect(snapshot.resolved).toEqual({
      settings: ev.resolved.settings,
      parts: ev.resolved.parts,
      datasetRows: ev.resolved.datasetRows,
    });
    // 78.5 + 4.12125π, allowance 10 %.
    expect(snapshot.result.weights.fabrication.modelled).toBeCloseTo(78.5 + 4.12125 * Math.PI, 9);
    expect(snapshot.result.weights.fabrication.allowance).toBeCloseTo(0.1 * (78.5 + 4.12125 * Math.PI), 9);
    // The library part and the overridden dataset row are frozen with the revision.
    expect(snapshot.resolved.parts.map((p) => `${p.id}@${p.version}`)).toEqual([
      'lib-plate@1.0.0',
      'test-spool@1.0.0',
    ]);
    expect(snapshot.resolved.datasetRows['pipe.b36|6|40']).toMatchObject({
      values: { odMm: 110, wallMm: 5 },
    });
    expect(snapshot.contentHash).toMatch(/^sha256-[0-9a-f]{64}$/);

    expect(next.snapshots).toEqual([snapshot]);
    expect(next.equipment.find((e) => e.id === E1)!.workingRev).toBe('B');
    expect(next.equipment.find((e) => e.id === E2)!.workingRev).toBe('A');
    expect(next.updatedAt).toBe(META.issuedAt);
    // The input project is untouched.
    expect(project.snapshots).toEqual([]);
    expect(project.equipment[0]!.workingRev).toBe('A');
  });

  it('is deterministic: issuing twice gives deep-equal snapshots and the same hash', () => {
    expect(issued().snapshot).toEqual(issued().snapshot);
  });

  it('is independent of later edits to the working state', () => {
    const { snapshot, project } = issued();
    const hash = snapshot.contentHash;
    const eq = project.equipment[0]!;
    eq.tag = 'V-101-EDITED';
    eq.supports[0]!.part.qty = 5;
    project.settings.weldMetalPct = 0.02;
    expect(snapshot.inputs.tag).toBe('V-101');
    expect(snapshot.resolved.settings.weldMetalPct).toBe(0);
    expect(verifySnapshot(snapshot)).toEqual({ ok: true, recorded: hash, actual: hash });
  });

  it('uses opts.rev and opts.nextWorkingRev when given', () => {
    const r = issue(senderProject(), E1, { rev: '0', nextWorkingRev: 'IFC' });
    expect(r.ok && r.snapshot.rev).toBe('0');
    expect(r.ok && r.project.equipment[0]!.workingRev).toBe('IFC');
  });

  it('refuses a rev label already issued for that equipment (snapshots are immutable)', () => {
    const first = issued();
    const again = issueRevision(createEvaluationContext(first.project, SENDER_ENV), E1, {
      ...META,
      id: uid('5002'),
      rev: 'A',
    });
    expect(again.ok).toBe(false);
    expect(again.diagnostics.map((d) => d.code)).toEqual(['snapshot.rev-exists']);
    // The same label on another equipment is fine.
    const other = issueRevision(createEvaluationContext(first.project, SENDER_ENV), E2, {
      ...META,
      id: uid('5003'),
      rev: 'A',
    });
    expect(other.ok).toBe(true);
    expect(other.ok && snapshotsOf(other.project, E2).map((s) => s.rev)).toEqual(['A']);
    expect(other.ok && snapshotsOf(other.project, E1).map((s) => s.rev)).toEqual(['A']);
  });

  it('refuses an unknown equipment and invalid metadata', () => {
    expect(issue(senderProject(), uid('fff')).diagnostics.map((d) => d.code)).toEqual([
      'snapshot.equipment-unknown',
    ]);
    const bad = issue(senderProject(), E1, { id: 'not-a-uuid', issuedAt: 'yesterday' });
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ['snapshot.invalid', 'id'],
      ['snapshot.invalid', 'issuedAt'],
    ]);
  });

  it('issues a result with errors but warns', () => {
    const p = senderProject();
    p.equipment[0] = e1({
      supports: [{ id: uid('5a9'), part: { partId: 'no-such-part', partVersion: '1.0.0', qty: 1 } }],
    });
    const r = issue(p);
    expect(r.ok).toBe(true);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['snapshot.has-errors']);
    expect(r.ok && r.snapshot.result.diagnostics.some((d) => d.code === 'part.not-found')).toBe(true);
  });
});

describe('snapshotContentHash / verifySnapshot', () => {
  it('survives a JSON round trip (the stored form) unchanged', () => {
    const { snapshot } = issued();
    const back = SnapshotSchema.parse(JSON.parse(JSON.stringify(snapshot)));
    expect(snapshotContentHash(back)).toBe(snapshot.contentHash);
    expect(verifySnapshot(back).ok).toBe(true);
  });

  it('does not cover metadata or cost: rev, reason, profile and the rate card can change without a mismatch', () => {
    const { snapshot } = issued();
    const relabelled = { ...snapshot, rev: 'Z', reason: 'other', preparedBy: { name: 'B' } };
    expect(verifySnapshot(relabelled).ok).toBe(true);
    const stripped = structuredClone(snapshot);
    delete stripped.resolved.settings.rateCard;
    expect(snapshot.resolved.settings.rateCard).toBeDefined();
    expect(snapshotContentHash(stripped)).toBe(snapshot.contentHash);
  });

  it('detects a changed input, resolved row or result', () => {
    const { snapshot } = issued();
    const a = structuredClone(snapshot);
    a.inputs.tag = 'V-102';
    const b = structuredClone(snapshot);
    (b.resolved.datasetRows['pipe.b36|6|40'] as { values: { wallMm: number } }).values.wallMm = 6;
    const c = structuredClone(snapshot);
    c.result.weights.fabrication.total += 1;
    for (const s of [a, b, c]) {
      const v = verifySnapshot(s);
      expect(v.ok).toBe(false);
      expect(v.recorded).toBe(snapshot.contentHash);
      expect(v.actual).not.toBe(snapshot.contentHash);
    }
  });

  it('keeps unknown result keys (a newer app’s outputs) inside the hash', () => {
    const { snapshot } = issued();
    const newer = structuredClone(snapshot);
    (newer.result as Record<string, unknown>).cgMm = { x: 1 };
    expect(snapshotContentHash(newer)).not.toBe(snapshot.contentHash);
  });

  it('reports an invalid snapshot as a mismatch instead of throwing', () => {
    const { snapshot } = issued();
    const broken = { ...snapshot, inputs: { nonsense: true } } as unknown as typeof snapshot;
    expect(verifySnapshot(broken)).toEqual({ ok: false, recorded: snapshot.contentHash, actual: 'invalid' });
  });
});
