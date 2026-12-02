import { ProjectDocSchema, evaluateProject, type Equipment, type ProjectDoc } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { ENV, fixtureProject } from '../reports/__fixtures__/project';
import {
  changedInputs,
  cleanProfile,
  compareRevisions,
  defaultSides,
  issueDefaults,
  issueEquipmentRevision,
  revisionRows,
  sideFromKey,
  sideKey,
  validateIssue,
  type IssueForm,
} from './revisions';

const SNAP1 = '0190a1b2-0000-7000-8000-0000000000f1';
const SNAP2 = '0190a1b2-0000-7000-8000-0000000000f2';
const META = { id: SNAP1, issuedAt: '2026-12-01T10:00:00Z', appVersion: '0.0.1' };

function form(patch: Partial<IssueForm> = {}): IssueForm {
  return {
    rev: 'A',
    nextWorkingRev: 'B',
    reason: 'For enquiry',
    preparedBy: { name: 'A. Engineer' },
    ...patch,
  };
}

function issued(): { doc: ProjectDoc; eqId: string } {
  const doc = fixtureProject();
  const eqId = doc.equipment[0]!.id;
  const r = issueEquipmentRevision(doc, ENV, eqId, form(), META);
  if (!r.ok) throw new Error(r.diagnostics[0]!.message);
  return { doc: r.project, eqId };
}

/** The working state of V-101 with its shell thickness changed, evaluated. */
function thicker(doc: ProjectDoc, eqId: string, thickness: number) {
  const equipment = doc.equipment.map((e): Equipment => {
    if (e.id !== eqId || !('elements' in e.body)) return e;
    return {
      ...e,
      body: { ...e.body, elements: e.body.elements.map((el) => ({ ...el, thickness })) },
    } as Equipment;
  });
  const next = { ...doc, equipment };
  const result = evaluateProject(next, ENV);
  const i = next.equipment.findIndex((e) => e.id === eqId);
  return { doc: next, working: { equipment: next.equipment[i]!, result: result.equipment[i]!.result } };
}

describe('issue form', () => {
  it('defaults rev to the working rev and next to the kernel next label', () => {
    expect(issueDefaults({ workingRev: 'A' })).toEqual({
      rev: 'A',
      nextWorkingRev: 'B',
      reason: '',
      preparedBy: { name: '' },
    });
    expect(issueDefaults({ workingRev: 'R09' }, { name: 'S. P', company: 'EPC' })).toMatchObject({
      nextWorkingRev: 'R10',
      preparedBy: { name: 'S. P', company: 'EPC' },
    });
  });

  it('requires rev, next rev and a name; refuses an issued rev and next = rev', () => {
    const { doc, eqId } = issued();
    expect(validateIssue(doc, eqId, form({ rev: 'B', nextWorkingRev: 'C' }))).toEqual({});
    expect(
      validateIssue(doc, eqId, form({ rev: ' ', nextWorkingRev: '', preparedBy: { name: ' ' } })),
    ).toEqual({
      rev: 'required',
      nextWorkingRev: 'required',
      name: 'required',
    });
    expect(validateIssue(doc, eqId, form({ rev: 'A', nextWorkingRev: 'B' }))).toEqual({ rev: 'revExists' });
    expect(validateIssue(doc, eqId, form({ rev: 'B', nextWorkingRev: 'B' }))).toEqual({
      nextWorkingRev: 'nextSameAsRev',
    });
    expect(validateIssue(doc, eqId, form({ rev: 'B', nextWorkingRev: 'A' }))).toEqual({
      nextWorkingRev: 'nextExists',
    });
    // Another equipment's rev A does not clash.
    expect(validateIssue(doc, doc.equipment[1]!.id, form())).toEqual({});
  });

  it('trims the profile and drops empty optional fields', () => {
    expect(cleanProfile({ name: ' A. Engineer ', initials: ' AE', company: '', role: '  ' })).toEqual({
      name: 'A. Engineer',
      initials: 'AE',
    });
  });
});

describe('issueEquipmentRevision', () => {
  it('appends a verified snapshot stamped with the form and advances the working rev', () => {
    const doc = fixtureProject();
    const eqId = doc.equipment[0]!.id;
    const r = issueEquipmentRevision(
      doc,
      ENV,
      eqId,
      form({
        rev: ' A ',
        nextWorkingRev: ' B ',
        reason: ' ',
        preparedBy: { name: ' A. Engineer ', company: 'EPC' },
      }),
      META,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(ProjectDocSchema.safeParse(r.project).success).toBe(true);
    expect(r.snapshot).toMatchObject({
      id: SNAP1,
      equipmentId: eqId,
      rev: 'A',
      issuedAt: '2026-12-01T10:00:00Z',
      appVersion: '0.0.1',
      preparedBy: { name: 'A. Engineer', company: 'EPC' },
    });
    expect(r.snapshot.reason).toBeUndefined();
    expect(r.snapshot.contentHash).toMatch(/^sha256-[0-9a-f]{64}$/);
    expect(r.project.equipment[0]!.workingRev).toBe('B');
    expect(r.project.snapshots).toHaveLength(1);
    // The input project is untouched.
    expect(doc.snapshots).toHaveLength(0);
    expect(doc.equipment[0]!.workingRev).toBe('A');
    // The frozen weights are the live evaluation's.
    const live = evaluateProject(doc, ENV).equipment[0]!.result;
    expect(r.snapshot.result.weights).toEqual(live.weights);
  });

  it('refuses an invalid form without calling the kernel', () => {
    const { doc, eqId } = issued();
    const r = issueEquipmentRevision(doc, ENV, eqId, form(), { ...META, id: SNAP2 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.diagnostics[0]).toMatchObject({ code: 'revisions.form-invalid', path: 'rev' });
  });
});

describe('revisionRows', () => {
  it('lists snapshots newest first with weights, prepared-by and a verified hash', () => {
    const { doc, eqId } = issued();
    const r = issueEquipmentRevision(doc, ENV, eqId, form({ rev: 'B', nextWorkingRev: 'C', reason: '' }), {
      ...META,
      id: SNAP2,
      issuedAt: '2026-12-02T10:00:00Z',
    });
    if (!r.ok) throw new Error('issue B');
    const rows = revisionRows(r.project, eqId);
    expect(rows.map((x) => x.rev)).toEqual(['B', 'A']);
    expect(rows[1]).toMatchObject({
      id: SNAP1,
      preparedBy: 'A. Engineer',
      reason: 'For enquiry',
      errors: 0,
      verified: true,
    });
    expect(rows[1]!.fabricationKg).toBe(r.project.snapshots[0]!.result.weights.fabrication.total);
    expect(rows[1]!.operatingKg).toBe(r.project.snapshots[0]!.result.weights.operating.total);
    expect(revisionRows(r.project, r.project.equipment[1]!.id)).toEqual([]);
  });

  it('flags a snapshot whose content no longer matches its hash', () => {
    const { doc, eqId } = issued();
    const tampered = structuredClone(doc);
    tampered.snapshots[0]!.result.weights.fabrication.total += 1;
    expect(revisionRows(tampered, eqId)[0]!.verified).toBe(false);
  });

  it('formats prepared-by with initials and company', () => {
    const doc = fixtureProject();
    const eqId = doc.equipment[0]!.id;
    const r = issueEquipmentRevision(
      doc,
      ENV,
      eqId,
      form({ preparedBy: { name: 'Asha Rao', initials: 'AR', company: 'EPC Ltd' } }),
      META,
    );
    if (!r.ok) throw new Error('issue');
    expect(revisionRows(r.project, eqId)[0]!.preparedBy).toBe('Asha Rao (AR) · EPC Ltd');
  });
});

describe('compareRevisions', () => {
  it('compares rev A with a thicker working shell, line by line and per bucket', () => {
    const { doc, eqId } = issued();
    const { doc: next, working } = thicker(doc, eqId, 14);
    const c = compareRevisions(next, working, { snapshotId: SNAP1 }, 'working');
    expect(c).not.toBeNull();
    if (!c) return;
    expect([c.revA, c.workingA, c.revB, c.workingB]).toEqual(['A', false, 'B', true]);
    expect(c.inputs).toEqual(['body']);
    expect(c.diff.counts).toMatchObject({ added: 0, removed: 0, changed: 1 });
    const line = c.diff.lines[0]!;
    expect(line.kind).toBe('changed');
    // Shell, ID basis: m = π·(ID + t)·t·L·ρ.
    //   t = 12: π × 2012 × 12 × 6000 mm³ = π × 0.144864 m³ → × 7850 = π × 1137.1824 = 3572.55 kg
    //   t = 14: π × 2014 × 14 × 6000 mm³ = π × 0.169176 m³ → × 7850 = π × 1328.0316 = 4172.12 kg
    //   Δ = π × (1328.0316 − 1137.1824) = π × 190.8492 = 599.57 kg
    expect(line.deltaKg).toBeCloseTo(599.57, 1);
    // Fabrication modelled delta is the shell delta (nothing else changed).
    expect(c.diff.weights.fabrication.delta.modelled).toBeCloseTo(599.57, 1);
    expect(c.diff.weights.fabrication.a.total).toBe(next.snapshots[0]!.result.weights.fabrication.total);
  });

  it('reports no change between a snapshot and an unchanged working state', () => {
    const { doc, eqId } = issued();
    const { doc: next, working } = thicker(doc, eqId, 12);
    const c = compareRevisions(next, working, { snapshotId: SNAP1 }, 'working')!;
    expect(c.inputs).toEqual([]);
    expect(c.diff.lines).toEqual([]);
    expect(c.diff.weights.fabrication.delta.total).toBe(0);
  });

  it('is null when a side is missing or the working state is not evaluated yet', () => {
    const { doc } = issued();
    expect(compareRevisions(doc, null, { snapshotId: SNAP1 }, 'working')).toBeNull();
    expect(compareRevisions(doc, null, { snapshotId: SNAP2 }, { snapshotId: SNAP1 })).toBeNull();
    expect(compareRevisions(doc, null, { snapshotId: SNAP1 }, { snapshotId: SNAP1 })).not.toBeNull();
  });

  describe('cost delta (ADR-0093)', () => {
    // SYNTHETIC rate card in a made-up currency; the product ships no prices.
    const card = (plate: number) => ({
      currency: 'XC',
      material: [{ familyId: 'cs', form: 'plate' as const, ratePerKg: plate }],
      fabrication: [{ equipmentClass: 'vessel-horizontal', familyId: 'cs', ratePerKg: 4 }],
      extras: [],
    });
    const priced = (plate: number) => {
      const doc = fixtureProject();
      doc.settings.rateCard = card(plate);
      return doc;
    };
    function workingOf(doc: ProjectDoc, eqId: string) {
      const result = evaluateProject(doc, ENV);
      const i = doc.equipment.findIndex((e) => e.id === eqId);
      return { equipment: doc.equipment[i]!, result: result.equipment[i]!.result };
    }

    it('prices the working state with the project card and the snapshot with the card it froze', () => {
      const first = priced(2);
      const eqId = first.equipment[0]!.id;
      const r = issueEquipmentRevision(first, ENV, eqId, form(), META);
      if (!r.ok) throw new Error('issue');
      // Same inputs, plate rate 2 → 3 XC/kg: the snapshot keeps 2, the working state is priced at 3.
      const next = { ...r.project, settings: { ...r.project.settings, rateCard: card(3) } };
      const c = compareRevisions(next, workingOf(next, eqId), { snapshotId: SNAP1 }, 'working')!;
      expect(c.diff.weights.fabrication.delta.total).toBe(0);
      expect(c.cost?.currency).toBe('XC');
      // material = plate kg × rate on the same kg: 3 / 2 = 1.5 × (modelled and allowance alike);
      // fabrication = 4 XC/kg on the same weight: unchanged.
      expect(c.cost!.material.b.modelled).toBeCloseTo(c.cost!.material.a.modelled * 1.5, 9);
      expect(c.cost!.material.delta.modelled).toBeCloseTo(c.cost!.material.a.modelled * 0.5, 9);
      expect(c.cost!.fabrication.delta.total).toBe(0);
      expect(c.costDiagnostics).toEqual([]);
    });

    it('gives no cost delta, with the reason, when one side has no rate card', () => {
      const first = priced(2);
      const eqId = first.equipment[0]!.id;
      const r = issueEquipmentRevision(first, ENV, eqId, form(), META);
      if (!r.ok) throw new Error('issue');
      const next = structuredClone(r.project);
      delete next.settings.rateCard;
      const c = compareRevisions(next, workingOf(next, eqId), { snapshotId: SNAP1 }, 'working')!;
      expect(c.cost).toBeUndefined();
      expect(c.costDiagnostics.map((d) => d.code)).toEqual(['diff.cost-one-side']);
    });

    it('has neither when no side is priced', () => {
      const { doc, eqId } = issued();
      const { doc: next, working } = thicker(doc, eqId, 14);
      const c = compareRevisions(next, working, { snapshotId: SNAP1 }, 'working')!;
      expect(c.cost).toBeUndefined();
      expect(c.costDiagnostics).toEqual([]);
    });
  });

  it('defaults to latest issued → working and round-trips side keys', () => {
    const { doc, eqId } = issued();
    expect(defaultSides(revisionRows(doc, eqId))).toEqual({ a: { snapshotId: SNAP1 }, b: 'working' });
    expect(defaultSides([])).toBeNull();
    expect(sideFromKey(sideKey('working'))).toBe('working');
    expect(sideFromKey(sideKey({ snapshotId: SNAP1 }))).toEqual({ snapshotId: SNAP1 });
  });
});

describe('changedInputs', () => {
  it('lists differing top-level fields, ignoring workingRev, including added and removed ones', () => {
    const a = fixtureProject().equipment[0]!;
    const b: Equipment = { ...a, workingRev: 'Z', qty: 3, notes: 'x' };
    const { service: _drop, ...noService } = b;
    expect(changedInputs(a, b)).toEqual(['qty', 'notes']);
    expect(changedInputs(a, noService as Equipment)).toEqual(['qty', 'notes', 'service']);
  });
});
