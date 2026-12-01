import { readZip } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { columnName, sheetNames, writeXlsx, xmlText } from './writer';

const text = (b: Uint8Array | undefined): string => new TextDecoder().decode(b);

describe('xlsx writer helpers', () => {
  it('column names', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
      'AZ',
      'BA',
      'ZZ',
      'AAA',
    ]);
  });
  it('sheet names are valid and unique (31 characters, no []:*?/\\)', () => {
    expect(sheetNames(['V-101/A', 'v-101-a', '', "'Q'", 'x'.repeat(40), 'x'.repeat(40)])).toEqual([
      'V-101-A',
      'v-101-a (2)',
      'Sheet',
      'Q',
      'x'.repeat(31),
      `${'x'.repeat(27)} (2)`,
    ]);
  });
  it('escapes markup and drops control characters', () => {
    expect(xmlText('a<b & "c">\u0001')).toBe('a&lt;b &amp; &quot;c&quot;&gt;');
  });
});

describe('writeXlsx', () => {
  const bytes = writeXlsx(
    [
      {
        name: 'BOM',
        rows: [
          [
            { v: 'Item', style: 'bold' },
            { v: 'kg', style: 'bold' },
          ],
          ['Shell Ø2000 × 12', { v: 3572.6, decimals: 1 }],
          [' padded ', 7],
          [null, { v: Number.NaN }],
        ],
        freezeRows: 1,
      },
      { name: 'Notes', rows: [] },
    ],
    { title: 'T & co', date: '2026-12-01T10:00:00.000Z' },
  );
  const zip = readZip(bytes);
  if (!zip.ok) throw new Error('not a zip');
  const f = zip.files;

  it('has the SpreadsheetML parts', () => {
    expect(Object.keys(f).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
    expect(text(f['xl/workbook.xml'])).toContain(
      '<sheet name="BOM" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/>',
    );
    expect(text(f['docProps/core.xml'])).toContain('<dc:title>T &amp; co</dc:title>');
    expect(text(f['docProps/core.xml'])).toContain('2026-12-01T10:00:00Z');
  });

  it('writes inline strings, numbers with their decimal style, a frozen header and widths', () => {
    const s = text(f['xl/worksheets/sheet1.xml']);
    expect(s).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(s).toContain('<c r="A1" t="inlineStr" s="1"><is><t>Item</t></is></c>');
    expect(s).toContain('<c r="A2" t="inlineStr"><is><t>Shell Ø2000 × 12</t></is></c>');
    // number style index = 3 + (bold ? 5 : 0) + decimals → plain, 1 decimal = 4; plain integer = 3
    expect(s).toContain('<c r="B2" s="4"><v>3572.6</v></c>');
    expect(s).toContain('<c r="B3" s="3"><v>7</v></c>');
    expect(s).toContain('<t xml:space="preserve"> padded </t>');
    expect(s).toContain('<c r="B4" t="inlineStr"><is><t>—</t></is></c>');
    expect(s).toMatch(/<col min="1" max="1" width="\d+" customWidth="1"\/>/);
  });

  it('declares 13 cell formats (3 text + 2 × 5 number)', () => {
    expect(text(f['xl/styles.xml'])).toContain('<cellXfs count="13">');
  });

  it('is deterministic', () => {
    const again = writeXlsx(
      [
        {
          name: 'BOM',
          rows: [
            [
              { v: 'Item', style: 'bold' },
              { v: 'kg', style: 'bold' },
            ],
            ['Shell Ø2000 × 12', { v: 3572.6, decimals: 1 }],
            [' padded ', 7],
            [null, { v: Number.NaN }],
          ],
          freezeRows: 1,
        },
        { name: 'Notes', rows: [] },
      ],
      { title: 'T & co', date: '2026-12-01T10:00:00.000Z' },
    );
    expect(again).toEqual(bytes);
  });
});
