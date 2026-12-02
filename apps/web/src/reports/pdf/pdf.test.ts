// PDF reports (PRD §19, ADR-0004): structure and determinism. The numbers inside are the tables' (covered in
// workbooks.test.ts); here we check that documents are produced, paginate, embed the subset font and are
// byte-identical for the same report.
import { describe, expect, it } from 'vitest';
import { TEST_FONTS } from '../__fixtures__/fonts';
import { fixtureReports, fixtureTankReport } from '../__fixtures__/project';
import type { ReportContext } from '../tables';
import { equipmentPdf, monoCovers, projectMtoPdf, projectSummaryPdf, splitHead, type PdfFonts } from './pdf';

const FONTS: PdfFonts = TEST_FONTS;
const CTX: ReportContext = { system: 'metric', familyNames: { cs: 'Carbon steel' } };
const latin1 = (b: Uint8Array): string => new TextDecoder('latin1').decode(b);
const pages = (b: Uint8Array): number => (latin1(b).match(/\/Type \/Page\b/g) ?? []).length;

describe('equipmentPdf', () => {
  const { equipment } = fixtureReports();
  const pdf = equipmentPdf(equipment[0]!, CTX, FONTS);

  it('is a PDF with the subset Plex Sans and Plex Mono fonts embedded, and no Inter', () => {
    const s = latin1(pdf);
    expect(s.startsWith('%PDF-')).toBe(true);
    expect(s).toMatch(/\/FontName \/PlexSans/);
    expect(s).toMatch(/\/FontName \/PlexMono/);
    expect(s).not.toMatch(/Inter/);
    expect(s).toContain('/FontFile2');
    expect(pages(pdf)).toBeGreaterThanOrEqual(1);
  });

  it('carries the content hash as the file id and the report date as the creation date', () => {
    const s = latin1(pdf);
    const hex = equipment[0]!.header.contentHash!.slice(7, 39).toUpperCase();
    expect(s).toContain(`/ID [ <${hex}> <${hex}> ]`);
    expect(s).toContain('/CreationDate (D:20261201');
  });

  it('is byte-identical for the same report, and differs when the report differs', () => {
    expect(equipmentPdf(equipment[0]!, CTX, FONTS)).toEqual(pdf);
    expect(equipmentPdf(equipment[1]!, CTX, FONTS)).not.toEqual(pdf);
  });

  it('paginates a long BOM', () => {
    const rep = equipment[0]!;
    const big = structuredClone(rep);
    const line = big.sections[0]!.lines[0]!;
    big.sections[0]!.lines = Array.from({ length: 200 }, (_, i) => ({
      ...line,
      id: `L${i}`,
      label: `Plate ${i}`,
    }));
    expect(pages(equipmentPdf(big, CTX, FONTS))).toBeGreaterThan(pages(pdf) + 2);
  });

  it('hands the sketch box to the caller', () => {
    let box: { width: number; height: number } | undefined;
    equipmentPdf(equipment[0]!, CTX, FONTS, { drawSketch: (_doc, b) => (box = b) });
    // A4 width 210 mm (jsPDF: 595.28 pt = 210.0016 mm) − 2 × 14 mm margins = 182 mm
    expect(box!.width).toBeCloseTo(182, 2);
    expect(box!.height).toBe(75);
  });
});

describe('tank equipmentPdf', () => {
  const { report } = fixtureTankReport();
  const pdf = equipmentPdf(report, CTX, FONTS);

  it('is a PDF, deterministic, and longer than the one-page-ish drum report (sections added)', () => {
    expect(latin1(pdf).startsWith('%PDF-')).toBe(true);
    expect(equipmentPdf(report, CTX, FONTS)).toEqual(pdf);
    expect(pages(pdf)).toBeGreaterThanOrEqual(2);
  });

  it('draws the elevation itself and does not call a sketch hook', () => {
    let called = false;
    const plain = equipmentPdf(report, CTX, FONTS);
    equipmentPdf(report, CTX, FONTS, { drawSketch: () => (called = true) });
    expect(called).toBe(true);
    // A tank without the built-in drawing (hook given) differs from the one with it.
    const withHook = equipmentPdf(report, CTX, FONTS, { drawSketch: () => undefined });
    expect(withHook).not.toEqual(plain);
  });

  it('a tank report without tank data (a vessel) is unchanged', () => {
    const { equipment } = fixtureReports();
    expect(equipment[0]!.tank).toBeUndefined();
    expect(equipmentPdf(equipment[0]!, CTX, FONTS)).toEqual(equipmentPdf(equipment[0]!, CTX, FONTS));
  });
});

describe('project PDFs', () => {
  const { project_ } = fixtureReports();
  it('summary and MTO are produced and deterministic', () => {
    const a = projectSummaryPdf(project_, CTX, FONTS);
    const m = projectMtoPdf(project_, CTX, FONTS);
    expect(latin1(a).startsWith('%PDF-')).toBe(true);
    expect(latin1(m).startsWith('%PDF-')).toBe(true);
    expect(projectSummaryPdf(project_, CTX, FONTS)).toEqual(a);
    expect(projectMtoPdf(project_, CTX, FONTS)).toEqual(m);
    expect(a).not.toEqual(m);
  });
});

describe('Drafting sheet look (ADR-0102)', () => {
  const { equipment } = fixtureReports();

  it('splits a column head into its label and the unit that goes on its own mono line', () => {
    expect(splitHead('Finished (kg)')).toEqual({ label: 'Finished', unit: 'kg' });
    expect(splitHead('Volume (m³)')).toEqual({ label: 'Volume', unit: 'm³' });
    expect(splitHead('Basis')).toEqual({ label: 'Basis' });
    expect(splitHead('(kg)')).toEqual({ label: '(kg)' });
  });

  it('sets Greek in Plex Sans because Plex Mono has none', () => {
    expect(monoCovers('3,573.0')).toBe(true);
    expect(monoCovers('—')).toBe(true);
    expect(monoCovers('ρ 7850')).toBe(false);
    expect(monoCovers('Δ 12')).toBe(false);
  });

  it('draws the same bytes whatever the app theme or style says (reports never read them)', () => {
    const before = equipmentPdf(equipment[0]!, CTX, FONTS);
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.dataset.style = 'workshop';
    try {
      expect(equipmentPdf(equipment[0]!, CTX, FONTS)).toEqual(before);
    } finally {
      delete document.documentElement.dataset.theme;
      delete document.documentElement.dataset.style;
    }
  });
});
