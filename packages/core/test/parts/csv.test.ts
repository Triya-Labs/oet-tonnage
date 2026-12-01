// parts/ lookup tables from CSV (docs/KERNEL.md §15.7, PRD §12.3 "tables are importable from CSV", ADR-0051).
// Expected rows are read off the CSV text in each test by hand; no arithmetic beyond sorting is involved.
import { describe, expect, it } from 'vitest';
import {
  LookupTableSchema,
  lookupTableFromCsv,
  lookupTableToCsv,
  parseCsvNumber,
  readCsv,
  type LookupTable,
} from '../../src/index';
import { SADDLE_TABLE } from '../fixtures/parts';

const codes = (r: { diagnostics: readonly { code: string }[] }) => r.diagnostics.map((d) => d.code);

describe('readCsv — delimiter, quotes, comments', () => {
  it('detects comma, semicolon and tab from the header line', () => {
    expect(readCsv('a,b\n1,2').delimiter).toBe(',');
    expect(readCsv('a;b\n1,5;2').delimiter).toBe(';');
    expect(readCsv('a\tb\n1\t2').delimiter).toBe('\t');
    // A comma inside quotes does not count.
    expect(readCsv('"a,b";c;d\n1;2;3').delimiter).toBe(';');
  });

  it('keeps line numbers, skips blank and # lines, strips a BOM', () => {
    const r = readCsv('\uFEFF# source: company std 12\r\nOD,t\r\n\r\n1000,8\r\n# note\r\n2000,10\r\n');
    expect(r.records).toEqual([
      { line: 2, cells: ['OD', 't'] },
      { line: 4, cells: ['1000', '8'] },
      { line: 6, cells: ['2000', '10'] },
    ]);
  });

  it('reads RFC 4180 quoted cells with commas, doubled quotes and line breaks', () => {
    const r = readCsv('name,note\n"a, b","say ""hi"""\n"x\ny",z');
    expect(r.records.map((x) => x.cells)).toEqual([
      ['name', 'note'],
      ['a, b', 'say "hi"'],
      ['x\ny', 'z'],
    ]);
    expect(r.records[2]!.line).toBe(3);
  });
});

describe('parseCsvNumber', () => {
  it.each([
    ['1000', ',', 1000],
    [' -12.5 ', ',', -12.5],
    ['1e3', ',', 1000],
    ['.5', ',', 0.5],
    ['1,234.5', '\t', 1234.5], // thousands separator in a tab file
    ['1,234', ',', 1234], // a quoted "1,234" in a comma file: thousands groups of 3
    ['1 234', ',', 1234], // space as thousands separator
    ['12,5', ';', 12.5], // semicolon files use a decimal comma
    ['1.234,5', ';', 1234.5],
  ])('%j (delimiter %j) → %d', (text, delimiter, value) => {
    expect(parseCsvNumber(text, delimiter as ',' | ';' | '\t')).toBe(value);
  });

  it.each([['abc'], ['12,5'], ['1,23'], ['--1'], ['Infinity'], ['0x10'], ['']])(
    '%j is not a number',
    (text) => {
      expect(parseCsvNumber(text, ',')).toBeUndefined();
    },
  );
});

describe('lookupTableFromCsv', () => {
  it('first column is the key, the others are value names; units in headers are ignored', () => {
    // OD (mm) → key input OD; "web_t [mm]" → web_t; rows read verbatim.
    const r = lookupTableFromCsv('OD (mm),web_t [mm],n_ribs\n1000,8,2\n2000,10,3\n', {
      name: 'saddle',
      mode: 'step',
    });
    expect(r.ok).toBe(true);
    const table = r.ok ? r.table : undefined;
    expect(table).toEqual<LookupTable>({
      name: 'saddle',
      keyInput: 'OD',
      mode: 'step',
      rows: [
        { key: 1000, values: { web_t: 8, n_ribs: 2 } },
        { key: 2000, values: { web_t: 10, n_ribs: 3 } },
      ],
    });
    expect(LookupTableSchema.safeParse(table).success).toBe(true);
    expect(r.diagnostics).toEqual([]);
    expect(r.columns).toEqual([
      { index: 0, header: 'OD (mm)', name: 'OD', role: 'key' },
      { index: 1, header: 'web_t [mm]', name: 'web_t', role: 'value' },
      { index: 2, header: 'n_ribs', name: 'n_ribs', role: 'value' },
    ]);
  });

  it('finds the key column by keyInput when it is not first', () => {
    const r = lookupTableFromCsv('t,OD\n8,1000\n10,2000', { name: 'x', mode: 'exact', keyInput: 'OD' });
    expect(r.ok && r.table.rows).toEqual([
      { key: 1000, values: { t: 8 } },
      { key: 2000, values: { t: 10 } },
    ]);
    expect(r.ok && r.table.keyInput).toBe('OD');
  });

  it('keyInput that is no header: the first column is the key and is named keyInput', () => {
    const r = lookupTableFromCsv('Vessel OD,t\n1000,8', { name: 'x', mode: 'step', keyInput: 'OD' });
    expect(r.ok && r.table).toMatchObject({ keyInput: 'OD', rows: [{ key: 1000, values: { t: 8 } }] });
  });

  it('a column mapping renames and skips columns by index; keyColumn picks the key', () => {
    const r = lookupTableFromCsv('Shell dia,Web thk,Remarks\n1000,8,std\n2000,10,std', {
      name: 'x',
      mode: 'step',
      keyColumn: 0,
      keyInput: 'OD',
      columns: [undefined, 'web_t', null],
    });
    expect(r.ok && r.table.rows).toEqual([
      { key: 1000, values: { web_t: 8 } },
      { key: 2000, values: { web_t: 10 } },
    ]);
    expect(r.columns.map((c) => c.role)).toEqual(['key', 'value', 'skipped']);
    expect(r.diagnostics).toEqual([]);
  });

  it('a header that is not a name skips that column with a warning', () => {
    const r = lookupTableFromCsv('OD,Web thk,t\n1000,8,6', { name: 'x', mode: 'step' });
    expect(r.ok && r.table.rows).toEqual([{ key: 1000, values: { t: 6 } }]);
    expect(codes(r)).toEqual(['table.csv-header']);
    expect(r.diagnostics[0]).toMatchObject({ severity: 'warning', path: 'csv.1.1' });
  });

  it('a key header that is not a name, with no keyInput, is an error', () => {
    const r = lookupTableFromCsv('Shell dia,t\n1000,8', { name: 'x', mode: 'step' });
    expect(r.ok).toBe(false);
    expect(codes(r)).toEqual(['table.csv-header']);
    expect(r.diagnostics[0]!.severity).toBe('error');
  });

  it('sorts rows ascending and says so (info)', () => {
    const r = lookupTableFromCsv('OD,t\n2000,10\n1000,8\n1500,9', { name: 'x', mode: 'step' });
    expect(r.ok && r.table.rows.map((x) => x.key)).toEqual([1000, 1500, 2000]);
    expect(r.diagnostics).toMatchObject([{ code: 'table.csv-sorted', severity: 'info' }]);
  });

  it('skips a row with a bad or duplicate key and a cell with a bad value (warnings, with line and column)', () => {
    const csv = ['OD,t,n', '1000,8,2', 'big,9,2', '2000,ten,3', '1000,7,1', ',,'].join('\n');
    const r = lookupTableFromCsv(csv, { name: 'x', mode: 'step', sourceId: 'part-1' });
    expect(r.ok && r.table.rows).toEqual([
      { key: 1000, values: { t: 8, n: 2 } }, // line 2
      { key: 2000, values: { n: 3 } }, // line 4: "ten" dropped
    ]);
    expect(r.diagnostics.map((d) => [d.code, d.path, d.severity])).toEqual([
      ['table.csv-key', 'csv.3.0', 'warning'],
      ['table.csv-value', 'csv.4.1', 'warning'],
      ['table.csv-duplicate-key', 'csv.5.0', 'warning'],
    ]);
    expect(r.diagnostics.every((d) => d.sourceId === 'part-1')).toBe(true);
  });

  it('blank cells are missing values; a row with only a key is kept', () => {
    const r = lookupTableFromCsv('OD,t,n\n1000,,2\n2000', { name: 'x', mode: 'exact' });
    expect(r.ok && r.table.rows).toEqual([
      { key: 1000, values: { n: 2 } },
      { key: 2000, values: {} },
    ]);
  });

  it('extra cells past the header are ignored with a warning', () => {
    const r = lookupTableFromCsv('OD,t\n1000,8,99', { name: 'x', mode: 'step' });
    expect(r.ok && r.table.rows).toEqual([{ key: 1000, values: { t: 8 } }]);
    expect(codes(r)).toEqual(['table.csv-extra-cells']);
  });

  it('two columns with one name, or a value named like the key: the later column is skipped', () => {
    const r = lookupTableFromCsv('OD,t,t (mm),OD\n1000,8,9,5', { name: 'x', mode: 'step' });
    expect(r.ok && r.table.rows).toEqual([{ key: 1000, values: { t: 8 } }]);
    expect(codes(r)).toEqual(['table.csv-duplicate-column', 'table.csv-duplicate-column']);
  });

  it('semicolon file with decimal commas', () => {
    const r = lookupTableFromCsv('OD;t\n1000;8,5\n2000;10', { name: 'x', mode: 'step' });
    expect(r.ok && r.table.rows).toEqual([
      { key: 1000, values: { t: 8.5 } },
      { key: 2000, values: { t: 10 } },
    ]);
  });

  it('empty text, header only, or no usable rows: not ok, never throws', () => {
    expect(codes(lookupTableFromCsv('', { name: 'x', mode: 'step' }))).toEqual(['table.csv-empty']);
    expect(codes(lookupTableFromCsv('# only a comment\n', { name: 'x', mode: 'step' }))).toEqual([
      'table.csv-empty',
    ]);
    const headerOnly = lookupTableFromCsv('OD,t\n', { name: 'x', mode: 'step' });
    expect(headerOnly.ok).toBe(false);
    expect(codes(headerOnly)).toEqual(['table.csv-no-rows']);
    const bad = lookupTableFromCsv('OD,t\nx,1', { name: 'x', mode: 'step' });
    expect(bad.ok).toBe(false);
    expect(codes(bad)).toEqual(['table.csv-key', 'table.csv-no-rows']);
  });

  it('an invalid table name is an error', () => {
    const r = lookupTableFromCsv('OD,t\n1000,8', { name: 'saddle table', mode: 'step' });
    expect(r.ok).toBe(false);
    expect(codes(r)).toEqual(['table.csv-name']);
  });
});

describe('lookupTableToCsv', () => {
  it('writes the key column first, then value names in order of first use; blank for a missing value', () => {
    const t: LookupTable = {
      name: 'x',
      keyInput: 'OD',
      mode: 'step',
      rows: [
        { key: 1000, values: { t: 8 } },
        { key: 2000, values: { t: 10.25, n: 3 } },
      ],
    };
    expect(lookupTableToCsv(t)).toBe('OD,t,n\n1000,8,\n2000,10.25,3\n');
  });

  it('round-trips a fixture table exactly', () => {
    const r = lookupTableFromCsv(lookupTableToCsv(SADDLE_TABLE), {
      name: SADDLE_TABLE.name,
      mode: SADDLE_TABLE.mode,
    });
    expect(r.ok && r.table).toEqual(SADDLE_TABLE);
  });

  it('round-trips awkward floats (shortest round-trip text)', () => {
    const t: LookupTable = {
      name: 'x',
      keyInput: 'k',
      mode: 'exact',
      rows: [{ key: 0.1 + 0.2, values: { v: 1 / 3 } }],
    };
    const r = lookupTableFromCsv(lookupTableToCsv(t), { name: 'x', mode: 'exact' });
    expect(r.ok && r.table).toEqual(t);
  });
});
