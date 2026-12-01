import { describe, expect, it } from 'vitest';
import { TEST_FONTS } from './__fixtures__/fonts';
import { fixtureReports } from './__fixtures__/project';
import { evaluateProject } from '@oet/tonnage-core';
import { issueEquipmentRevision } from '../revisions/revisions';
import { ENV } from './__fixtures__/project';
import { REPORT_KINDS, generateReport, safeFileName, type ReportRequest } from './generate';
import type { PdfFonts } from './pdf/pdf';

const FONTS = async (): Promise<PdfFonts> => TEST_FONTS;

function request(patch: Partial<ReportRequest> = {}): ReportRequest {
  const { project, result } = fixtureReports();
  return {
    project,
    result,
    equipmentId: project.equipment[0]!.id,
    appVersion: '0.0.1',
    generatedAt: '2026-12-01T10:00:00Z',
    ...patch,
  };
}

function requestAll(): ReportRequest {
  const { equipmentId: _drop, ...rest } = request();
  return rest;
}

describe('generateReport', () => {
  it('produces every kind with a file name from the doc number or project code', async () => {
    const names: Record<string, string> = {};
    for (const kind of REPORT_KINDS) {
      const f = await generateReport(kind, request(), FONTS);
      expect(f.bytes.length).toBeGreaterThan(100);
      names[kind] = f.name;
    }
    expect(names).toEqual({
      'equipment-pdf': 'J-100-V-101-WT-A.pdf',
      'equipment-xlsx': 'J-100-V-101-WT-A.xlsx',
      'bom-csv': 'J-100-V-101-WT-A BOM.csv',
      'project-pdf': 'J-100 Project summary.pdf',
      'project-xlsx': 'J-100 Project summary.xlsx',
      'project-mto-pdf': 'J-100 MTO.pdf',
      'project-mto-xlsx': 'J-100 MTO.xlsx',
    });
  });

  it('BOM CSV without an equipment lists every equipment', async () => {
    const f = await generateReport('bom-csv', requestAll(), FONTS);
    const text = new TextDecoder().decode(f.bytes);
    expect(f.name).toBe('J-100 BOM.csv');
    expect(text).toContain('\r\nV-101,');
    expect(text).toContain('\r\nV-102,');
  });

  it('prints an issued revision from its snapshot: rev, issue date and the snapshot hash', async () => {
    const base = request();
    const eqId = base.project.equipment[0]!.id;
    const issued = issueEquipmentRevision(
      base.project,
      ENV,
      eqId,
      { rev: 'A', nextWorkingRev: 'B', reason: 'IFC', preparedBy: { name: 'A. Engineer' } },
      { id: '0190a1b2-0000-7000-8000-0000000000f1', issuedAt: '2026-11-20T08:00:00Z', appVersion: '0.0.1' },
    );
    if (!issued.ok) throw new Error('issue');
    const project = issued.project;
    const snapshot = issued.snapshot;
    const req = { ...base, project, result: evaluateProject(project, ENV), snapshotId: snapshot.id };

    const pdf = await generateReport('equipment-pdf', req, FONTS);
    // The working rev is now B; the issued report is rev A.
    expect(pdf.name).toBe('J-100-V-101-WT-A.pdf');
    const s = new TextDecoder('latin1').decode(pdf.bytes);
    const hex = snapshot.contentHash.slice(7, 39).toUpperCase();
    expect(s).toContain(`/ID [ <${hex}> <${hex}> ]`);
    expect(s).toContain('/CreationDate (D:20261120');

    const xlsx = await generateReport('equipment-xlsx', req, FONTS);
    expect(xlsx.name).toBe('J-100-V-101-WT-A.xlsx');
    const working = await generateReport('equipment-pdf', { ...req, snapshotId: undefined }, FONTS);
    expect(working.name).toBe('J-100-V-101-WT-B.pdf');
  });

  it('an unknown snapshot is an error', async () => {
    await expect(generateReport('equipment-pdf', request({ snapshotId: 'nope' }), FONTS)).rejects.toThrow(
      /revision/,
    );
  });

  it('an unknown equipment is an error', async () => {
    await expect(generateReport('equipment-pdf', request({ equipmentId: 'nope' }), FONTS)).rejects.toThrow();
  });
});

describe('safeFileName', () => {
  it('replaces reserved characters and trims', () => {
    expect(safeFileName('P/1: V-101 "A"?', 'pdf')).toBe('P-1- V-101 -A.pdf');
    expect(safeFileName('  ..  ', 'csv')).toBe('tonnage.csv');
  });
});
