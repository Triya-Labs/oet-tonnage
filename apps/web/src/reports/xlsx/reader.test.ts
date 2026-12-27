import { writeZip } from '@oet/tonnage-core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readXlsx } from './reader';
import { writeXlsx } from './writer';

const bytesOf = (text: string) => new TextEncoder().encode(text);

describe('readXlsx', () => {
  it('reads what the writer wrote: names, text kept as text, numbers, gaps', () => {
    const r = readXlsx(
      writeXlsx([
        {
          name: 'A & B',
          textColumns: [0],
          rows: [
            [
              { v: 'Size', style: 'head' },
              { v: 'kg', style: 'headRight' },
            ],
            [],
            ['1-1/2"', { v: 0.9071, decimals: 'general' }, null, { v: 'x < y', style: 'own' }],
            [null, { v: 1234.5678, decimals: 1 }],
          ],
        },
        { name: 'Second', rows: [] },
      ]),
    );
    expect(r).toEqual({
      ok: true,
      sheets: [
        {
          name: 'A & B',
          rows: [['Size', 'kg'], [], ['1-1/2"', 0.9071, null, 'x < y'], [null, 1234.5678]],
        },
        { name: 'Second', rows: [] },
      ],
    });
  });

  it('reads a workbook saved by LibreOffice: shared strings, a formula’s value, a date, empty rows', () => {
    // fixtures/libreoffice.xlsx: made with openpyxl (=5+3 in B4, 1 January 2026 shown as d-mmm in D7), saved by LibreOffice.
    const r = readXlsx(readFileSync(join(__dirname, 'fixtures/libreoffice.xlsx')));
    if (!r.ok) throw new Error(r.reason);
    expect(r.sheets.map((s) => s.name)).toEqual(['Saddles & co', 'Empty']);
    const { rows } = r.sheets[0]!;
    expect(rows[0]).toEqual(['Supports: Saddles']);
    expect(rows[1]).toEqual([]);
    expect(rows[2]).toEqual(['Vessel OD up to (mm)', 'D Web and end rib thickness (mm)']);
    expect(rows[3]).toEqual([762, 8]);
    expect(rows[4]).toEqual([1219.2, 10.5]);
    // Day 46023 of Excel's calendar is 1 January 2026 (1 January 2000 is day 36526, and 9497 days later).
    expect(rows[6]).toEqual([null, null, null, { date: 46023 }]);
    expect(rows[8]![0]).toBe('1-1/2"');
  });

  it('says why a file cannot be read, and never throws', () => {
    expect(readXlsx(bytesOf('size,kg\n6,1'))).toEqual({ ok: false, reason: 'not-xlsx' });
    expect(readXlsx(writeZip({ 'project.json': bytesOf('{}') }))).toEqual({ ok: false, reason: 'not-xlsx' });
    const broken = (book: string) =>
      readXlsx(
        writeZip({
          'xl/workbook.xml': bytesOf(book),
          'xl/_rels/workbook.xml.rels': bytesOf('<Relationships/>'),
        }),
      );
    expect(broken('<workbook><sheets>')).toEqual({ ok: false, reason: 'damaged' });
    expect(broken('<!DOCTYPE x [<!ENTITY a "aa">]><workbook/>')).toEqual({ ok: false, reason: 'damaged' });
  });
});
