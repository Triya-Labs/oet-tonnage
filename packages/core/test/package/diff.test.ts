// Diff (docs/KERNEL.md §18.5, PRD §18 "Diff view"): per-bucket deltas and per-line changes between two results of
// the same equipment, two snapshots, and two project evaluations. Expected values are derived by hand below.
import { describe, expect, it } from 'vitest';
import {
  createEvaluationContext,
  diffEquipmentResults,
  diffProjectResults,
  diffSnapshots,
  evaluateProject,
  issueRevision,
  type EquipmentResult,
  type EvaluatedLine,
  type ProjectDoc,
  type WeightTriple,
} from '../../src/index';
import { ATT2, E1, E2, PROFILE, SENDER_ENV, e2, senderProject, uid } from '../fixtures/package';

const ALL = { fabrication: true, empty: true, operating: true, shopHydro: true, siteHydro: true };

function line(id: string, finishedKg: number, patch: Partial<EvaluatedLine> = {}): EvaluatedLine {
  return {
    id,
    source: 'attachments',
    sourceId: id,
    label: id,
    category: 'loose',
    primitives: [{ id: `${id}:m`, kind: 'fixed', params: { kg: finishedKg }, qty: 1 }],
    flags: {},
    finishedKg,
    basis: `fixed ${finishedKg} kg`,
    provenance: [],
    buckets: ALL,
    allowancePct: 0.1,
    ...patch,
  };
}

/** Weights of `lines` with every line in every bucket: modelled Σ, allowance 0.1 × Σ. */
function result(lines: EvaluatedLine[]): EquipmentResult {
  const m = lines.reduce((s, l) => s + l.finishedKg, 0);
  const t: WeightTriple = { modelled: m, allowance: 0.1 * m, total: 1.1 * m };
  return {
    equipmentId: E1,
    lines,
    weights: { fabrication: t, empty: t, operating: t, shopHydro: t, siteHydro: t },
    diagnostics: [],
  };
}

describe('diffEquipmentResults', () => {
  // a: shell 1000, nozzle 200, ladder 50              → Σ 1250 kg
  // b: shell 1100 (t changed), nozzle 200, davit 30     → Σ 1330 kg
  // Δ modelled = 1330 − 1250 = +80 kg; Δ allowance = 0.1 × 80 = +8 kg; Δ total = +88 kg.
  // Lines: shell changed +100, davit added +30, ladder removed −50, nozzle unchanged. Σ line Δ = +80 ✓.
  const a = result([line('shell', 1000), line('nozzle', 200), line('ladder', 50)]);
  const b = result([line('shell', 1100), line('nozzle', 200), line('davit', 30)]);
  const d = diffEquipmentResults(a, b);

  it('gives per-bucket modelled, allowance and total deltas', () => {
    for (const k of ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro'] as const) {
      expect(d.weights[k].a.modelled).toBe(1250);
      expect(d.weights[k].b.modelled).toBe(1330);
      expect(d.weights[k].delta.modelled).toBe(80);
      expect(d.weights[k].delta.allowance).toBeCloseTo(8, 9);
      expect(d.weights[k].delta.total).toBeCloseTo(88, 9);
    }
  });

  it('lists changed and added lines in b order, then removed lines; unchanged lines are only counted', () => {
    expect(d.lines.map((c) => [c.kind, c.lineId, c.deltaKg])).toEqual([
      ['changed', 'shell', 100],
      ['added', 'davit', 30],
      ['removed', 'ladder', -50],
    ]);
    expect(d.counts).toEqual({ added: 1, removed: 1, changed: 1, unchanged: 1 });
    expect(d.lines.reduce((s, c) => s + c.deltaKg, 0)).toBe(80);
  });

  it('names the fields that changed', () => {
    const shell = d.lines[0]!;
    expect(shell.kind === 'changed' && shell.fields).toEqual(['finishedKg', 'basis', 'primitives']);
    const relabelled = diffEquipmentResults(
      a,
      result([line('shell', 1000, { label: 'Shell course 1', allowancePct: 0.04 })]),
    );
    const c = relabelled.lines.find((x) => x.lineId === 'shell')!;
    expect(c.kind === 'changed' && c.fields).toEqual(['label', 'allowancePct']);
    expect(c.deltaKg).toBe(0);
  });

  it('is empty for identical results', () => {
    const same = diffEquipmentResults(a, structuredClone(a));
    expect(same.lines).toEqual([]);
    expect(same.counts).toEqual({ added: 0, removed: 0, changed: 0, unchanged: 3 });
    expect(same.weights.fabrication.delta).toEqual({ modelled: 0, allowance: 0, total: 0 });
  });
});

describe('diffSnapshots', () => {
  it('compares EPC rev A with the vendor’s rev B of the same equipment', () => {
    const issue = (p: ProjectDoc, id: string, rev: string) => {
      const r = issueRevision(createEvaluationContext(p, SENDER_ENV), E2, {
        id,
        issuedAt: '2026-12-02T09:30:00Z',
        preparedBy: PROFILE,
        appVersion: '0.1.0',
        rev,
      });
      if (!r.ok) throw new Error('issue');
      return r.snapshot;
    };
    const p = senderProject();
    const revA = issue(p, uid('5001'), 'A');
    // Vendor: ladder 100 → 130 kg, adds a 20 kg platform; loose items are operating-only, allowance 0.10.
    // Operating modelled 100 → 150 (+50); allowance 10 → 15 (+5); total 110 → 165 (+55). Fabrication unchanged at 0.
    p.equipment[1] = e2({
      attachments: [
        { id: ATT2, loose: { description: 'Ladder', kg: 130, bucket: 'operating' } },
        { id: uid('a03'), loose: { description: 'Platform', kg: 20, bucket: 'operating' } },
      ],
    });
    const revB = issue(p, uid('5002'), 'B');
    const d = diffSnapshots(revA, revB);
    expect(d).toMatchObject({ revA: 'A', revB: 'B', sameEquipment: true, sameInputs: false });
    expect(d.weights.operating.delta.modelled).toBeCloseTo(50, 9);
    expect(d.weights.operating.delta.allowance).toBeCloseTo(5, 9);
    expect(d.weights.operating.delta.total).toBeCloseTo(55, 9);
    expect(d.weights.fabrication.delta).toEqual({ modelled: 0, allowance: 0, total: 0 });
    expect(d.lines.map((c) => [c.kind, c.lineId, c.deltaKg])).toEqual([
      ['changed', `${ATT2}:loose`, 30],
      ['added', `${uid('a03')}:loose`, 20],
    ]);
  });
});

describe('diffProjectResults', () => {
  it('compares equipment by id with weights × qty', () => {
    // a: E1 and E2 (qty 2). b: E2 at qty 3, E1 removed, E3 added (copy of E2 with qty 1).
    // E2 operating modelled per unit 100 kg: a 2 × 100 = 200, b 3 × 100 = 300 → Δ +100 (changed by qty alone).
    // E1 removed: fabrication modelled 78.5 + 4.12125π per unit × qty 1. E3 added: operating 100 × 1.
    // Totals operating modelled: a = (78.5 + 4.12125π) + 200; b = 300 + 100 = 400.
    const pa = senderProject();
    const pb = senderProject();
    const E3 = uid('e3');
    pb.equipment = [
      { ...pb.equipment[1]!, qty: 3 },
      { ...e2(), id: E3, tag: 'P-202', qty: 1 },
    ];
    const ra = evaluateProject(pa, SENDER_ENV);
    const rb = evaluateProject(pb, SENDER_ENV);
    const d = diffProjectResults({ project: pa, result: ra }, { project: pb, result: rb });
    expect(d.equipment.map((e) => [e.equipmentId, e.status, e.qtyA, e.qtyB])).toEqual([
      [E2, 'changed', 2, 3],
      [E3, 'added', undefined, 1],
      [E1, 'removed', 1, undefined],
    ]);
    const e2d = d.equipment[0]!;
    expect(e2d.weights.operating.a.modelled).toBe(200);
    expect(e2d.weights.operating.b.modelled).toBe(300);
    expect(e2d.weights.operating.delta.modelled).toBe(100);
    expect(e2d.diff!.lines).toEqual([]);
    expect(d.equipment[1]!.weights.operating.delta.modelled).toBe(100);
    expect(d.equipment[2]!.weights.fabrication.delta.modelled).toBeCloseTo(-(78.5 + 4.12125 * Math.PI), 9);
    expect(d.totals.operating.a.modelled).toBeCloseTo(78.5 + 4.12125 * Math.PI + 200, 9);
    expect(d.totals.operating.b.modelled).toBeCloseTo(400, 9);
  });

  it('marks unchanged equipment', () => {
    const p = senderProject();
    const r = evaluateProject(p, SENDER_ENV);
    const d = diffProjectResults(
      { project: p, result: r },
      { project: p, result: evaluateProject(p, SENDER_ENV) },
    );
    expect(d.equipment.map((e) => e.status)).toEqual(['unchanged', 'unchanged']);
  });
});
