// Sizes from a table on the custom part sheet (ADR-0145): rows read "up to", and the kernel weighs the row that serves
// the vessel.
import { createEvaluationContext, evaluatePart, type BindingValues, type Part } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { createProject } from '../store/defaults';
import { addPiece, addSize, emptyPart, problemOf, removeSize, setSize, usersOf } from './sheet';
import {
  addTable,
  columnsOf,
  dropTable,
  fromTables,
  keyChoices,
  nextRow,
  rowsOfTable,
  setTable,
  withColumn,
  withKey,
  withRows,
} from './sizeTable';

const { env } = await loadBaseEnvironment();
const doc = createProject({ newId: () => crypto.randomUUID(), now: '2026-12-28T00:00:00.000Z', name: 'P' });
const ctx = createEvaluationContext(doc, env);
const B: BindingValues = { 'shell.ID': 2400, 'shell.OD': 2432, 'shell.t': 16, 'body.length': 12000 };
const at = (part: Part, bindings = B) => evaluatePart(ctx, part, { qty: 1 }, { bindings });
const nowOf =
  (part: Part, bindings = B) =>
  (name: string) =>
    at(part, bindings).expansion.inputs.find((i) => i.name === name)?.value;

/** A square plate, side `Side` and thickness `Plate`. */
function plate(category: Part['category'] = 'welded-external'): Part {
  let p: Part = { ...emptyPart('own.p', 'metric'), category };
  p = addSize(p, 'Side', 'mm', 500, B);
  p = addSize(p, 'Plate', 'mm', 10, B);
  return addPiece(
    p,
    { id: 'p1', kind: 'plate-rect', params: { w: 'Side', h: 'Side', t: 'Plate' }, qty: 1 },
    B,
  );
}

describe('a new table', () => {
  const p = addTable(plate(), B, nowOf(plate()));
  const table = p.tables![0]!;
  it('is picked by the outside diameter and starts with the sizes as they are', () => {
    expect(problemOf(p)).toBeUndefined();
    expect(p.inputs.find((i) => i.name === 'Shell_OD')?.binding).toBe('shell.OD');
    expect(rowsOfTable(table)).toEqual([{ id: 'k0', limit: 2500, values: { Side: 500, Plate: 10 } }]);
    expect(at(p).finishedKg).toBeCloseTo(at(plate()).finishedKg, 9);
  });
  it('of a part welded inside goes by the inside diameter', () => {
    const inside = plate('welded-internal');
    const t = addTable(inside, B, nowOf(inside));
    expect(t.inputs.find((i) => i.name === t.tables![0]!.keyInput)?.binding).toBe('shell.ID');
    expect(rowsOfTable(t.tables![0]!)[0]!.limit).toBe(2400);
  });
  it('is what the sizes come from', () => {
    expect([...fromTables(p)]).toEqual(['Side', 'Plate']);
    expect(usersOf(p, 'Side').at(-1)).toBe('the table of sizes');
    expect(keyChoices(p, B, false).map((c) => c.label)).not.toContain('Side');
  });
  it('taken out again leaves the sizes of this vessel', () => {
    const wide = setTable(
      p,
      table.name,
      withRows(table, [{ id: 'a', limit: 3000, values: { Side: 700, Plate: 20 } }])!,
      B,
    );
    const back = dropTable(wide, table.name, nowOf(wide), B);
    expect(back.tables).toBeUndefined();
    expect(back.inputs.map((i) => [i.name, i.default])).toEqual([
      ['Side', 700],
      ['Plate', 20],
    ]);
    expect(at(back).finishedKg).toBeCloseTo(at(wide).finishedKg, 9);
  });
  it('is not offered when the part has no size of its own', () => {
    const bare = removeSize(removeSize(emptyPart('x', 'metric'), 'Side', B), 'Plate', B);
    expect(addTable(bare, B, nowOf(bare))).toBe(bare);
  });
});

describe('rows', () => {
  const p = addTable(plate(), B, nowOf(plate()));
  const table = p.tables![0]!;
  const three = withRows(table, [
    { id: 'c', limit: null, values: { Side: 900, Plate: 20 } },
    { id: 'a', limit: 1000, values: { Side: 300, Plate: 10 } },
    { id: 'b', limit: 2500, values: { Side: 600, Plate: 16 } },
  ])!;
  // 600 × 600 × 16 × 7.85e-6 = 45.216 kg; 900 × 900 × 20 × 7.85e-6 = 127.17 kg; 300 × 300 × 10 × 7.85e-6 = 7.065 kg
  it.each([
    [1000, 7.065],
    [1000.5, 45.216],
    [2500, 45.216],
    [2600, 127.17],
    [9000, 127.17],
  ])('a vessel of OD %d takes the row up to its size: %d kg', (od, kg) => {
    const e = at(setTable(p, table.name, three, B), { ...B, 'shell.OD': od });
    expect(e.finishedKg).toBeCloseTo(kg, 3);
    expect(e.diagnostics).toEqual([]);
  });
  it('are put in order of size, and stay as they were when read again', () => {
    expect(rowsOfTable(three).map((r) => r.limit)).toEqual([1000, 2500, null]);
    expect(withRows(three, rowsOfTable(three))).toEqual(three);
  });
  it('two of the same size, or none, are refused', () => {
    const r = rowsOfTable(three);
    expect(withRows(three, [r[0]!, { ...r[1]!, limit: 1000 }])).toBeUndefined();
    expect(withRows(three, [])).toBeUndefined();
  });
  it('a limit read from an older table keeps its exact place until it is typed', () => {
    const old = {
      ...table,
      upTo: undefined,
      rows: [
        { key: 200, values: { Side: 1 } },
        { key: 1219.2, values: { Side: 2 } },
      ],
    };
    const rows = rowsOfTable(old);
    expect(rows[0]!.limit).toBe(1219.2);
    expect(withRows(old, rows)!.rows.map((r) => r.key)).toEqual([200, 1219.2]);
  });
  it('a further row is a step larger', () => {
    expect(nextRow(withRows(three, rowsOfTable(three).slice(0, 2))!)).toMatchObject({
      limit: 4000,
      values: { Side: 600 },
    });
  });
  it('a size can be taken out of the table and put back', () => {
    const less = withColumn(three, 'Plate', undefined);
    expect(columnsOf(less)).toEqual(['Side']);
    expect(columnsOf(withColumn(less, 'Plate', 12))).toEqual(['Side', 'Plate']);
  });
});

describe('picked by another size', () => {
  it('a number of something is matched exactly, without a row for the rest', () => {
    let p = addSize(plate(), 'Class', 'none', 150, B);
    p = addTable(p, B, nowOf(p));
    const table = withColumn(p.tables![0]!, 'Class', undefined);
    const by = withKey(
      p,
      { ...table, upTo: undefined, rows: [...table.rows, { key: 2500.001, values: { Side: 1 } }] },
      'Class',
      150,
    );
    expect(by.mode).toBe('exact');
    expect(by.rows.map((r) => r.key)).toEqual([2500]);
    // One row that served everything becomes the row of the size as it is now.
    expect(withKey(p, { ...table, upTo: undefined }, 'Class', 150).rows.map((r) => r.key)).toEqual([150]);
    const q = setTable(p, table.name, { ...by, rows: [{ key: 150, values: { Side: 400, Plate: 10 } }] }, B);
    // 400 × 400 × 10 × 7.85e-6 = 12.56 kg
    expect(at(q).finishedKg).toBeCloseTo(12.56, 3);
    expect(at(setSize(q, 'Class', 300, B)).diagnostics.map((d) => d.code)).toContain('part.table-no-match');
  });
});
