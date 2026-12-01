import { describe, expect, it } from 'vitest';
import { TEST_FONTS } from './__fixtures__/fonts';
import { fixtureReports } from './__fixtures__/project';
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
