// Equipment and project report models, document numbers (docs/KERNEL.md §19.3–19.4, PRD §17, §19).
import { describe, expect, it } from 'vitest';
import {
  buildSnapshot,
  createEvaluationContext,
  documentNumber,
  equipmentDocNumber,
  equipmentReport,
  evaluateEquipment,
  evaluateProject,
  projectReport,
  snapshotContentHash,
  type Equipment,
  type EvaluationEnvironment,
} from '../../src/index';
import { SUBCAT_A, SUBCAT_B, drumBody, equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

describe('documentNumber', () => {
  const f = { proj: 'J1', tag: 'V-101', rev: 'A' };
  it('fills the placeholders', () => {
    expect(documentNumber('{PROJ}-{AREA}-{TAG}-WT-{REV}', { ...f, area: 'U10' })).toBe('J1-U10-V-101-WT-A');
  });
  it('an empty field drops one separator, so no doubled or dangling separators', () => {
    expect(documentNumber('{PROJ}-{AREA}-{TAG}-WT-{REV}', f)).toBe('J1-V-101-WT-A');
    expect(documentNumber('{TAG}/{AREA}', f)).toBe('V-101');
    expect(documentNumber('{AREA}_{TAG}', f)).toBe('V-101');
  });
  it('unknown placeholders stay as typed', () => {
    expect(documentNumber('{PROJ}-{X}', f)).toBe('J1-{X}');
  });
  it('the equipment doc number wins; {PROJ} = job no., else enquiry no., else name', () => {
    const p = { name: 'Plant', docNumberPattern: '{PROJ}-{TAG}-{REV}' };
    expect(
      equipmentDocNumber({ ...p, jobNo: 'J9', enquiryNo: 'E1' }, { tag: 'T', docNumber: 'MINE' }, '0'),
    ).toBe('MINE');
    expect(equipmentDocNumber({ ...p, jobNo: 'J9', enquiryNo: 'E1' }, { tag: 'T' }, '0')).toBe('J9-T-0');
    expect(equipmentDocNumber({ ...p, enquiryNo: 'E1' }, { tag: 'T' }, '0')).toBe('E1-T-0');
    expect(equipmentDocNumber(p, { tag: 'T' }, '0')).toBe('Plant-T-0');
  });
});

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
};
const OPTS = {
  appVersion: '0.1.0',
  generatedAt: '2026-12-01T10:00:00Z',
  preparedBy: { name: 'Test Engineer' },
};

function drum(id: string, patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id,
    tag: 'V-101',
    service: 'Flash drum',
    type: 'vessel-horizontal',
    body: drumBody(),
    attachments: [
      { id: uid(`${id.slice(-2)}f`), loose: { description: 'Instruments', kg: 50, bucket: 'operating' } },
    ],
    ...patch,
  });
}

describe('equipmentReport (working state)', () => {
  const eq = drum(uid('d1'), { unitArea: 'U10' });
  const proj = project([eq], { jobNo: 'J1', docNumberPattern: '{PROJ}-{AREA}-{TAG}-WT-{REV}' });
  const ev = evaluateEquipment(createEvaluationContext(proj, ENV), eq);
  const rep = equipmentReport(proj, { equipment: eq, evaluation: ev }, OPTS);

  it('header: working rev, doc number, generated date, prepared by, sorted dataset versions', () => {
    expect(rep.header).toMatchObject({
      projectName: 'Evaluate fixture',
      jobNo: 'J1',
      tag: 'V-101',
      service: 'Flash drum',
      qty: 1,
      maturity: 'preliminary',
      rev: 'A',
      working: true,
      docNumber: 'J1-U10-V-101-WT-A',
      date: '2026-12-01T10:00:00Z',
      appVersion: '0.1.0',
      preparedBy: { name: 'Test Engineer' },
    });
    const names = rep.header.datasetVersions.map(([n]) => n);
    expect(names).toEqual([...names].sort());
  });

  it('content hash = the hash a snapshot issued from this state would carry', () => {
    const snap = buildSnapshot(eq, ev, {
      id: uid('5a'),
      issuedAt: '2026-12-01T10:00:00Z',
      preparedBy: { name: 'Test Engineer' },
      appVersion: '0.1.0',
    });
    expect(snap.ok).toBe(true);
    if (!snap.ok) return;
    expect(rep.header.contentHash).toBe(snap.snapshot.contentHash);
    expect(rep.header.contentHash).toMatch(/^sha256-[0-9a-f]{64}$/);
  });

  it('weights, sections and diagnostics are the evaluation’s; the loose item is its own section', () => {
    expect(rep.weights).toEqual(ev.result.weights);
    expect(rep.sections.map((s) => s.id)).toEqual(['pressure', 'loose', 'liquids']);
    // Σ section finished = Σ line finished
    const sum = rep.sections.reduce((s, x) => s + x.finishedKg, 0);
    const lines = ev.result.lines.reduce((s, l) => s + l.finishedKg, 0);
    expect(Math.abs(sum - lines)).toBeLessThan(1e-9 * lines);
    expect(rep.diagnostics).toEqual(ev.result.diagnostics);
    // A vessel has no bundle (exchangers only, KERNEL §6.6).
    expect(rep.bundle).toBeUndefined();
  });

  it('liquids list the test water lines with their volume', () => {
    // 2000 ID × 6000 shell, no heads: V = π/4 × 2² × 6 = 18.85 m³; × 1000 kg/m³ = 18,850 kg (shop and site)
    expect(rep.liquids.length).toBeGreaterThan(0);
    for (const l of rep.liquids) {
      expect(l.category).toBe('test-water');
      expect(l.volumeM3).toBeCloseTo((Math.PI / 4) * 4 * 6, 6);
      expect(l.kg).toBeCloseTo((Math.PI / 4) * 4 * 6 * 1000, 3);
    }
  });

  it('MTO holds the shell plate only (the loose item has no material)', () => {
    // shell line on the plate form-default; loose 50 kg is unassigned
    expect(rep.mto.byFamily.map((r) => r.form)).toEqual(['plate']);
    expect(rep.mto.byFamily[0]!.finishedKg).toBeCloseTo(ev.result.lines[0]!.finishedKg, 9);
    expect(rep.mto.bySpec[0]!.thicknessMm).toBe(12);
    expect(rep.mto.unassignedKg).toBe(50);
  });

  it('appendix: rule matrix in force has every row; allowance per category present', () => {
    expect(rep.appendix.ruleMatrix).toHaveLength(19);
    expect(rep.appendix.allowance.map((a) => a.category)).toEqual(['pressure', 'loose', 'test-water']);
  });

  it('an equipment rule-matrix override shows in force', () => {
    const over = {
      ...eq,
      settingsOverride: {
        ruleMatrix: {
          loose: { fabrication: true, empty: true, operating: true, shopHydro: false, siteHydro: false },
        },
      },
    };
    const r2 = equipmentReport(
      proj,
      { equipment: over, evaluation: evaluateEquipment(createEvaluationContext(proj, ENV), over) },
      OPTS,
    );
    expect(r2.appendix.ruleMatrix.find((r) => r.row === 'loose')!.buckets.fabrication).toBe(true);
    expect(rep.appendix.ruleMatrix.find((r) => r.row === 'loose')!.buckets.fabrication).toBe(false);
  });

  it('is deterministic', () => {
    expect(equipmentReport(proj, { equipment: eq, evaluation: ev }, OPTS)).toEqual(rep);
  });
});

describe('equipmentReport (issued snapshot)', () => {
  it('prints the snapshot rev, issue date, prepared-by, versions and recorded hash', () => {
    const eq = drum(uid('d2'));
    const proj = project([eq], { jobNo: 'J1' });
    const ev = evaluateEquipment(createEvaluationContext(proj, ENV), eq);
    const snap = buildSnapshot(eq, ev, {
      id: uid('5b'),
      rev: '0',
      issuedAt: '2026-11-30T08:00:00Z',
      preparedBy: { name: 'Issuer' },
      appVersion: '0.0.9',
    });
    if (!snap.ok) throw new Error('snapshot');
    const rep = equipmentReport(proj, { snapshot: snap.snapshot }, OPTS);
    expect(rep.header).toMatchObject({
      rev: '0',
      working: false,
      date: '2026-11-30T08:00:00Z',
      preparedBy: { name: 'Issuer' },
      docNumber: 'J1-V-101-WT-0',
      contentHash: snap.snapshot.contentHash,
    });
    expect(rep.header.contentHash).toBe(snapshotContentHash(snap.snapshot));
  });
});

describe('projectReport', () => {
  const a = drum(uid('d3'), { qty: 2 });
  const b = drum(uid('d4'), {
    tag: 'V-102',
    maturity: 'detailed',
    subCategoryId: SUBCAT_B,
    service: undefined,
  });
  const proj = project([a, b], { client: 'ACME' });
  const res = evaluateProject(proj, ENV);
  const rep = projectReport(proj, res, OPTS);

  it('one row per equipment with weights per unit and × qty', () => {
    expect(rep.equipment.map((r) => [r.tag, r.qty, r.subCategoryName, r.rev])).toEqual([
      ['V-101', 2, 'Drums', 'A'],
      ['V-102', 1, 'Packages', 'A'],
    ]);
    const unit = rep.equipment[0]!.weights.fabrication.total;
    expect(rep.equipment[0]!.totals.fabrication.total).toBeCloseTo(2 * unit, 9);
    expect(rep.header.client).toBe('ACME');
  });

  it('totals, sub-categories and soft items come from the ProjectResult, with names', () => {
    expect(rep.totals).toEqual(res.totals);
    expect(rep.subCategories.map((s) => [s.subCategoryId, s.name])).toEqual([
      [SUBCAT_A, 'Drums'],
      [SUBCAT_B, 'Packages'],
    ]);
    // only V-101 (preliminary) is soft
    expect(rep.softItems.map((s) => [s.tag, s.service])).toEqual([['V-101', 'Flash drum']]);
  });

  it('project MTO = Σ equipment MTO × qty: shell plate of 2 + 1 drums', () => {
    const shellKg = res.equipment[0]!.result.lines[0]!.finishedKg;
    // identical shells: (2 + 1) × shell; loose: (2 + 1) × 50 = 150
    expect(rep.mto.byFamily[0]!.finishedKg).toBeCloseTo(3 * shellKg, 6);
    expect(rep.mto.unassignedKg).toBe(150);
  });
});
