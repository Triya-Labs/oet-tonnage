import { describe, expect, it } from 'vitest';
import { parseTsv, toTsv } from './tsv';

describe('parseTsv (Excel clipboard text)', () => {
  it('splits CRLF rows and tab cells, ignoring the trailing line break Excel adds', () => {
    expect(parseTsv('N1\t1\t6\r\nN2\t2\t8\r\n')).toEqual([
      ['N1', '1', '6'],
      ['N2', '2', '8'],
    ]);
  });

  it('accepts LF-only line breaks and a missing trailing break', () => {
    expect(parseTsv('a\tb\nc\td')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('keeps empty cells, including trailing ones, and pads ragged rows', () => {
    expect(parseTsv('a\t\tc\r\nd\r\n')).toEqual([
      ['a', '', 'c'],
      ['d', '', ''],
    ]);
    expect(parseTsv('a\t\r\n')).toEqual([['a', '']]);
  });

  it('unquotes cells holding tabs, line breaks and doubled quotes', () => {
    expect(parseTsv('"line 1\nline 2"\t"6"" WN"\t"a\tb"\r\n')).toEqual([['line 1\nline 2', '6" WN', 'a\tb']]);
  });

  it('reads a cell that only starts with a quote literally', () => {
    expect(parseTsv('"6" pipe\tx')).toEqual([['"6" pipe', 'x']]);
  });

  it('returns no rows for empty text and one empty cell for a lone line break', () => {
    expect(parseTsv('')).toEqual([]);
    expect(parseTsv('\r\n')).toEqual([['']]);
  });

  it('round-trips through toTsv', () => {
    const grid = [
      ['N1', '6" WN', 'two\nlines'],
      ['', 'tab\there', 'plain'],
    ];
    expect(parseTsv(toTsv(grid))).toEqual(grid);
  });
});
