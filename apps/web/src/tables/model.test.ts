// Lookup-table editing rules (ADR-0051).
import { parsePart, type LookupTable, type Part } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  addValueColumn,
  bumpPatch,
  duplicateKeys,
  freeTableName,
  guessMapping,
  importCsv,
  isSorted,
  newRow,
  newTable,
  partWithTables,
  removeValueColumn,
  rowId,
  setRowValue,
  sortRows,
  tableProblems,
  valueNames,
} from './model';

const SADDLE: Part = {
  id: 'acme.saddle',
  name: 'ACME saddle',
  version: '1.0.0',
  scope: 'library',
  inputs: [
    { name: 'OD', unit: 'mm', default: 2000, binding: 'shell.OD' },
    { name: 'web_t', unit: 'mm', default: 10 },
    { name: 'n_ribs', unit: 'count', default: 2 },
  ],
  primitives: [{ id: 'web', kind: 'plate-rect', params: { w: '0.3*OD', h: 300, t: 'web_t' }, qty: 1 }],
  category: 'support',
  tags: [],
};

const TABLE: LookupTable = {
  name: 'saddle_dims',
  keyInput: 'OD',
  mode: 'step',
  rows: [
    { key: 1000, values: { web_t: 8, n_ribs: 2 } },
    { key: 2000, values: { web_t: 10, n_ribs: 3 } },
  ],
};

describe('table operations', () => {
  it('a new table is keyed on the first input no table drives, with one row at its default', () => {
    expect(newTable(SADDLE, [])).toEqual({
      name: 'table_1',
      keyInput: 'OD',
      mode: 'step',
      rows: [{ key: 2000, values: {} }],
    });
    // TABLE drives web_t and n_ribs, so OD is still first; the name skips table_1 when taken.
    expect(newTable(SADDLE, [{ ...TABLE, name: 'table_1' }]).name).toBe('table_2');
    expect(freeTableName([], 'x')).toBe('x_1');
  });

  it('a new row continues the last key step (2000 − 1000 = 1000 → 3000), else +1', () => {
    expect(newRow(TABLE)).toEqual({ key: 3000, values: {} });
    expect(newRow({ rows: [{ key: 5, values: {} }] })).toEqual({ key: 6, values: {} });
    expect(newRow({ rows: [] })).toEqual({ key: 0, values: {} });
  });

  it('adding a column fills every row with the input default; removing drops it; row ids survive', () => {
    const ids = TABLE.rows.map(rowId);
    const added = addValueColumn(
      { ...TABLE, rows: TABLE.rows.map((r) => ({ key: r.key, values: {} })) },
      'web_t',
      10,
    );
    expect(added.rows.map((r) => r.values)).toEqual([{ web_t: 10 }, { web_t: 10 }]);
    const removed = removeValueColumn(TABLE, 'n_ribs');
    expect(valueNames(removed)).toEqual(['web_t']);
    expect(removed.rows.map(rowId)).toEqual(ids);
  });

  it('setting a value to null deletes the key (no nulls stored), keeping the row id', () => {
    const row = TABLE.rows[0]!;
    const cleared = setRowValue(row, 'web_t', null);
    expect(cleared.values).toEqual({ n_ribs: 2 });
    expect(rowId(cleared)).toBe(rowId(row));
    expect(setRowValue(row, 'web_t', 9).values).toEqual({ web_t: 9, n_ribs: 2 });
  });

  it('sorts rows by key and finds duplicate keys', () => {
    const shuffled = { ...TABLE, rows: [TABLE.rows[1]!, TABLE.rows[0]!] };
    expect(isSorted(shuffled)).toBe(false);
    expect(sortRows(shuffled).rows.map((r) => r.key)).toEqual([1000, 2000]);
    expect(sortRows(TABLE)).toBe(TABLE);
    expect([...duplicateKeys({ rows: [...TABLE.rows, { key: 1000, values: {} }] })]).toEqual([1000]);
  });
});

describe('tableProblems', () => {
  it('a clean table has no problems', () => {
    expect(tableProblems(SADDLE, [TABLE])).toEqual([{ columns: {}, table: [] }]);
  });

  it('the kernel’s checks land on the field or column they are about', () => {
    const bad: LookupTable = {
      name: 'dims',
      keyInput: 'D',
      mode: 'step',
      rows: [{ key: 1, values: { thk: 1 } }],
    };
    const [p] = tableProblems(SADDLE, [bad]);
    expect(p!.keyInput).toMatch(/keyed on "D", which is not an input/);
    // Key unknown stops the kernel before values, so only the key is reported here.
    const [q] = tableProblems(SADDLE, [{ ...bad, keyInput: 'OD' }]);
    expect(q!.columns.thk).toMatch(/value "thk" is not an input/);
  });

  it('bad name, no rows, duplicate keys, a table driving its own key, and conflicts', () => {
    const [p] = tableProblems(SADDLE, [
      { ...TABLE, name: 'saddle dims', rows: [...TABLE.rows, { key: 1000, values: { OD: 1 } }] },
    ]);
    expect(p!.name).toMatch(/letters, digits/);
    expect(p!.table.join(' ')).toMatch(/same key/);
    expect(p!.columns.OD).toMatch(/own key/);
    const [, conflict] = tableProblems(SADDLE, [TABLE, { ...TABLE, name: 'other' }]);
    expect(conflict!.table.join(' ')).toMatch(/already driven by another table/);
    expect(tableProblems(SADDLE, [{ ...TABLE, rows: [] }])[0]!.table).toContain('Add at least one row.');
  });
});

describe('CSV import mapping', () => {
  it('guesses the key column from the current key input and maps headers to inputs ignoring case and units', () => {
    const headers = ['Web_T (mm)', 'od [mm]', 'Remarks', 'N_RIBS'];
    expect(guessMapping(headers, SADDLE.inputs, TABLE)).toEqual({
      keyColumn: 1,
      keyInput: 'OD',
      columns: ['web_t', null, null, 'n_ribs'],
      mode: 'step',
    });
    // No current table: first column is the key and names the key input when it is one.
    expect(guessMapping(['OD', 'web_t'], SADDLE.inputs, undefined)).toMatchObject({
      keyColumn: 0,
      keyInput: 'OD',
      columns: [null, 'web_t'],
    });
  });

  it('imports through the kernel with the mapping (renamed and skipped columns)', () => {
    const csv = 'Shell OD (mm),Web thk,Remarks\n2000,10,a\n1000,8,b\n';
    const mapping = { keyColumn: 0, keyInput: 'OD', columns: [null, 'web_t', null], mode: 'step' as const };
    const r = importCsv(csv, 'saddle_dims', mapping);
    expect(r.ok && r.table).toEqual({
      name: 'saddle_dims',
      keyInput: 'OD',
      mode: 'step',
      rows: [
        { key: 1000, values: { web_t: 8 } },
        { key: 2000, values: { web_t: 10 } },
      ],
    });
  });
});

describe('saving', () => {
  it('bumps the patch version', () => {
    expect(bumpPatch('1.0.0')).toBe('1.0.1');
    expect(bumpPatch('2.3.9-beta.1')).toBe('2.3.10');
    expect(bumpPatch('x')).toBe('x.1');
  });

  it('the saved part has sorted rows, the new version and scope, and passes parsePart', () => {
    const shuffled = { ...TABLE, rows: [TABLE.rows[1]!, TABLE.rows[0]!] };
    const out = partWithTables(SADDLE, [shuffled], '1.0.1', 'project');
    expect(out).toMatchObject({ version: '1.0.1', scope: 'project' });
    expect(out.tables![0]!.rows.map((r) => r.key)).toEqual([1000, 2000]);
    expect(parsePart(out).ok).toBe(true);
    expect('tables' in partWithTables({ ...SADDLE, tables: [TABLE] }, [], '1.0.0', 'library')).toBe(false);
  });
});
