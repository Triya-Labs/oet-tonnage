import { describe, expect, it } from 'vitest';
import { applyPaste, detectHeader, guessMapping, mappingKey, matchHeader } from './paste';
import { blankNozzle, sampleColumns, sampleIds, sampleNozzles, type SampleNozzle } from './sample';
import { parseTsv } from './tsv';

const columns = sampleColumns('metric');
const getRowId = (r: SampleNozzle) => r.id;

describe('header detection and mapping', () => {
  it('recognises headers by name, unit suffix, id and alias, ignoring case and punctuation', () => {
    expect(matchHeader(columns, 'Mark')?.id).toBe('mark');
    expect(matchHeader(columns, 'Projection (mm)')?.id).toBe('projection');
    expect(matchHeader(columns, 'FLANGE TYPE')?.id).toBe('type');
    expect(matchHeader(columns, 'Qty.')?.id).toBe('qty');
    expect(matchHeader(columns, 'Remarks')).toBeUndefined();
  });

  it('never maps to a computed column', () => {
    // "Projection" names both the editable mm column and the computed inch column.
    expect(matchHeader(columns, 'projectionIn')).toBeUndefined();
  });

  it('calls a first row a header when at least half its filled cells are column names', () => {
    expect(detectHeader(columns, ['Mark', 'Qty', 'Remarks', ''])).toBe(true);
    expect(detectHeader(columns, ['N1', '1', '6'])).toBe(false);
    expect(detectHeader(columns, ['', ''])).toBe(false);
  });

  it('maps a headed block by name, skipping unknown and repeated headers', () => {
    const grid = parseTsv('Size\tMark\tRemarks\tNPS\r\n6\tN1\tx\t8\r\n');
    expect(guessMapping(columns, grid)).toEqual({
      hasHeader: true,
      targets: ['nps', 'mark', null, null],
    });
  });

  it('maps a block without a header left to right over editable columns from the focused column', () => {
    const grid = parseTsv('6\t150\tWN\r\n');
    expect(guessMapping(columns, grid, 'nps')).toEqual({
      hasHeader: false,
      targets: ['nps', 'rating', 'type'],
    });
    // Past the last editable column → skipped; the computed column is never a target.
    expect(guessMapping(columns, parseTsv('200\tY\t7.87\r\n'), 'projection').targets).toEqual([
      'projection',
      'blind',
      null,
    ]);
  });

  it('keys a remembered mapping by width, plus the header names when there is a header', () => {
    expect(mappingKey(parseTsv('a\tb\r\n'), false)).toBe('2');
    expect(mappingKey(parseTsv('Mark\tNPS (in)\r\n'), true)).toBe('2|mark|nps');
  });
});

describe('applyPaste', () => {
  const next = sampleIds('p');
  const createRow = () => blankNozzle(next());

  it('overwrites from the start row, adds rows past the end and parses every cell', () => {
    const rows = sampleNozzles();
    const grid = parseTsv('N2X\t2\t8"\r\nN9\t4\tNPS 1 1/2\r\n');
    const out = applyPaste({
      columns,
      rows,
      getRowId,
      createRow,
      grid,
      mapping: { hasHeader: false, targets: ['mark', 'qty', 'nps'] },
      mode: 'overwrite',
      startRow: 2,
    });
    expect(out.rows).toHaveLength(4);
    expect(out.rows.slice(0, 2)).toEqual(rows.slice(0, 2));
    expect(out.rows[2]).toMatchObject({ id: 'n-c', mark: 'N2X', qty: 2, nps: '8', blind: true });
    expect(out.rows[3]).toMatchObject({ mark: 'N9', qty: 4, nps: '1 1/2', rating: '150' });
    expect(out.rowIds).toEqual(['n-c', out.rows[3]!.id]);
    expect(out.problems).toEqual([]);
  });

  it('appends after a header row, skips blank lines and converts explicit units to mm', () => {
    const grid = parseTsv('Mark\tProjection (mm)\tBlind\r\nN5\t8 in\ty\r\n\t\t\r\nN6\t250\tn\r\n');
    const out = applyPaste({
      columns,
      rows: sampleNozzles(),
      getRowId,
      createRow,
      grid,
      mapping: { hasHeader: true, targets: ['mark', 'projection', 'blind'] },
      mode: 'append',
      startRow: 0,
    });
    expect(out.rows).toHaveLength(5);
    // 8 in × 25.4 mm/in = 203.2 mm
    expect(out.rows[3]).toMatchObject({ mark: 'N5', projection: 203.2, blind: true });
    expect(out.rows[4]).toMatchObject({ mark: 'N6', projection: 250, blind: false });
  });

  it('reports cells that do not parse with their Excel line and keeps the previous value', () => {
    const grid = parseTsv('Mark\tQty\tNPS\r\nN1\tmany\t7\r\n');
    const out = applyPaste({
      columns,
      rows: sampleNozzles(),
      getRowId,
      createRow,
      grid,
      mapping: { hasHeader: true, targets: ['mark', 'qty', 'nps'] },
      mode: 'overwrite',
      startRow: 0,
    });
    expect(out.rows[0]).toMatchObject({ mark: 'N1', qty: 1, nps: '6' });
    expect(out.problems.map((p) => [p.line, p.columnId, p.text])).toEqual([
      [2, 'qty', 'many'],
      [2, 'nps', '7'],
    ]);
  });

  it('pastes 300 rows into an empty table in one change', () => {
    const lines = Array.from({ length: 300 }, (_, i) => `N${i + 1}\t1\t6\t300\tSO\t40\t200\tn`);
    const out = applyPaste({
      columns,
      rows: [],
      getRowId,
      createRow,
      grid: parseTsv(lines.join('\r\n') + '\r\n'),
      mapping: guessMapping(columns, parseTsv(lines[0]!)),
      mode: 'overwrite',
      startRow: 0,
    });
    expect(out.rows).toHaveLength(300);
    expect(out.problems).toEqual([]);
    expect(out.rows[299]).toMatchObject({ mark: 'N300', rating: '300', type: 'SO', projection: 200 });
    expect(new Set(out.rows.map((r) => r.id)).size).toBe(300);
  });
});
