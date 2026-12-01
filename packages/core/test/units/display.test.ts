import { describe, expect, it } from 'vitest';
import { display } from '../../src/index';

describe('display — metric', () => {
  it('rounds item masses to 1 kg', () => {
    // 1234.4 → 1234 ; 1234.5 → 1235 (half away from zero)
    expect(display(1234.4, 'itemMass', 'metric')).toEqual({ value: 1234, text: '1234', unit: 'kg' });
    expect(display(1234.5, 'itemMass', 'metric').text).toBe('1235');
  });

  it('rounds totals to 10 kg', () => {
    // 12 345 / 10 = 1234.5 → 1235 → 12 350
    expect(display(12345, 'totalMass', 'metric')).toEqual({ value: 12350, text: '12350', unit: 'kg' });
  });

  it('shows summaries in tonnes to 2 decimals', () => {
    // 12 345 kg = 12.345 t → 12.35 t
    expect(display(12345, 'summaryMass', 'metric')).toEqual({ value: 12.35, text: '12.35', unit: 't' });
    // 800 kg = 0.8 t → "0.80" (fixed decimals so columns line up)
    expect(display(800, 'summaryMass', 'metric').text).toBe('0.80');
  });

  it('shows thickness to 0.1 mm with a fixed decimal', () => {
    // 12 mm → "12.0" ; 9.525 mm → 95.25 steps → 95 → 9.5 (95.25 is not a half)
    expect(display(12, 'thickness', 'metric')).toEqual({ value: 12, text: '12.0', unit: 'mm' });
    expect(display(9.525, 'thickness', 'metric').text).toBe('9.5');
  });

  it('shows lengths, areas, volumes and densities with their default steps', () => {
    // 1499.6 mm → 1500 ; 12.3456 m² → 12.35 ; 1.23456 m³ → 1.235 ; 7849.6 kg/m³ → 7850
    expect(display(1499.6, 'length', 'metric').text).toBe('1500');
    expect(display(12.3456, 'area', 'metric')).toEqual({ value: 12.35, text: '12.35', unit: 'm²' });
    expect(display(1.23456, 'volume', 'metric').text).toBe('1.235');
    expect(display(7849.6, 'density', 'metric').text).toBe('7850');
    // 28.264 kg/m → 28.26 ; 52.46 kg/m² → 52.5
    expect(display(28.264, 'linearMass', 'metric').text).toBe('28.26');
    expect(display(52.46, 'arealMass', 'metric').text).toBe('52.5');
  });

  it('applies the settings rounding table', () => {
    // 1232 / 5 = 246.4 → 246 → 1230
    const rounding = { itemMass: { metric: 5, imperial: 10 } };
    expect(display(1232, 'itemMass', 'metric', { rounding }).text).toBe('1230');
  });

  it('groups thousands when asked', () => {
    // 1 234 567 kg → totals step 10 → 1 234 570
    expect(display(1234567, 'totalMass', 'metric', { thousands: ',' }).text).toBe('1,234,570');
    expect(display(1234567, 'totalMass', 'metric', { thousands: ' ' }).text).toBe('1 234 570');
    // grouping leaves the decimals alone: 12 345.678 m² → 12 345.68
    expect(display(12345.678, 'area', 'metric', { thousands: ',' }).text).toBe('12,345.68');
    expect(display(-1234, 'itemMass', 'metric', { thousands: ',' }).text).toBe('-1,234');
    expect(display(999, 'itemMass', 'metric', { thousands: ',' }).text).toBe('999');
  });

  it('prints zero for values that round to zero, never "-0"', () => {
    expect(display(-0.4, 'itemMass', 'metric')).toEqual({ value: 0, text: '0', unit: 'kg' });
    expect(display(-0.004, 'summaryMass', 'metric').text).toBe('0.00');
  });

  it('prints a dash for values that are not numbers', () => {
    const r = display(Number.NaN, 'itemMass', 'metric');
    expect(r.text).toBe('—');
    expect(r.value).toBeNaN();
    expect(r.unit).toBe('kg');
    expect(display(Number.POSITIVE_INFINITY, 'itemMass', 'metric').text).toBe('—');
  });
});

describe('display — imperial', () => {
  it('shows thickness as sixteenths of an inch, in fractions by default', () => {
    // 12 mm / 25.4 = 0.47244 in; / 0.0625 = 7.559 → 8 → 8/16 = 1/2
    expect(display(12, 'thickness', 'imperial')).toEqual({ value: 0.5, text: '1/2', unit: 'in' });
    // 10 mm / 25.4 = 0.393701 in; / 0.0625 = 6.299 → 6 → 6/16 = 3/8
    expect(display(10, 'thickness', 'imperial').text).toBe('3/8');
    // 38 mm / 25.4 = 1.496063 in; / 0.0625 = 23.937 → 24 → 24/16 = 1 1/2
    expect(display(38, 'thickness', 'imperial').text).toBe('1 1/2');
    // 25.4 mm → exactly 1 in → "1"
    expect(display(25.4, 'thickness', 'imperial').text).toBe('1');
    // 0.5 mm / 25.4 = 0.019685 in; / 0.0625 = 0.315 → 0 → "0"
    expect(display(0.5, 'thickness', 'imperial').text).toBe('0');
  });

  it('shows lengths in eighths of an inch', () => {
    // 1500 mm / 25.4 = 59.055118 in; / 0.125 = 472.44 → 472 → 59 exactly
    expect(display(1500, 'length', 'imperial')).toEqual({ value: 59, text: '59', unit: 'in' });
    // 3822.7 mm / 25.4 = 150.5 in → 1204 eighths → 150 4/8 = 150 1/2
    expect(display(3822.7, 'length', 'imperial').text).toBe('150 1/2');
    // 2000 mm / 25.4 = 78.740157 in; / 0.125 = 629.92 → 630 → 78.75 = 78 3/4
    expect(display(2000, 'length', 'imperial').text).toBe('78 3/4');
    // negative: −9.525 mm = −0.375 in = −3/8
    expect(display(-9.525, 'length', 'imperial').text).toBe('-3/8');
  });

  it('switches to decimal inches when fractions are turned off', () => {
    // 0.5 in with step 0.0625 → 4 decimals
    expect(display(12, 'thickness', 'imperial', { fractions: false }).text).toBe('0.5000');
    // 59 in with step 0.125 → 3 decimals
    expect(display(1500, 'length', 'imperial', { fractions: false }).text).toBe('59.000');
  });

  it('groups the whole inches of a fraction', () => {
    // 31 750 mm / 25.4 = 1250 in; 31 762.7 mm = 1250.5 in → "1,250 1/2"
    expect(display(31762.7, 'length', 'imperial', { thousands: ',' }).text).toBe('1,250 1/2');
  });

  it('falls back to decimals when the step is not a binary fraction', () => {
    // step 0.1 in: 12 mm = 0.47244 in → 0.5 → "0.5" even with fractions requested
    const rounding = { thickness: { metric: 0.1, imperial: 0.1 } };
    expect(display(12, 'thickness', 'imperial', { rounding, fractions: true }).text).toBe('0.5');
  });

  it('shows masses in pounds and summaries in short tons', () => {
    // 1000 kg / 0.45359237 = 2204.62 lb → 2205
    expect(display(1000, 'itemMass', 'imperial')).toEqual({ value: 2205, text: '2205', unit: 'lb' });
    // totals step 10 lb: 2204.62 → 220.462 → 220 → 2200
    expect(display(1000, 'totalMass', 'imperial').text).toBe('2200');
    // 1000 kg / 907.18474 = 1.102311 sh tn → 1.10
    expect(display(1000, 'summaryMass', 'imperial')).toEqual({ value: 1.1, text: '1.10', unit: 'sh tn' });
  });

  it('shows areas, volumes, densities and mass rates', () => {
    // 10 m² = 107.6391 ft² → step 0.1 → 107.6
    expect(display(10, 'area', 'imperial')).toEqual({ value: 107.6, text: '107.6', unit: 'ft²' });
    // 1 m³ = 35.31467 ft³ → step 0.01 → 35.31
    expect(display(1, 'volume', 'imperial').text).toBe('35.31');
    // 7850 kg/m³ = 490.0595 lb/ft³ → step 0.1 → 490.1
    expect(display(7850, 'density', 'imperial')).toEqual({ value: 490.1, text: '490.1', unit: 'lb/ft³' });
    // 28.26 kg/m = 18.98985 lb/ft → 18.99 ; 50 kg/m² = 10.24081 lb/ft² → 10.24
    expect(display(28.26, 'linearMass', 'imperial').text).toBe('18.99');
    expect(display(50, 'arealMass', 'imperial').text).toBe('10.24');
  });

  it('never applies fractions to non-length quantities by default', () => {
    // 1 lb step is an integer: plain "2205"; 0.01 sh tn is decimal
    expect(display(1000, 'itemMass', 'imperial').text).toBe('2205');
  });
});

describe('display — determinism', () => {
  it('returns equal results for equal inputs', () => {
    const a = display(3822.7, 'length', 'imperial', { thousands: ',' });
    const b = display(3822.7, 'length', 'imperial', { thousands: ',' });
    expect(a).toEqual(b);
  });
});
