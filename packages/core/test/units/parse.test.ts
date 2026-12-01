import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROUNDING,
  QUANTITIES,
  display,
  parse,
  toDisplay,
  type UnitParseResult,
  type Quantity,
} from '../../src/index';

function value(r: UnitParseResult): number {
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.message}`);
  return r.value;
}

describe('parse — bare numbers take the display unit of the project', () => {
  it('reads metric values as stored', () => {
    expect(parse('1500', 'length', 'metric')).toEqual({ ok: true, value: 1500 });
    expect(value(parse('12.5', 'thickness', 'metric'))).toBe(12.5);
    expect(value(parse('7850', 'density', 'metric'))).toBe(7850);
  });

  it('reads summary masses in tonnes', () => {
    // 2 t × 1000 = 2000 kg
    expect(value(parse('2', 'summaryMass', 'metric'))).toBe(2000);
  });

  it('reads imperial values in the imperial display unit', () => {
    // 1500 in × 25.4 = 38 100 mm
    expect(value(parse('1500', 'length', 'imperial'))).toBe(38100);
    // 100 lb × 0.45359237 = 45.359237 kg
    expect(value(parse('100', 'itemMass', 'imperial'))).toBeCloseTo(45.359237, 12);
    // 2 sh tn × 907.18474 = 1814.36948 kg
    expect(value(parse('2', 'summaryMass', 'imperial'))).toBeCloseTo(1814.36948, 9);
    // 490 lb/ft³ × 16.01846337396 = 7849.047053 kg/m³
    expect(value(parse('490', 'density', 'imperial'))).toBeCloseTo(7849.047053, 5);
  });
});

describe('parse — number syntax', () => {
  it('accepts signs, the Unicode minus, leading dots and exponents', () => {
    expect(value(parse('-12', 'length', 'metric'))).toBe(-12);
    expect(value(parse('−12', 'length', 'metric'))).toBe(-12);
    expect(value(parse('+12', 'length', 'metric'))).toBe(12);
    expect(value(parse('.5', 'thickness', 'metric'))).toBe(0.5);
    expect(value(parse('12.', 'thickness', 'metric'))).toBe(12);
    expect(value(parse('1.5E+03', 'length', 'metric'))).toBe(1500);
    expect(value(parse('  42  ', 'length', 'metric'))).toBe(42);
  });

  it('accepts thousands separators only in groups of three', () => {
    expect(value(parse('1,500', 'length', 'metric'))).toBe(1500);
    expect(value(parse('1,234,567.5', 'totalMass', 'metric'))).toBe(1234567.5);
    expect(value(parse('1 500', 'length', 'metric'))).toBe(1500);
    expect(value(parse('1\u202f500', 'length', 'metric'))).toBe(1500);
  });

  it('rejects a decimal comma instead of guessing', () => {
    const r = parse('1,5', 'thickness', 'metric');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('syntax');
      expect(r.message).toMatch(/decimal point/);
    }
    expect(parse('12,34', 'thickness', 'metric').ok).toBe(false);
  });

  it('accepts fractions and mixed numbers', () => {
    // 3/8 in × 25.4 = 9.525 mm
    expect(value(parse('3/8', 'thickness', 'imperial'))).toBeCloseTo(9.525, 12);
    // 1 1/2 in = 1.5 × 25.4 = 38.1 mm
    expect(value(parse('1 1/2', 'thickness', 'imperial'))).toBeCloseTo(38.1, 12);
    expect(value(parse('1-1/2', 'thickness', 'imperial'))).toBeCloseTo(38.1, 12);
    // −1 1/4 in = −1.25 × 25.4 = −31.75 mm (sign applies to the whole mixed number)
    expect(value(parse('-1 1/4', 'length', 'imperial'))).toBeCloseTo(-31.75, 12);
    // 1,250 1/2 in = 1250.5 × 25.4 = 31 762.7 mm
    expect(value(parse('1,250 1/2', 'length', 'imperial'))).toBeCloseTo(31762.7, 9);
  });

  it('rejects malformed input with a code, never throwing', () => {
    expect(parse('', 'length', 'metric')).toMatchObject({ ok: false, code: 'empty' });
    expect(parse('   ', 'length', 'metric')).toMatchObject({ ok: false, code: 'empty' });
    expect(parse('abc', 'length', 'metric')).toMatchObject({ ok: false, code: 'syntax' });
    expect(parse('1/0', 'length', 'imperial')).toMatchObject({ ok: false, code: 'syntax' });
    expect(parse('1..2', 'length', 'metric')).toMatchObject({ ok: false, code: 'syntax' });
    expect(parse('--1', 'length', 'metric')).toMatchObject({ ok: false, code: 'syntax' });
    expect(parse('Infinity', 'length', 'metric')).toMatchObject({ ok: false, code: 'syntax' });
    expect(parse('1e999', 'length', 'metric')).toMatchObject({ ok: false, code: 'syntax' });
  });
});

describe('parse — explicit units win over the project system', () => {
  it('converts lengths', () => {
    // 59 in × 25.4 = 1498.6 mm, typed into a metric project
    expect(value(parse('59 in', 'length', 'metric'))).toBeCloseTo(1498.6, 12);
    expect(value(parse('59"', 'length', 'metric'))).toBeCloseTo(1498.6, 12);
    // 25 mm typed into an imperial project stays 25 mm
    expect(value(parse('25 mm', 'thickness', 'imperial'))).toBe(25);
    expect(value(parse('25MM', 'thickness', 'imperial'))).toBe(25);
    // 1.5 m = 1500 mm ; 2.5 cm = 25 mm ; 5 ft = 5 × 304.8 = 1524 mm
    expect(value(parse('1.5 m', 'length', 'metric'))).toBe(1500);
    expect(value(parse('2.5 cm', 'length', 'metric'))).toBe(25);
    expect(value(parse('5 ft', 'length', 'metric'))).toBeCloseTo(1524, 12);
  });

  it('reads feet and inches', () => {
    // 12 ft 6 1/2 in = 144 + 6.5 = 150.5 in × 25.4 = 3822.7 mm
    for (const text of [`12' 6 1/2"`, `12'-6 1/2"`, `12'6-1/2"`, '12 ft 6.5 in', '12′ 6 1/2″']) {
      expect(value(parse(text, 'length', 'imperial'))).toBeCloseTo(3822.7, 9);
    }
    // 5' = 1524 mm ; 5' 0" = 1524 mm
    expect(value(parse(`5'`, 'length', 'metric'))).toBeCloseTo(1524, 12);
    expect(value(parse(`5' 0"`, 'length', 'metric'))).toBeCloseTo(1524, 12);
    // −2' 3" = −27 in = −685.8 mm
    expect(value(parse(`-2' 3"`, 'length', 'imperial'))).toBeCloseTo(-685.8, 9);
  });

  it('converts areas, volumes, densities and mass rates', () => {
    // 10 ft² × 0.09290304 = 0.9290304 m²
    expect(value(parse('10 ft²', 'area', 'metric'))).toBeCloseTo(0.9290304, 12);
    expect(value(parse('10 sq ft', 'area', 'metric'))).toBeCloseTo(0.9290304, 12);
    expect(value(parse('10 ft2', 'area', 'metric'))).toBeCloseTo(0.9290304, 12);
    // 2 m² in an imperial project stays 2 m²
    expect(value(parse('2 m2', 'area', 'imperial'))).toBe(2);
    // 1 L = 0.001 m³ ; 100 ft³ × 0.028316846592 = 2.8316846592 m³
    expect(value(parse('1 L', 'volume', 'metric'))).toBeCloseTo(0.001, 15);
    expect(value(parse('100 ft³', 'volume', 'metric'))).toBeCloseTo(2.8316846592, 12);
    // 490 pcf × 16.01846337396 = 7849.047053 kg/m³ ; 7.85 g/cm³ × 1000 = 7850 kg/m³
    expect(value(parse('490 pcf', 'density', 'metric'))).toBeCloseTo(7849.047053, 5);
    expect(value(parse('490 lb/ft3', 'density', 'metric'))).toBeCloseTo(7849.047053, 5);
    expect(value(parse('7.85 g/cm3', 'density', 'imperial'))).toBeCloseTo(7850, 9);
    expect(value(parse('7850 kg/m³', 'density', 'imperial'))).toBe(7850);
    // 19 lb/ft × 1.48816394357 = 28.27511 kg/m ; 10 psf × 4.882427636 = 48.82428 kg/m²
    expect(value(parse('19 lb/ft', 'linearMass', 'metric'))).toBeCloseTo(28.27511, 5);
    expect(value(parse('10 psf', 'arealMass', 'metric'))).toBeCloseTo(48.82428, 5);
  });

  it('converts masses', () => {
    // 2 t = 2000 kg in any mass quantity
    expect(value(parse('2 t', 'itemMass', 'metric'))).toBe(2000);
    expect(value(parse('2 tonnes', 'totalMass', 'imperial'))).toBe(2000);
    // 100 lbs × 0.45359237 = 45.359237 kg ; 1 short ton = 907.18474 kg
    expect(value(parse('100 lbs', 'itemMass', 'metric'))).toBeCloseTo(45.359237, 12);
    expect(value(parse('1 sh tn', 'summaryMass', 'metric'))).toBeCloseTo(907.18474, 9);
    expect(value(parse('1 short ton', 'summaryMass', 'metric'))).toBeCloseTo(907.18474, 9);
    // 500 kg typed into a summary (tonne) field is still 500 kg
    expect(value(parse('500 kg', 'summaryMass', 'metric'))).toBe(500);
  });

  it('rejects ambiguous units rather than guessing', () => {
    // "ton" could be metric (1000 kg), short (907.18 kg) or long (1016.05 kg)
    expect(parse('1 ton', 'itemMass', 'metric')).toMatchObject({ ok: false, code: 'ambiguous-unit' });
    expect(parse('3 tons', 'totalMass', 'imperial')).toMatchObject({ ok: false, code: 'ambiguous-unit' });
    // US and imperial gallons differ by 20 %
    expect(parse('10 gal', 'volume', 'metric')).toMatchObject({ ok: false, code: 'ambiguous-unit' });
  });

  it('rejects units of the wrong dimension or unknown units', () => {
    const r = parse('5 kg', 'length', 'metric');
    expect(r).toMatchObject({ ok: false, code: 'unit' });
    if (!r.ok) expect(r.message).toMatch(/mass/);
    expect(parse('5 mm', 'itemMass', 'metric')).toMatchObject({ ok: false, code: 'unit' });
    expect(parse('5 furlongs', 'length', 'metric')).toMatchObject({ ok: false, code: 'unit' });
    // feet-inches only make sense for lengths
    expect(parse(`5' 3"`, 'itemMass', 'metric').ok).toBe(false);
  });
});

describe('parse ∘ display round trip', () => {
  // Hand reasoning: display rounds to the nearest step s in the display unit, so re-parsing the
  // text lands within s/2 of the original value expressed in the display unit.
  const samples = [0, 0.37, 9.525, 12, 38, 1234.4, 1500, 3822.7, 7850, 12345.678, 98765.4321];
  const options = [{}, { thousands: ',' }, { thousands: ' ' }, { fractions: false }];

  it.each(QUANTITIES.flatMap((q) => (['metric', 'imperial'] as const).map((s) => [q, s] as const)))(
    '%s / %s',
    (q: Quantity, system) => {
      const step = DEFAULT_ROUNDING[q][system];
      for (const x of samples) {
        for (const opts of options) {
          const shown = display(x, q, system, opts);
          const back = parse(shown.text, q, system);
          expect(back.ok, `${q} ${system} ${x} → "${shown.text}"`).toBe(true);
          const err = Math.abs(toDisplay(value(back), q, system) - toDisplay(x, q, system));
          expect(err).toBeLessThanOrEqual(step / 2 + 1e-9);
        }
      }
    },
  );
});
