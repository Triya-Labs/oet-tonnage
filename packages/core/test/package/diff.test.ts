// Diff (docs/KERNEL.md §18.5, PRD §18 "Diff view"): per-bucket deltas and per-line changes between two results of
// the same equipment, two snapshots, and two project evaluations. Expected values are derived by hand below.
import { describe, expect, it } from 'vitest';
import {
  createEvaluationContext,
  diffCosts,
  diffEquipmentResults,
  diffPackages,
  diffProjectResults,
  diffProjects,
  diffSnapshots,
  evaluateProject,
  exportPackage,
  issueRevision,
  landPackage,
  readPackage,
  snapshotCost,
  type CostDelta,
  type EquipmentResult,
  type EvaluatedLine,
  type ExportPackageOptions,
  type Part,
  type ProjectDoc,
  type RateCard,
  type TonnagePackage,
  type WeightTriple,
} from '../../src/index';
import {
  ATT2,
  E1,
  E2,
  PROFILE,
  RECIPIENT_ENV,
  SENDER_ENV,
  SUP1,
  e1,
  e2,
  senderProject,
  uid,
} from '../fixtures/package';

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

// ---------------------------------------------------------------------------------------------------------------
// Cost deltas and package / project compare (M7 item 10, ADR-0093). The rate card is a SYNTHETIC TEST INPUT in a
// made-up currency "XC": the product ships no prices.
//
// Sender fixture, per unit (evaluated under SENDER_ENV, maturity preliminary → allowance 0.10 on every line):
//   E1 (type custom, qty 1): support = library plate 78.5 kg (cs plate); attachment = spool, pipe 6|40 with the
//      pack + library overrides: OD 110 × wall 5 → π/4 (110² − 100²) × 1000 mm³ × 7850 kg/m³ = 4.12125π kg (cs pipe).
//      Both lines are in the fabrication bucket.
//   E2 (type custom, qty 2): one loose 100 kg (operating only, no material).
// Card XC: cs plate 2 XC/kg, cs pipe 3 XC/kg; fabrication custom × cs 4 XC/kg; NDT lump 100 per equipment;
//   project: transport lump 500, overhead 10 %.
// E1 per unit:
//   material  plate 78.5 × 2 = 157 (allowance 15.7); pipe 4.12125π × 3 = 12.36375π (allowance 1.236375π)
//   fabrication (78.5 + 4.12125π) × 4 = 314 + 16.485π (allowance 31.4 + 1.6485π)
//   extras    NDT 100 (allowance 0)
//   total     571 + 28.84875π, allowance 47.1 + 2.884875π
// E2 per unit: nothing priced but the NDT lump: total 100, allowance 0.
const PI = Math.PI;
const XC: RateCard = {
  currency: 'XC',
  material: [
    { familyId: 'cs', form: 'plate', ratePerKg: 2 },
    { familyId: 'cs', form: 'pipe', ratePerKg: 3 },
  ],
  fabrication: [{ equipmentClass: 'custom', familyId: 'cs', ratePerKg: 4 }],
  extras: [
    { id: uid('c01'), label: 'NDT', kind: 'lump', value: 100, scope: 'equipment' },
    { id: uid('c02'), label: 'Transport', kind: 'lump', value: 500, scope: 'project' },
    { id: uid('c03'), label: 'Overhead', kind: 'percent', value: 0.1, scope: 'project' },
  ],
};

function pricedProject(card: RateCard = XC): ProjectDoc {
  const p = senderProject();
  p.settings.rateCard = structuredClone(card);
  return p;
}

function unpricedProject(): ProjectDoc {
  const p = senderProject();
  delete p.settings.rateCard;
  return p;
}

function expectDelta(d: CostDelta, a: [number, number], b: [number, number]): void {
  expect(d.a.modelled).toBeCloseTo(a[0], 9);
  expect(d.a.allowance).toBeCloseTo(a[1], 9);
  expect(d.a.total).toBeCloseTo(a[0] + a[1], 9);
  expect(d.b.modelled).toBeCloseTo(b[0], 9);
  expect(d.b.allowance).toBeCloseTo(b[1], 9);
  expect(d.b.total).toBeCloseTo(b[0] + b[1], 9);
  expect(d.delta.modelled).toBeCloseTo(b[0] - a[0], 9);
  expect(d.delta.allowance).toBeCloseTo(b[1] - a[1], 9);
  expect(d.delta.total).toBeCloseTo(b[0] + b[1] - a[0] - a[1], 9);
}

function issueE1(p: ProjectDoc, id: string, rev: string) {
  const r = issueRevision(createEvaluationContext(p, SENDER_ENV), E1, {
    id,
    issuedAt: '2026-12-02T09:30:00Z',
    preparedBy: PROFILE,
    appVersion: '0.1.0',
    rev,
  });
  if (!r.ok) throw new Error('issue');
  return r.snapshot;
}

/** E1 with the library plate support at qty 2: 157 kg of cs plate. */
const e1TwoPlates = () =>
  e1({ supports: [{ id: SUP1, part: { partId: 'lib-plate', partVersion: '1.0.0', qty: 2 } }] });

describe('snapshotCost', () => {
  it('prices a snapshot with its own resolved rate card and scrap %', () => {
    const c = snapshotCost(issueE1(pricedProject(), uid('5101'), 'A'))!;
    expect(c.currency).toBe('XC');
    expect(c.material.cost.modelled).toBeCloseTo(157 + 12.36375 * PI, 9);
    expect(c.fabrication.cost.modelled).toBeCloseTo(314 + 16.485 * PI, 9);
    expect(c.total.modelled).toBeCloseTo(571 + 28.84875 * PI, 9);
    expect(c.total.allowance).toBeCloseTo(47.1 + 2.884875 * PI, 9);
  });

  it('uses the equipment scrap override: plate scrap 0.1 adds 78.5 × 0.1 × 2 = 15.7 XC of material', () => {
    const p = pricedProject();
    const scrapPct = { ...p.settings.scrapPct, plate: 0.1 };
    p.equipment[0] = e1({ settingsOverride: { scrapPct } });
    const c = snapshotCost(issueE1(p, uid('5102'), 'A'))!;
    // plate 78.5 × 1.1 × 2 = 172.7; pipe scrap stays 0 → 12.36375π
    expect(c.material.cost.modelled).toBeCloseTo(172.7 + 12.36375 * PI, 9);
  });

  it('is undefined for a snapshot without a rate card (strip cost)', () => {
    expect(snapshotCost(issueE1(unpricedProject(), uid('5103'), 'A'))).toBeUndefined();
  });
});

describe('diffSnapshots cost delta', () => {
  it('gives per-block cost deltas when both snapshots carry a card', () => {
    // rev B: support plate qty 2 → +78.5 kg cs plate.
    //   material  +78.5 × 2 = +157, allowance +15.7
    //   fabrication +78.5 × 4 = +314, allowance +31.4
    //   extras unchanged (NDT 100)
    //   total     +471, allowance +47.1, total +518.1
    const p = pricedProject();
    const revA = issueE1(p, uid('5201'), 'A');
    p.equipment[0] = e1TwoPlates();
    const revB = issueE1(p, uid('5202'), 'B');
    const d = diffSnapshots(revA, revB);
    expect(d.diagnostics).toEqual([]);
    const c = d.cost!;
    expect(c.currency).toBe('XC');
    const matA = 157 + 12.36375 * PI;
    const fabA = 314 + 16.485 * PI;
    expectDelta(c.material, [matA, 15.7 + 1.236375 * PI], [matA + 157, 31.4 + 1.236375 * PI]);
    expectDelta(c.fabrication, [fabA, 31.4 + 1.6485 * PI], [fabA + 314, 62.8 + 1.6485 * PI]);
    expectDelta(c.extras, [100, 0], [100, 0]);
    expect(c.total.delta.modelled).toBeCloseTo(471, 9);
    expect(c.total.delta.allowance).toBeCloseTo(47.1, 9);
    expect(c.total.delta.total).toBeCloseTo(518.1, 9);
    // the weight side of the same diff: fabrication +78.5 kg
    expect(d.weights.fabrication.delta.modelled).toBeCloseTo(78.5, 9);
  });

  it('shows a re-price alone: same inputs and weights, cs plate 2 → 2.5 XC/kg = +78.5 × 0.5 = +39.25 XC', () => {
    const revA = issueE1(pricedProject(), uid('5301'), 'A');
    const dear = structuredClone(XC);
    dear.material[0]!.ratePerKg = 2.5;
    const revB = issueE1(pricedProject(dear), uid('5302'), 'B');
    const d = diffSnapshots(revA, revB);
    expect(d.sameInputs).toBe(true);
    expect(d.lines).toEqual([]);
    expect(d.cost!.material.delta.modelled).toBeCloseTo(39.25, 9);
    // allowance 0.1 × 39.25 = 3.925
    expect(d.cost!.material.delta.allowance).toBeCloseTo(3.925, 9);
    expect(d.cost!.fabrication.delta).toEqual({ modelled: 0, allowance: 0, total: 0 });
    expect(d.cost!.total.delta.modelled).toBeCloseTo(39.25, 9);
  });

  it('has no cost delta when only one side carries a card (info)', () => {
    const d = diffSnapshots(
      issueE1(unpricedProject(), uid('5401'), 'A'),
      issueE1(pricedProject(), uid('5402'), 'B'),
    );
    expect(d.cost).toBeUndefined();
    expect(d.diagnostics.map((x) => [x.severity, x.code])).toEqual([['info', 'diff.cost-one-side']]);
  });

  it('has no cost delta and no diagnostic when neither side carries a card', () => {
    const d = diffSnapshots(
      issueE1(unpricedProject(), uid('5501'), 'A'),
      issueE1(unpricedProject(), uid('5502'), 'B'),
    );
    expect(d.cost).toBeUndefined();
    expect(d.diagnostics).toEqual([]);
  });

  it('refuses a cost delta across currencies (warning)', () => {
    const d = diffSnapshots(
      issueE1(pricedProject(), uid('5601'), 'A'),
      issueE1(pricedProject({ ...XC, currency: 'YC' }), uid('5602'), 'B'),
    );
    expect(d.cost).toBeUndefined();
    expect(d.diagnostics.map((x) => [x.severity, x.code])).toEqual([
      ['warning', 'diff.cost-currency-mismatch'],
    ]);
  });
});

describe('diffCosts', () => {
  it('scales each side by its quantity', () => {
    // E2 per unit: NDT 100. a qty 2 → 200, b qty 3 → 300: Δ +100 on extras and total.
    const p = pricedProject();
    const r = evaluateProject(p, SENDER_ENV);
    const c = snapshotCost(issueE1(p, uid('5701'), 'A'))!;
    const { cost, diagnostics } = diffCosts(c, c, { qtyA: 2, qtyB: 3 });
    expect(diagnostics).toEqual([]);
    expectDelta(
      cost!.total,
      [2 * (571 + 28.84875 * PI), 2 * (47.1 + 2.884875 * PI)],
      [3 * (571 + 28.84875 * PI), 3 * (47.1 + 2.884875 * PI)],
    );
    expect(r.equipment).toHaveLength(2);
  });
});

describe('diffProjectResults cost delta', () => {
  it('prices each project with its own card, equipment by id × qty, then project extras', () => {
    // Same scenario as above: a = E1 + E2 (qty 2); b = E2 (qty 3) + E3 (copy of E2, qty 1).
    // a: E1 571 + 28.84875π (allowance 47.1 + 2.884875π); E2 100 × 2 = 200.
    //    equipment total 771 + 28.84875π; allowance 47.1 + 2.884875π
    //    transport 500; overhead 10 % of (1271 + 28.84875π) → total 1.1 × (1271 + 28.84875π) = 1398.1 + 31.733625π
    //    allowance 1.1 × (47.1 + 2.884875π) = 51.81 + 3.1733625π
    // b: E2 100 × 3 = 300; E3 100 × 1 = 100 → equipment 400; total 1.1 × (400 + 500) = 990; allowance 0.
    const pa = pricedProject();
    const pb = pricedProject();
    const E3 = uid('e3');
    pb.equipment = [
      { ...pb.equipment[1]!, qty: 3 },
      { ...e2(), id: E3, tag: 'P-202', qty: 1 },
    ];
    const d = diffProjectResults(
      { project: pa, result: evaluateProject(pa, SENDER_ENV) },
      { project: pb, result: evaluateProject(pb, SENDER_ENV) },
    );
    expect(d.diagnostics).toEqual([]);
    const c = d.cost!;
    expect(c.currency).toBe('XC');
    expectDelta(c.equipmentTotal, [771 + 28.84875 * PI, 47.1 + 2.884875 * PI], [400, 0]);
    // project extras: a = 500 + 0.1 × (1271 + 28.84875π) = 627.1 + 2.884875π (allowance 4.71 + 0.2884875π);
    //                 b = 500 + 0.1 × 900 = 590
    expectDelta(c.extras, [627.1 + 2.884875 * PI, 4.71 + 0.2884875 * PI], [590, 0]);
    expectDelta(c.total, [1398.1 + 31.733625 * PI, 51.81 + 3.1733625 * PI], [990, 0]);
    const byId = new Map(d.equipment.map((e) => [e.equipmentId, e.cost!]));
    expectDelta(byId.get(E2)!.total, [200, 0], [300, 0]);
    expectDelta(byId.get(E2)!.extras, [200, 0], [300, 0]);
    expectDelta(byId.get(E3)!.total, [0, 0], [100, 0]);
    expectDelta(byId.get(E1)!.total, [571 + 28.84875 * PI, 47.1 + 2.884875 * PI], [0, 0]);
    expectDelta(byId.get(E1)!.material, [157 + 12.36375 * PI, 15.7 + 1.236375 * PI], [0, 0]);
  });

  it('a rate change alone leaves the equipment status unchanged but shows the cost delta', () => {
    // b: fabrication custom × cs 4 → 5 XC/kg: E1 +1 × (78.5 + 4.12125π) = +78.5 + 4.12125π;
    // project total × 1.1 (overhead on it) = +86.35 + 4.533375π.
    const pa = pricedProject();
    const card = structuredClone(XC);
    card.fabrication[0]!.ratePerKg = 5;
    const pb = pricedProject(card);
    const d = diffProjectResults(
      { project: pa, result: evaluateProject(pa, SENDER_ENV) },
      { project: pb, result: evaluateProject(pb, SENDER_ENV) },
    );
    expect(d.equipment.map((e) => e.status)).toEqual(['unchanged', 'unchanged']);
    expect(d.equipment[0]!.cost!.fabrication.delta.modelled).toBeCloseTo(78.5 + 4.12125 * PI, 9);
    expect(d.equipment[1]!.cost!.total.delta).toEqual({ modelled: 0, allowance: 0, total: 0 });
    expect(d.cost!.total.delta.modelled).toBeCloseTo(86.35 + 4.533375 * PI, 9);
  });

  it('has no cost when a project has no card', () => {
    const pa = pricedProject();
    const pb = unpricedProject();
    const d = diffProjectResults(
      { project: pa, result: evaluateProject(pa, SENDER_ENV) },
      { project: pb, result: evaluateProject(pb, SENDER_ENV) },
    );
    expect(d.cost).toBeUndefined();
    expect(d.equipment.every((e) => e.cost === undefined)).toBe(true);
    expect(d.diagnostics.map((x) => x.code)).toEqual(['diff.cost-one-side']);
  });
});

describe('diffProjects', () => {
  it('evaluates both projects and diffs them', () => {
    // b: E1 support qty 2 → E1 fabrication +78.5 kg (allowance +7.85); E2 unchanged.
    const pa = pricedProject();
    const pb = pricedProject();
    pb.equipment[0] = e1TwoPlates();
    const c = diffProjects({ project: pa, env: SENDER_ENV }, { project: pb, env: SENDER_ENV });
    expect(c.a.result.equipment).toHaveLength(2);
    expect(c.diff.equipment.map((e) => [e.equipmentId, e.status])).toEqual([
      [E1, 'changed'],
      [E2, 'unchanged'],
    ]);
    expect(c.diff.totals.fabrication.delta.modelled).toBeCloseTo(78.5, 9);
    expect(c.diff.totals.fabrication.delta.allowance).toBeCloseTo(7.85, 9);
    // cost: material +157, fabrication +314 → equipment +471; project total × 1.1 = +518.1
    expect(c.diff.cost!.total.delta.modelled).toBeCloseTo(518.1, 9);
  });
});

describe('diffPackages (PRD §18 scenario)', () => {
  const OPTS: ExportPackageOptions = {
    kind: 'project',
    exportedAt: '2026-12-02T09:00:00Z',
    appVersion: '0.1.0',
    sender: PROFILE,
  };
  function pack(p: ProjectDoc, env: typeof SENDER_ENV, opts: Partial<ExportPackageOptions>): TonnagePackage {
    const w = exportPackage(p, env, { ...OPTS, ...opts });
    if (!w.ok) throw new Error(JSON.stringify(w.diagnostics));
    const r = readPackage(w.bytes);
    if (!r.ok) throw new Error(r.error.message);
    return r.package;
  }
  /** Vendor internals: one project-scoped part, a fixed 2300 kg, category welded-internal (every bucket). */
  const INTERNALS: Part = {
    id: 'vendor-internals',
    name: 'Vendor internals',
    version: '1.0.0',
    scope: 'project',
    inputs: [],
    primitives: [{ id: 'm', kind: 'fixed', params: { kg: 2300 }, qty: 1 }],
    category: 'welded-internal',
    tags: [],
  };
  const ATT9 = uid('a09');

  // EPC: project package of E1 + E2, exported without rates (PRD §18).
  const epc = pack(pricedProject(), SENDER_ENV, { stripCost: true });
  // Vendor (RECIPIENT_ENV: no user library, no packs installed): lands the EPC package, adds 2.3 t of internals to
  // E1 and returns an equipment package of E1 with their own rate card.
  const landed = landPackage(epc);
  const vendor = landed.project;
  vendor.scoped.parts.push(INTERNALS);
  vendor.settings.rateCard = structuredClone(XC);
  vendor.equipment[0]!.attachments.push({
    id: ATT9,
    part: { partId: 'vendor-internals', partVersion: '1.0.0', qty: 1 },
  });
  const returned = pack(
    vendor,
    { ...RECIPIENT_ENV, packs: landed.packs },
    { kind: 'equipment', equipmentIds: [E1], exportedAt: '2026-12-03T09:00:00Z' },
  );

  it('shows the vendor’s +2.3 t on the equipment the returned package carries', () => {
    // E1 fabrication modelled: a 78.5 + 4.12125π, b + 2300 → Δ +2300 kg; allowance 0.10 × 2300 = +230 kg.
    // E2 is only in the EPC project package; the returned package is an equipment package, so E2 is out of scope
    // and the totals cover E1 alone: Δ fabrication total +2530 kg.
    const c = diffPackages(epc, returned, { env: RECIPIENT_ENV });
    expect(c.a.kind).toBe('project');
    expect(c.b.kind).toBe('equipment');
    expect(c.scope).toEqual({ equipmentIds: [E1], outOfScope: [E2] });
    expect(c.diff.equipment.map((e) => [e.equipmentId, e.status])).toEqual([[E1, 'changed']]);
    const e1d = c.diff.equipment[0]!;
    expect(e1d.diff!.lines.map((l) => [l.kind, l.lineId, l.deltaKg])).toEqual([
      ['added', `${ATT9}:part`, 2300],
    ]);
    expect(c.diff.totals.fabrication.a.modelled).toBeCloseTo(78.5 + 4.12125 * PI, 9);
    expect(c.diff.totals.fabrication.delta.modelled).toBeCloseTo(2300, 9);
    expect(c.diff.totals.fabrication.delta.allowance).toBeCloseTo(230, 9);
    expect(c.diff.totals.fabrication.delta.total).toBeCloseTo(2530, 9);
    // the EPC package was stripped of cost: no cost delta, one info diagnostic
    expect(c.diff.cost).toBeUndefined();
    expect(c.diff.diagnostics.map((x) => x.code)).toEqual(['diff.cost-one-side']);
    // both sides evaluate cleanly from the packages alone (the sender's pack and library travel with them)
    expect(c.a.result.equipment[0]!.result.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
    expect(c.b.result.equipment[0]!.result.weights.fabrication!.modelled).toBeCloseTo(
      2378.5 + 4.12125 * PI,
      9,
    );
  });

  it('compares every equipment with scope "all": E2 then shows as removed', () => {
    const c = diffPackages(epc, returned, { env: RECIPIENT_ENV, scope: 'all' });
    expect(c.scope).toEqual({ equipmentIds: [E1, E2], outOfScope: [] });
    expect(c.diff.equipment.map((e) => [e.equipmentId, e.status])).toEqual([
      [E1, 'changed'],
      [E2, 'removed'],
    ]);
  });

  it('prices both sides when both packages carry a card', () => {
    // EPC with the XC card. Vendor E1 adds 2300 kg of welded internals with no material: no material cost; the
    // fabrication line has no material so the main family stays cs (largest materialed mass) and the whole
    // fabrication weight is priced at 4 XC/kg: +2300 × 4 = +9200 (allowance +920).
    // Project scope: E1 alone on both sides (equipment package), so project total = 1.1 × (E1 + 500):
    // Δ = 1.1 × 9200 = +10 120 (allowance 1.1 × 920 = 1012).
    const epcPriced = pack(pricedProject(), SENDER_ENV, {});
    const c = diffPackages(epcPriced, returned, { env: RECIPIENT_ENV });
    expect(c.diff.diagnostics).toEqual([]);
    expect(c.diff.equipment[0]!.cost!.material.delta.modelled).toBeCloseTo(0, 9);
    expect(c.diff.equipment[0]!.cost!.fabrication.delta.modelled).toBeCloseTo(9200, 9);
    expect(c.diff.equipment[0]!.cost!.fabrication.delta.allowance).toBeCloseTo(920, 9);
    expect(c.diff.cost!.total.delta.modelled).toBeCloseTo(10120, 9);
    expect(c.diff.cost!.total.delta.allowance).toBeCloseTo(1012, 9);
    // a side: E1 571 + 28.84875π, + transport 500, × 1.1
    expect(c.diff.cost!.total.a.modelled).toBeCloseTo(1.1 * (1071 + 28.84875 * PI), 9);
  });

  it('reports the landing diagnostics of each side', () => {
    const c = diffPackages(epc, returned, { env: RECIPIENT_ENV, datasetVersions: { 'pipe.b36': '9.9.9' } });
    expect(c.a.diagnostics.map((x) => x.code)).toContain('package.dataset-version');
  });
});
