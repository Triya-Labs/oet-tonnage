// Cost pages of the reports (PRD §16, §19, ADR-0092): present only with a rate card and not stripped, laid out from
// the kernel's cost, marked estimate. Synthetic card in a made-up currency; the amounts are worked by hand below.
import {
  equipmentCost,
  evaluateProject,
  projectCost,
  readZip,
  type ProjectDoc,
  type RateCard,
} from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { issueEquipmentRevision } from '../revisions/revisions';
import { ENV, fixtureReports } from './__fixtures__/project';
import { TEST_FONTS } from './__fixtures__/fonts';
import { equipmentCostTables, projectCostTables } from './cost';
import { generateReport, type ReportRequest } from './generate';
import { cellText, type ReportContext } from './tables';

const FONTS = async () => TEST_FONTS;
const CTX: ReportContext = { system: 'metric', familyNames: { cs: 'Carbon steel' } };

// Drum V-101: shell 3572.56 kg of SA-516-70 plate (carbon steel), 50 kg loose instruments (no material).
// Material: ordered 3572.56 + 10 % scrap = 3929.82 kg × 2 XC/kg = 7859.64; allowance (10 %, datasheet) 785.96.
// Fabrication: 3572.56 kg × 3 XC/kg = 10717.69; allowance 1071.77.
// Painting 10 % of (material + fabrication) = 1857.73; allowance 185.77.
// Fabrication total 11789.46. Painting total 1857.73 + 185.77 = 2043.50. Unit total 8645.60 + 11789.46 + 2043.50 = 22478.56.
const CARD: RateCard = {
  currency: 'XC',
  material: [{ familyId: 'cs', form: 'plate', ratePerKg: 2 }],
  fabrication: [{ equipmentClass: 'vessel-horizontal', familyId: 'cs', ratePerKg: 3 }],
  extras: [
    {
      id: '0190a1b2-0000-7000-8000-00000000c001',
      label: 'Painting',
      kind: 'percent',
      value: 0.1,
      scope: 'equipment',
    },
    {
      id: '0190a1b2-0000-7000-8000-00000000c002',
      label: 'Transport',
      kind: 'lump',
      value: 5000,
      scope: 'project',
    },
  ],
};

function withCard(card: RateCard | undefined): { project: ProjectDoc; req: ReportRequest } {
  const base = fixtureReports();
  const project: ProjectDoc = { ...base.project, settings: { ...base.project.settings } };
  if (card) project.settings.rateCard = card;
  const req: ReportRequest = {
    project,
    result: evaluateProject(project, ENV),
    equipmentId: project.equipment[0]!.id,
    appVersion: '0.0.1',
    generatedAt: '2026-12-01T10:00:00Z',
  };
  return { project, req };
}

const text = (b: Uint8Array | undefined): string => new TextDecoder().decode(b);
function sheets(bytes: Uint8Array): { names: string[]; files: Record<string, Uint8Array> } {
  const z = readZip(bytes);
  if (!z.ok) throw new Error('not a zip');
  const names = [...text(z.files['xl/workbook.xml']).matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]!);
  return { names, files: z.files };
}
const pages = (b: Uint8Array): number =>
  (new TextDecoder('latin1').decode(b).match(/\/Type \/Page\b/g) ?? []).length;

describe('cost tables', () => {
  const { project, result } = withCard(CARD).req;
  const cost = equipmentCost(project.equipment[0]!, result.equipment[0]!.result, CARD, {
    scrapPct: project.settings.scrapPct,
  })!;
  const tables = equipmentCostTables(cost, CTX);

  it('the unit summary is the kernel cost in whole currency units, headed with the currency label', () => {
    const summary = tables[0]!;
    expect(summary.columns).toEqual(['', 'Modelled (XC)', 'Allowance (XC)', 'Total (XC)']);
    const row = (i: number) => summary.rows[i]!.slice(1).map((c) => cellText(c));
    expect(row(0)).toEqual(['7,860', '786', '8,646']); // material
    expect(row(1)).toEqual(['10,718', '1,072', '11,789']); // fabrication
    expect(row(2)).toEqual(['1,858', '186', '2,044']); // painting
    expect(row(3)).toEqual(['20,435', '2,044', '22,479']); // total
  });

  it('prices kg whatever the unit system: an imperial project prints the same cost tables (ADR-0096)', () => {
    const imperial = equipmentCostTables(cost, { ...CTX, system: 'imperial' });
    expect(imperial).toEqual(tables);
    expect(imperial[1]!.columns.join('|')).toContain('(kg)');
    expect(imperial[1]!.columns.join('|')).not.toMatch(/\blb\b/);
  });

  it('material, fabrication and extras rows carry family names, kg priced and the rate', () => {
    expect(tables.map((t) => t.title)).toEqual([
      'Cost per unit (estimate)',
      'Material (ordered weight plus scrap)',
      'Fabrication (fabrication weight)',
      'Lump sums and percentages, per unit',
      'Cost notes',
    ]);
    const material = tables[1]!.rows[0]!.map((c) => cellText(c));
    expect(material.slice(0, 5)).toEqual(['Carbon steel', 'Plate', '', '3,929.8', '2']);
    const fab = tables[2]!.rows[0]!.map((c) => cellText(c));
    expect(fab.slice(0, 4)).toEqual(['Horizontal vessel', 'Carbon steel', '3,572.6', '3']);
    expect(tables[3]!.rows[0]!.map((c) => cellText(c)).slice(0, 3)).toEqual(['Painting', 'Percentage', '10']);
  });

  it('what the card could not price is listed (the 50 kg of loose items), never hidden', () => {
    const notes = tables[4]!.rows.map((r) => r[1]);
    expect(notes).toEqual([
      '50 kg has no material (insulation, loose weights) and no material rate; price it with an extra.',
    ]);
  });

  it('a missing rate is named in words, not by the ids of the material and the equipment type', () => {
    const bare = { ...CARD, material: [], fabrication: [] };
    const c = equipmentCost(project.equipment[0]!, result.equipment[0]!.result, bare)!;
    const notes = equipmentCostTables(c, CTX)
      .at(-1)!
      .rows.map((r) => String(r[1]));
    expect(notes.find((n) => n.startsWith('No material rate'))).toContain('for Carbon steel plate');
    expect(notes.find((n) => n.startsWith('No fabrication rate'))).toContain(
      'for Horizontal vessel × Carbon steel',
    );
  });

  it('the project roll-up is each equipment × qty, then project extras and the total', () => {
    const pc = projectCost(project, result)!;
    const roll = projectCostTables(pc, CTX);
    expect(roll[0]!.title).toBe('Project cost by equipment (estimate)');
    // V-101 qty 1 at 22,479; V-102 qty 2 is priced by the same card.
    expect(roll[0]!.rows).toHaveLength(3); // two equipment and the total
    expect(cellText(roll[0]!.rows[0]![3])).toBe('22,479');
    const total = roll.find((t) => t.title === 'Project cost (estimate)')!;
    // Transport 5000 once, on top of Σ equipment × qty.
    expect(cellText(total.rows[0]![1])).toBe(cellText({ v: Math.round(pc.total.modelled), decimals: 0 }));
    expect(pc.total.modelled).toBeCloseTo(pc.equipmentTotal.modelled + 5000, 6);
  });
});

describe('cost pages in the reports', () => {
  it('the equipment workbook has a Cost sheet with the estimate note only when a rate card exists', async () => {
    const without = sheets((await generateReport('equipment-xlsx', withCard(undefined).req, FONTS)).bytes);
    expect(without.names).toEqual(['Summary', 'BOM', 'MTO', 'Notes']);

    const withIt = sheets((await generateReport('equipment-xlsx', withCard(CARD).req, FONTS)).bytes);
    expect(withIt.names).toEqual(['Summary', 'BOM', 'MTO', 'Cost (estimate)', 'Notes']);
    const sheet = text(withIt.files['xl/worksheets/sheet4.xml']);
    expect(sheet).toContain('Estimate: indicative cost from the cost rates of the project in XC');
    expect(sheet).toContain('<v>7860</v>');
  });

  it('"strip cost data" leaves every cost page out of a project that has a card', async () => {
    const req = { ...withCard(CARD).req, stripCost: true };
    expect(sheets((await generateReport('equipment-xlsx', req, FONTS)).bytes).names).not.toContain(
      'Cost (estimate)',
    );
    expect(sheets((await generateReport('project-xlsx', req, FONTS)).bytes).names).not.toContain(
      'Cost (estimate)',
    );
    const plain = await generateReport('equipment-pdf', withCard(undefined).req, FONTS);
    expect((await generateReport('equipment-pdf', req, FONTS)).bytes).toEqual(plain.bytes);
  });

  it('the project workbook gets the roll-up sheet after Summary, and each equipment sheet its own cost', async () => {
    const { req } = withCard(CARD);
    const { equipmentId: _drop, ...all } = req;
    const wb = sheets((await generateReport('project-xlsx', all, FONTS)).bytes);
    expect(wb.names.slice(0, 2)).toEqual(['Summary', 'Cost (estimate)']);
    expect(text(wb.files['xl/worksheets/sheet2.xml'])).toContain('Transport');
    expect(text(wb.files['xl/worksheets/sheet3.xml'])).toContain('Cost per unit (estimate)');
    const plain = sheets((await generateReport('project-xlsx', withCard(undefined).req, FONTS)).bytes);
    expect(plain.names).not.toContain('Cost (estimate)');
  });

  it('the PDFs gain a cost page with a card and are unchanged without one', async () => {
    const none = withCard(undefined).req;
    const priced = withCard(CARD).req;
    const a = await generateReport('equipment-pdf', none, FONTS);
    const b = await generateReport('equipment-pdf', priced, FONTS);
    expect(pages(b.bytes)).toBeGreaterThan(pages(a.bytes));
    const { equipmentId: _x, ...allNone } = none;
    const { equipmentId: _y, ...allPriced } = priced;
    const sa = await generateReport('project-pdf', allNone, FONTS);
    const sb = await generateReport('project-pdf', allPriced, FONTS);
    expect(pages(sb.bytes)).toBeGreaterThan(pages(sa.bytes));
  });

  it('an issued revision is priced with the card it froze, not the project card now', async () => {
    const { project } = withCard(CARD);
    const eqId = project.equipment[0]!.id;
    const issued = issueEquipmentRevision(
      project,
      ENV,
      eqId,
      { rev: 'A', nextWorkingRev: 'B', reason: 'IFC', preparedBy: { name: 'A. Engineer' } },
      { id: '0190a1b2-0000-7000-8000-0000000000f1', issuedAt: '2026-11-20T08:00:00Z', appVersion: '0.0.1' },
    );
    if (!issued.ok) throw new Error('issue');
    // The project's card is removed afterwards (a re-estimate without prices); the revision still carries its own.
    const later: ProjectDoc = { ...issued.project, settings: { ...issued.project.settings } };
    delete later.settings.rateCard;
    const req: ReportRequest = {
      project: later,
      result: evaluateProject(later, ENV),
      equipmentId: eqId,
      snapshotId: issued.snapshot.id,
      appVersion: '0.0.1',
      generatedAt: '2026-12-01T10:00:00Z',
    };
    expect(sheets((await generateReport('equipment-xlsx', req, FONTS)).bytes).names).toContain(
      'Cost (estimate)',
    );
    expect(
      sheets((await generateReport('equipment-xlsx', { ...req, stripCost: true }, FONTS)).bytes).names,
    ).not.toContain('Cost (estimate)');
  });
});
