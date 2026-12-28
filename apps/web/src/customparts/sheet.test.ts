// The custom part sheet as data: typing in boxes, sizes of the vessel and named sizes, copying and removing pieces, and
// the four examples against hand calculations.
import {
  createEvaluationContext,
  evaluatePart,
  parsePart,
  type BindingValues,
  type Part,
} from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { createProject } from '../store/defaults';
import { EXAMPLES, withExample } from './examples';
import {
  addPart,
  addPiece,
  addSize,
  duplicatePiece,
  emptyPart,
  innerIds,
  insertName,
  massText,
  missingSizes,
  namedSizes,
  numberText,
  ownSizes,
  problemOf,
  readText,
  removePiece,
  removeSize,
  renameSize,
  replacePiece,
  rowsOf,
  setSize,
  sizeNameProblem,
  startPiece,
  textOf,
  usersOf,
  withSize,
} from './sheet';

const { env } = await loadBaseEnvironment();
const doc = createProject({ newId: () => crypto.randomUUID(), now: '2026-12-28T00:00:00.000Z', name: 'P' });
const ctx = createEvaluationContext(doc, env);
const B: BindingValues = { 'shell.ID': 2400, 'shell.OD': 2432, 'shell.t': 16, 'body.length': 12000 };
const kg = (part: Part, bindings = B) => {
  const e = evaluatePart(ctx, part, { qty: 1 }, { bindings });
  expect(e.diagnostics.map((d) => d.message)).toEqual([]);
  return e.finishedKg;
};
const EMPTY = emptyPart('own.t', 'metric');

describe('typing in a box', () => {
  const names = namedSizes(EMPTY, B);
  const read = (text: string, part = EMPTY) => readText(text, 'length', part, names);
  it('takes numbers, numbers with a unit and formulas over the names shown', () => {
    expect(read('1200')).toEqual({ ok: true, value: 1200 });
    expect(read('12,5')).toEqual({ ok: true, value: 12.5 });
    expect(read('2 in')).toEqual({ ok: true, value: 50.8 });
    expect(read('=Shell ID - 60')).toEqual({ ok: true, value: 'Shell_ID - 60' });
    expect(read('shell id - 60')).toEqual({ ok: true, value: 'Shell_ID - 60' });
    expect(textOf('Shell_ID - 60', 'length', EMPTY, names)).toBe('=Shell ID - 60');
  });
  it('says what is wrong in plain words', () => {
    expect(read('')).toMatchObject({ ok: false, message: 'Enter a size.' });
    expect(read('=')).toMatchObject({ ok: false, message: 'The formula is not finished.' });
    expect(read('=Shell ID -')).toMatchObject({ ok: false, message: 'The formula is not finished.' });
    expect(read('=Shel ID')).toMatchObject({ ok: false, message: 'There is no size called “Shel ID”.' });
    expect(read('-5')).toMatchObject({ ok: false });
    expect(readText('-12', 'count', EMPTY, names, { negative: true })).toEqual({ ok: true, value: -12 });
  });
  it('works in inches in a part made in inches', () => {
    const inch = emptyPart('own.i', 'imperial');
    expect(read('10', inch)).toEqual({ ok: true, value: 254 });
    expect(textOf(254, 'length', inch, names)).toBe('10');
    expect(numberText(9.525, 'length', 'imperial')).toBe('0.375');
  });
  it('puts a tapped size where the caret is, or in place of a plain number', () => {
    expect(insertName('1000', 'Shell ID').text).toBe('=Shell ID');
    expect(insertName('=Shell ID -', 'Shell thickness').text).toBe('=Shell ID - Shell thickness');
    expect(insertName('=2*', 'Shell ID').text).toBe('=2* Shell ID');
    expect(insertName('=Shell OD', 'Shell ID').text).toBe('=Shell ID');
    // A box just entered has all its text selected; a selected name is swapped.
    expect(insertName('=Shell ID - 10', 'Shell OD', 0, 14).text).toBe('=Shell OD');
    expect(insertName('=Shell ID - 10', 'Shell OD', 1, 9).text).toBe('=Shell OD - 10');
  });
});

describe('pieces and sizes', () => {
  const disc = startPiece(EMPTY, 'disc', B, '');
  const row = (part: Part, i = 0) => {
    const r = rowsOf(part)[i]!;
    if (r.type !== 'shape') throw new Error(r.type);
    return r;
  };
  it('keeps the vessel sizes a formula uses, and only those', () => {
    let part = addPiece(EMPTY, disc, B);
    expect(part.inputs).toEqual([]);
    part = replacePiece(part, disc.id, withSize(row(part), 'd', 'Shell_ID - 60'), B);
    expect(part.inputs).toEqual([
      { name: 'Shell_ID', label: 'Shell ID', unit: 'mm', default: 2400, binding: 'shell.ID' },
    ]);
    expect(ownSizes(part)).toEqual([]);
    expect(parsePart(part).ok).toBe(true);
    part = replacePiece(part, disc.id, withSize(row(part), 'd', 500), B);
    expect(part.inputs).toEqual([]);
  });
  it('copies and removes a piece', () => {
    let part = addPiece(addPiece(EMPTY, disc, B), startPiece(addPiece(EMPTY, disc, B), 'plate', B, ''), B);
    part = duplicatePiece(part, disc.id);
    expect(part.primitives.map((p) => p.id)).toEqual(['disc1', 'disc2', 'plate1']);
    expect(removePiece(part, 'disc1', B).primitives.map((p) => p.id)).toEqual(['disc2', 'plate1']);
  });
  it('names sizes, keeps formulas when one is renamed, and says who uses it', () => {
    let part = addSize(EMPTY, 'Riser OD', 'mm', 212, B);
    part = addPiece(part, { ...disc, params: { d: 'Riser_OD', t: 6 }, note: 'Holes' }, B);
    part = renameSize(part, 'Riser_OD', 'Chimney OD');
    expect(textOf('Riser_OD', 'length', part, namedSizes(part, B))).toBe('=Chimney OD');
    expect(usersOf(part, 'Riser_OD')).toEqual(['Holes']);
    // π/4 · 212² · 6 · 7850e-9 = 1.6626 kg.
    expect(kg(part)).toBeCloseTo((Math.PI / 4) * 212 ** 2 * 6 * 7850e-9, 9);
    expect(sizeNameProblem(part, 'chimney od')).toBe('customPart.error.nameTaken');
    expect(sizeNameProblem(part, 'Shell ID')).toBe('customPart.error.nameTaken');
    expect(sizeNameProblem(part, '2nd')).toBe('customPart.error.name');
    expect(sizeNameProblem(part, 'Pitch')).toBeUndefined();
    expect(removeSize(EMPTY, 'x', B)).toEqual(EMPTY);
  });
  it('gives names the calculation cannot take a stored name of their own', () => {
    const part = addSize(addSize(EMPTY, 'Max', 'mm', 1, B), 'Ø', 'mm', 1, B);
    expect(sizeNameProblem(EMPTY, 'Länge')).toBeUndefined();
    expect(new Set(part.inputs.map((i) => i.name)).size).toBe(2);
    expect(parsePart(addPiece(part, disc, B)).ok).toBe(true);
  });
  it('refuses two sizes that need each other', () => {
    let part = addSize(addSize(EMPTY, 'A', 'mm', 1, B), 'C', 'mm', 'A + 1', B);
    expect(problemOf(part)).toBeUndefined();
    part = setSize(part, 'A', 'C + 1', B);
    expect(problemOf(part)).toBe('These sizes need each other, so neither can be worked out.');
  });
  it('puts a part inside a part and knows what is inside', () => {
    const inner = { ...addPiece(EMPTY, disc, B), id: 'own.inner', name: 'Lug' };
    const outer = addPart({ ...EMPTY, id: 'own.outer' }, inner);
    expect(rowsOf(outer)[0]).toMatchObject({ type: 'part', piece: { note: 'Lug', qty: 1 } });
    expect([...innerIds(outer)]).toEqual(['own.inner']);
    expect(kg(duplicatePiece(outer, 'part1'))).toBeCloseTo(2 * kg(inner), 9);
  });
});

describe('examples', () => {
  const make = (key: (typeof EXAMPLES)[number]) => withExample(EMPTY, key, B);
  const steel = (mm3: number) => mm3 * 7850e-9;
  const perM = (name: string) =>
    Number(
      [...env.datasets!.datasets.get('section.is')!.rows.values()].find((r) => r.key === name)!.values[
        'kgPerM'
      ],
    );

  it('chimney tray matches its hand calculation', () => {
    // Shell 2400 ID. Deck ø2340 × 6 = 202.555; 12 holes ø200 × 6 = −17.756; 12 risers 212 OD × 6 × 350 = 128.023;
    // ring 2400/2250 × 12 = 51.604; 2 beams of 2.2 m.
    const hand =
      steel((Math.PI / 4) * 2340 ** 2 * 6) -
      12 * steel((Math.PI / 4) * 200 ** 2 * 6) +
      12 * steel(Math.PI * 206 * 6 * 350) +
      steel((Math.PI / 4) * (2400 ** 2 - 2250 ** 2) * 12) +
      2 * 2.2 * perM('ISMC 200');
    expect(hand - 2 * 2.2 * perM('ISMC 200')).toBeCloseTo(202.555 - 17.756 + 128.023 + 51.604, 2);
    expect(kg(make('chimney-tray'))).toBeCloseTo(hand, 6);
  });
  it('vortex breaker is one pipe and two plates', () => {
    // Two plates 400 × 200 × 10 = 12.56 kg; a 200 mm piece of 4" schedule 40 (114.3 × 6.02).
    const hand = 2 * steel(400 * 200 * 10) + steel(Math.PI * (114.3 - 6.02) * 6.02 * 200);
    expect(kg(make('vortex-breaker'))).toBeCloseTo(hand, 2);
  });
  it('packing support ring is a ring and two channels', () => {
    const hand = steel((Math.PI / 4) * (2400 ** 2 - 2300 ** 2) * 12) + 2 * 2.3 * perM('ISMC 150');
    expect(kg(make('packing-support'))).toBeCloseTo(hand, 6);
  });
  it('internal dome in a 4000 shell is the 906 kg of the plan', () => {
    const w = kg(make('internal-dome'), { 'shell.ID': 4000 });
    expect(Math.abs(w / 905.7 - 1)).toBeLessThan(0.002);
  });
  it('every example also works in inches with round sizes and American sections', () => {
    for (const key of EXAMPLES) {
      const part = withExample(emptyPart('own.i', 'imperial'), key, B);
      expect(kg(part)).toBeGreaterThan(0);
    }
    const tray = withExample(emptyPart('own.i', 'imperial'), 'chimney-tray', B);
    expect(textOf(tray.primitives[0]!.params['d'] as string, 'length', tray, namedSizes(tray, B))).toBe(
      '=Shell ID - 2.25',
    );
  });
});

describe('massText', () => {
  it('shows tenths below 100 and whole numbers above, in the units of the part', () => {
    expect(massText(2.355, 'metric')).toBe('2.4 kg');
    expect(massText(-17.76, 'metric')).toBe('-17.8 kg');
    expect(massText(1965.2, 'metric')).toBe('1,965 kg');
    // 10 kg = 22.05 lb.
    expect(massText(10, 'imperial')).toBe('22.0 lb');
    expect(massText(-0.001, 'metric')).toBe('0.0 kg');
  });

  it('names the height of a tank, and lists what the equipment does not have', () => {
    const tank = namedSizes(EMPTY, B, true);
    expect(tank.map((n) => n.label)).toContain('Shell height');
    expect(tank.map((n) => n.label)).not.toContain('TL to TL');
    const r = readText('=shell height / 2', 'length', EMPTY, tank);
    expect(r).toMatchObject({ value: expect.stringContaining('TL_to_TL') });
    const tray = withExample(EMPTY, 'chimney-tray', B);
    expect(missingSizes(tray, B)).toEqual([]);
    // A sphere gives no shell sizes: the ones the part uses are typed.
    expect(missingSizes(tray, {}).map((i) => i.label)).toEqual(['Shell ID']);
  });
});
