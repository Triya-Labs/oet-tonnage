// Pipe sizes and pressure classes as written on datasheets (PRD §8.4, ADR-0118).
import { describe, expect, it } from 'vitest';
import type { Element } from '@oet/tonnage-core';
import { applyPaste } from '../components/table/paste';
import { parseTsv } from '../components/table/tsv';
import { newNozzle, nozzleColumns } from './nozzles';
import { classCell, columnIsDn, npsOfDn, parseNps } from './pipeSize';

/** The published NPS/DN pairs up to NPS 60 (Wikipedia "Nominal Pipe Size", read by script on 2026-12-28). */
const PAIRS: readonly (readonly [nps: number, dn: number])[] = [
  [0.125, 6], [0.25, 8], [0.375, 10], [0.5, 15], [0.75, 20], [1, 25], [1.25, 32], [1.5, 40], [2, 50], [2.5, 65],
  [3, 80], [3.5, 90], [4, 100], [5, 125], [6, 150], [8, 200], [10, 250], [12, 300], [14, 350], [16, 400],
  [18, 450], [20, 500], [22, 550], [24, 600], [26, 650], [28, 700], [30, 750], [32, 800], [34, 850], [36, 900],
  [40, 1000], [42, 1050], [44, 1100], [46, 1150], [48, 1200], [52, 1300], [56, 1400], [60, 1500],
]; // prettier-ignore

describe('npsOfDn', () => {
  it('matches every published pair', () => {
    for (const [nps, dn] of PAIRS) expect([dn, npsOfDn(dn)]).toEqual([dn, nps]);
  });
  it('has no size for a DN that does not exist', () => {
    for (const dn of [0, 7, 30, 60, 110, 175, 225, 168.3, 1550])
      expect([dn, npsOfDn(dn)]).toEqual([dn, undefined]);
  });
});

describe('parseNps', () => {
  it('inch marks and fractions are NPS', () => {
    for (const [text, nps] of [
      ['6"', 6],
      ['6 in', 6],
      ['6in.', 6],
      ['6 inch', 6],
      ['NPS 6', 6],
      ['NPS24', 24],
      ['3/4"', 0.75],
      ['1 1/2"', 1.5],
      ['1-1/2', 1.5],
      ['2,5', 2.5],
      ['0.75', 0.75],
      ['6" (150 NB)', 6],
      ['50"', 50],
    ] as const)
      // prettier-ignore
      expect([text, parseNps(text)]).toEqual([text, nps]);
  });
  it('NB, DN and mm marks are DN', () => {
    for (const [text, nps] of [
      ['150 NB', 6],
      ['150NB', 6],
      ['NB 150', 6],
      ['DN 50', 2],
      ['DN50', 2],
      ['dn-50', undefined],
      ['150 mm', 6],
      ['40 NB', 1.5],
      ['15 nb', 0.5],
      ['600 NB', 24],
      ['175 NB', undefined],
      ['168.3 mm', undefined],
    ] as const)
      // prettier-ignore
      expect([text, parseNps(text)]).toEqual([text, nps]);
  });
  it('a bare number is NPS, or DN when there is no such NPS or the column is in DN', () => {
    for (const [text, nps] of [
      ['6', 6],
      ['24', 24],
      ['50', 50],
      ['150', 6],
      ['80', 3],
      ['25', 1],
      ['15', 0.5],
    ] as const)
      // prettier-ignore
      expect([text, parseNps(text)]).toEqual([text, nps]);
    expect(parseNps('50', { bareIsDn: true })).toBe(2);
    expect(parseNps('6"', { bareIsDn: true })).toBe(6);
  });
  it('refuses anything else, zero included', () => {
    for (const bad of ['', 'abc', '0', '1/0', '-6', '6x', '7', '6 x 4', '6"/8"', 'by vendor'])
      expect([bad, parseNps(bad)]).toEqual([bad, undefined]);
  });
});

describe('columnIsDn', () => {
  it('by its header, else by a value that is only a DN', () => {
    expect(columnIsDn(['50', '40'], 'NB')).toBe(true);
    expect(columnIsDn(['50', '40'], 'Size (mm)')).toBe(true);
    expect(columnIsDn(['50', '40', '150'], 'Size')).toBe(true);
    expect(columnIsDn(['50', '25'], undefined)).toBe(true);
    expect(columnIsDn(['50', '150 NB'], undefined)).toBe(true);
    expect(columnIsDn(['50', '40'], undefined)).toBe(false);
    expect(columnIsDn(['50', '150'], 'NPS')).toBe(false);
    expect(columnIsDn(['6"', '24'], 'Size')).toBe(false);
  });
});

describe('classCell', () => {
  it('reads the usual spellings', () => {
    for (const [text, cls] of [
      ['150', 150],
      ['150#', 150],
      ['#300', 300],
      ['CL 600', 600],
      ['CL300', 300],
      ['Class 900', 900],
      ['300 RF', 300],
      ['1500 lbs', 1500],
      ['150# RTJ', 150],
    ] as const)
      // prettier-ignore
      expect([text, classCell(text)]).toEqual([text, { ok: true, value: cls }]);
  });
  it('refuses PN and words', () => {
    for (const bad of ['PN 16', 'x', '0', '150/300']) expect(classCell(bad).ok).toBe(false);
  });
});

describe('a pasted nozzle list', () => {
  const shell: Element = {
    id: 'e',
    type: 'shell',
    diameterBasis: 'ID',
    diameter: 2000,
    thickness: 12,
    length: 6000,
  };
  let n = 0;
  const columns = nozzleColumns({
    unitSystem: 'metric',
    elements: [shell],
    projectionTable: [],
    lines: new Map(),
    kernel: new Map(),
    specs: [],
  });
  const paste = (tsv: string, targets: (string | null)[], hasHeader = true) =>
    applyPaste({
      columns,
      rows: [],
      getRowId: (r) => r.id,
      createRow: () => newNozzle(`n${++n}`, []),
      grid: parseTsv(tsv),
      mapping: { hasHeader, targets },
      mode: 'append',
      startRow: 0,
    });

  it('a column in NB is read in NB throughout, 50 included', () => {
    const out = paste('Mark\tNB\tClass\nN1\t150\t300#\nN2\t50\tCL 150\nN3\t25\t150\n', [
      'mark',
      'nps',
      'cls',
    ]);
    expect(out.problems).toEqual([]);
    expect(out.rows.map((r) => [r.mark, r.nps, r.cls])).toEqual([
      ['N1', 6, 300],
      ['N2', 2, 150],
      ['N3', 1, 150],
    ]);
  });

  it('a size that cannot be read is left open, not set to the default', () => {
    const out = paste('Mark\tSize\tClass\nN1\t175 NB\tPN 16\n', ['mark', 'nps', 'cls']);
    expect(out.rows[0]).toMatchObject({ mark: 'N1', nps: 0, cls: 0 });
    expect(out.problems.map((p) => p.columnId)).toEqual(['nps', 'cls']);
  });

  it('a list without a size column leaves the size open', () => {
    expect(paste('Mark\nN1\n', ['mark']).rows[0]!.nps).toBe(0);
  });
});
