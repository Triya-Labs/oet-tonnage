// XLSX and CSV reports from the kernel's report models (PRD §19, ADR-0004). Numbers are the kernel's, rounded
// for display; the expected values below are worked by hand from the fixture.
import { readZip } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { fixtureReports } from './__fixtures__/project';
import {
  cellText,
  equipmentTitleBlock,
  num,
  omitRows,
  TITLE_BLOCK_EQUIPMENT,
  equipmentHeaderTable,
  type ReportContext,
} from './tables';
import { bomCsv, csvField, equipmentWorkbook, projectMtoWorkbook, projectWorkbook } from './workbooks';

const CTX: ReportContext = { system: 'metric', familyNames: { cs: 'Carbon steel' } };
const text = (b: Uint8Array | undefined): string => new TextDecoder().decode(b);
function files(bytes: Uint8Array): Record<string, Uint8Array> {
  const z = readZip(bytes);
  if (!z.ok) throw new Error('not a zip');
  return z.files;
}
const sheetNamesOf = (f: Record<string, Uint8Array>): string[] =>
  [...text(f['xl/workbook.xml']).matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]!);

// Shell 2000 ID × 12 × 6000, ρ 7850: Dm = 2012 mm; A = π × 2.012 × 6 = 37.9253 m²;
// m = 37.9253 × 0.012 × 7850 = 3572.56 kg → 3573 kg at the 1 kg item rounding.
const SHELL_KG = 3573;

describe('number cells', () => {
  it('round per quantity and keep the step decimals', () => {
    expect(num(3572.56, 'itemMass', CTX)).toEqual({ v: 3573, decimals: 0 });
    expect(num(3572.56, 'summaryMass', CTX)).toEqual({ v: 3.57, decimals: 2 });
    expect(num(3572.56, 'totalMass', CTX)).toEqual({ v: 3570, decimals: 0 });
    expect(num(12, 'thickness', CTX)).toEqual({ v: 12, decimals: 1 });
    // imperial: 3572.56 kg / 0.45359237 = 7876.1 lb → 7876 lb
    expect(num(3572.56, 'itemMass', { system: 'imperial' })).toEqual({ v: 7876, decimals: 0 });
    expect(cellText({ v: 12345.5, decimals: 1 })).toBe('12,345.5');
    expect(cellText({ v: 12345.5, decimals: 1 }, false)).toBe('12345.5');
  });
});

describe('equipment workbook', () => {
  const { equipment } = fixtureReports();
  const f = files(equipmentWorkbook(equipment[0]!, CTX));

  it('has Summary, BOM, MTO and Notes sheets (no nozzles → no Nozzles sheet)', () => {
    expect(sheetNamesOf(f)).toEqual(['Summary', 'BOM', 'MTO', 'Notes']);
  });

  it('Summary opens with the Drafting sheet title block: labels over tag, service, qty, maturity, rev, type, doc no', () => {
    const cells = equipmentTitleBlock(equipment[0]!);
    expect(cells.map((c) => [c.label, c.value])).toEqual([
      ['Tag', 'V-101'],
      ['Service', 'Flash drum, "HP"'],
      ['Qty', '1'],
      ['Design stage', 'Preliminary'],
      ['Rev (not issued)', 'A'],
      ['Type', 'Horizontal vessel'],
      ['Doc. no.', 'J-100-V-101-WT-A'],
    ]);
    const summary = text(f['xl/worksheets/sheet1.xml']);
    // Label row then value row; the tag is the large mono `tag` style, labels are capitals.
    expect(summary).toContain('<t>TAG</t>');
    expect(summary).toContain('<t>DESIGN STAGE</t>');
    expect(summary).toMatch(/<t>V-101<\/t>/);
    // The head rows of the tables below are the ruled head style, not plain bold.
    expect(summary).toMatch(/s="1[34]"><is><t>Weight<\/t>/);
    // The rows the title block shows are not repeated in the header table.
    const rest = omitRows(equipmentHeaderTable(equipment[0]!), TITLE_BLOCK_EQUIPMENT).rows.map((r) =>
      cellText(r[0]),
    );
    expect(rest).not.toContain('Tag');
    expect(rest).not.toContain('Doc. no.');
    expect(rest).toContain('Project');
    expect(rest).toContain('Check number');
  });

  it('BOM sheet lists the shell at 3573 kg and the loose item at 50 kg', () => {
    const bom = text(f['xl/worksheets/sheet2.xml']);
    expect(bom).toContain(`<v>${SHELL_KG}</v>`);
    expect(bom).toContain('Pressure parts');
    expect(bom).toContain('Instruments');
    expect(bom).toContain('<v>50</v>');
  });

  it('Summary carries the doc number and the content hash', () => {
    const s = text(f['xl/worksheets/sheet1.xml']);
    expect(s).toContain('J-100-V-101-WT-A');
    expect(s).toMatch(/sha256-[0-9a-f]{64}/);
  });

  it('is deterministic', () => {
    const { equipment: again } = fixtureReports();
    expect(equipmentWorkbook(again[0]!, CTX)).toEqual(equipmentWorkbook(equipment[0]!, CTX));
  });
});

describe('project workbooks', () => {
  const { project_, equipment } = fixtureReports();

  it('roll-up: Summary, one sheet per equipment, MTO by family and by spec', () => {
    const f = files(projectWorkbook(project_, equipment, CTX));
    expect(sheetNamesOf(f)).toEqual(['Summary', 'V-101', 'V-102', 'MTO by material', 'MTO by grade']);
    const s = text(f['xl/worksheets/sheet1.xml']);
    // V-102 qty 2: fabrication total × 2 is listed in t; soft items list V-101 (preliminary) only
    expect(s).toContain('Early-stage items');
    expect(s).toContain('Drums');
  });

  it('project MTO = (1 + 2) shells: 3 × 3572.56 = 10717.7 → 10718 kg; scrap 10 % → 1071.8 → 1072; procurement 11789', () => {
    const f = files(projectMtoWorkbook(project_, CTX));
    expect(sheetNamesOf(f)).toEqual(['MTO by material', 'MTO by grade']);
    const fam = text(f['xl/worksheets/sheet1.xml']);
    expect(fam).toContain('Carbon steel');
    expect(fam).toContain('<v>10718</v>');
    expect(fam).toContain('<v>1072</v>');
    expect(fam).toContain('<v>11789</v>');
    // loose items: (1 + 2) × 50 = 150 kg without a material
    expect(fam).toContain('<v>150</v>');
    const spec = text(f['xl/worksheets/sheet2.xml']);
    expect(spec).toContain('SA-516 Gr.70');
    expect(spec).toContain('t 12.0');
  });
});

describe('bomCsv', () => {
  const { equipment } = fixtureReports();
  const csv = bomCsv(equipment, CTX);
  const lines = csv.slice(1).split('\r\n');

  it('starts with a UTF-8 BOM and a header with units', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines[0]).toBe(
      'Tag,Section,Line,Item,Category,Counts in,Finished (kg),Ordered (kg),Allowance %,Area (m²),Volume (m³),Basis',
    );
  });

  it('one row per line of every equipment, numbers without thousands separators, CRLF, trailing newline', () => {
    const rows = lines.filter((l) => l !== '').slice(1);
    const expected = equipment.reduce((n, e) => n + e.sections.reduce((m, s) => m + s.lines.length, 0), 0);
    expect(rows).toHaveLength(expected);
    const shell = rows.find((r) => r.startsWith('V-101,Pressure parts,'))!;
    expect(shell.split(',')[6]).toBe(String(SHELL_KG));
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('quotes fields with commas or quotes (RFC 4180)', () => {
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('line\nbreak')).toBe('"line\nbreak"');
    expect(csvField('plain')).toBe('plain');
  });
});
