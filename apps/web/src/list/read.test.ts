// Reading a pasted equipment list (ADR-0140): the ways a datasheet or a client's list writes types, sizes, pressures,
// temperatures and weights.
import { describe, expect, it } from 'vitest';
import {
  guessLengthUnit,
  headerLength,
  headerMass,
  joinUnitRow,
  readKind,
  readLength,
  readMass,
  readPressure,
  readQty,
  readSize,
  readTemperature,
} from './read';

const value = (r: { ok: boolean; value?: unknown }) => (r.ok ? r.value : 'refused');

describe('type of equipment', () => {
  it.each([
    ['Horizontal drum', 'vessel-horizontal'],
    ['Vessel (Horizontal)', 'vessel-horizontal'],
    ['H', 'vessel-horizontal'],
    ['Column', 'vessel-vertical'],
    ['Vertical vessel', 'vessel-vertical'],
    ['Stripper', 'vessel-vertical'],
    ['Reactor', 'reactor'],
    ['AES', 'exchanger/AES'],
    ['S&T Exchanger BEU', 'exchanger/BEU'],
    ['Overhead condenser', 'exchanger'],
    ['Cone roof tank', 'tank'],
    ['Pump package', 'custom'],
    ['', null],
  ])('%s → %s', (text, kind) => expect(value(readKind(text))).toBe(kind));
  it('asks how a drum stands, and refuses what it does not know', () => {
    expect(readKind('Drum')).toEqual({
      ok: false,
      message: '"Drum": say whether it is vertical or horizontal',
    });
    expect(value(readKind('Bridge crane'))).toBe('refused');
  });
});

describe('units in a heading', () => {
  it.each([
    ['ID (mm)', 'mm'],
    ['TL-TL, m', 'm'],
    ['Length [ft]', 'ft'],
    ['Diameter in mm', 'mm'],
    ['Inside diameter', undefined],
    ['Dimension', undefined],
  ])('length: %s → %s', (h, u) => expect(headerLength(h)).toBe(u));
  it('weight', () => {
    expect(headerMass('Weight (kg)')).toBe('kg');
    expect(headerMass('Fab. wt, MT')).toBe('t');
    expect(headerMass('Weight')).toBeUndefined();
  });
  it('a second heading row with units only is joined to the first', () => {
    const grid = [
      ['Tag', 'ID', 'Design pressure'],
      ['', 'mm', 'kg/cm2(g)'],
      ['V-1', '2400', '7'],
    ];
    expect(joinUnitRow(grid)).toEqual([
      ['Tag', 'ID (mm)', 'Design pressure (kg/cm2(g))'],
      ['V-1', '2400', '7'],
    ]);
    const plain = [
      ['Tag', 'ID'],
      ['V-1', '2400'],
    ];
    expect(joinUnitRow(plain)).toBe(plain);
  });
});

describe('lengths, sizes and weights', () => {
  it('lengths in mm', () => {
    expect(value(readLength('2400', 'metric'))).toBe(2400);
    expect(value(readLength('2400 mm ID', 'metric'))).toBe(2400);
    expect(value(readLength('Ø2,400', 'metric'))).toBe(2400);
    expect(value(readLength('7.2', 'metric', 'm'))).toBeCloseTo(7200, 9);
    expect(value(readLength('8 ft', 'metric', 'mm'))).toBeCloseTo(2438.4, 9);
    expect(value(readLength('-', 'metric'))).toBeNull();
    expect(value(readLength('by vendor', 'metric'))).toBe('refused');
  });
  it('a metric column of small numbers is in metres', () => {
    expect(guessLengthUnit(['2.4', '', '18'], 'metric')).toBe('m');
    expect(guessLengthUnit(['2.4', '1800'], 'metric')).toBeUndefined();
    expect(guessLengthUnit(['94', '100'], 'imperial')).toBeUndefined();
  });
  it.each([
    ['2400 ID x 7200 TL-TL', 2400, 7200],
    ['2400 x 7200', 2400, 7200],
    ['7200 (T-T) × 2400 ID', 2400, 7200],
    ['ID 2400 / L 7200', 2400, 7200],
    ['2.4 m x 7.2 m', 2400, 7200],
    ['2.4 x 7.2', 2400, 7200],
    ['1200 mm ID X 24500 mm T/L-T/L', 1200, 24500],
  ])('size %s', (text, d, l) => {
    const r = value(readSize(text, 'metric')) as { d: number; l: number };
    expect(r.d).toBeCloseTo(d, 6);
    expect(r.l).toBeCloseTo(l, 6);
  });
  it('refuses a size with three numbers or one', () => {
    expect(value(readSize('1200/2400 x 18000 x 3000', 'metric'))).toBe('refused');
    expect(value(readSize('2400', 'metric'))).toBe('refused');
  });
  it('weights in kg', () => {
    expect(value(readMass('12,500', 'metric'))).toBe(12500);
    expect(value(readMass('12.5', 'metric', 't'))).toBe(12500);
    expect(value(readMass('12.5 MT', 'metric'))).toBe(12500);
  });
});

describe('design pressure', () => {
  const p = (text: string, header?: string, exchanger?: boolean) =>
    value(readPressure(text, 'bar', { header, exchanger }));
  it('one value in the unit of the cell, the heading or the list', () => {
    expect(p('3.5')).toEqual({ p: 0.35 });
    // 7 kg/cm² × 0.0980665 = 0.6864655 MPa
    expect(p('7', 'Design pressure (kg/cm²(g))')).toEqual({ p: 0.686466 });
    expect(p('7 kg/cm2g')).toEqual({ p: 0.686466 });
    // 150 psi × 0.00689476 = 1.034214
    expect(p('150 psig')).toEqual({ p: 1.034214 });
    // 4.5 bar absolute = 0.45 − 0.101325 = 0.348675 MPa gauge
    expect(p('4.5 bara')).toEqual({ p: 0.348675 });
  });
  it('vacuum, atmospheric and two sides', () => {
    expect(p('3.5 / FV')).toEqual({ p: 0.35, vacuum: true });
    expect(p('3.5 & F.V.')).toEqual({ p: 0.35, vacuum: true });
    expect(p('FULL VACUUM')).toEqual({ vacuum: true });
    expect(p('-1 / 3.5')).toEqual({ p: 0.35, vacuum: true });
    expect(p('ATM')).toEqual({ p: 0 });
    expect(p('Atmospheric')).toEqual({ p: 0 });
    expect(p('10 / 15', undefined, true)).toEqual({ p: 1, tube: 1.5 });
    expect(p('')).toEqual({});
  });
  it('refuses two pressures on a vessel, and words', () => {
    expect(p('10 / 15', undefined, false)).toBe('refused');
    expect(p('by process')).toBe('refused');
  });
});

describe('design temperature', () => {
  const T = (
    text: string,
    o: { header?: string; exchanger?: boolean } = {},
    units: 'metric' | 'imperial' = 'metric',
  ) => value(readTemperature(text, units, o));
  it('takes the highest, or shell and tube of an exchanger', () => {
    expect(T('250')).toEqual({ t: 250 });
    expect(T('250 / -29')).toEqual({ t: 250 });
    expect(T('-29/150 °C')).toEqual({ t: 150 });
    expect(T('200 / 250', { exchanger: true })).toEqual({ t: 200, tube: 250 });
    expect(T('150 / -29', { exchanger: true })).toEqual({ t: 150 });
    // (482 − 32)·5/9 = 250
    expect(T('482 °F')).toEqual({ t: 250 });
    expect(T('482', { header: 'Design temp (°F)' })).toEqual({ t: 250 });
    expect(T('482', {}, 'imperial')).toEqual({ t: 250 });
    expect(T('AMB')).toBe('refused');
  });
});

it('quantities', () => {
  expect(readQty('1+1')).toEqual({ ok: true, value: 2 });
  expect(readQty('1W + 1S')).toEqual({ ok: true, value: 2 });
  expect(readQty('2 Nos.')).toEqual({ ok: true, value: 2 });
  expect(readQty('0').ok).toBe(false);
});
