import { describe, expect, it } from 'vitest';
import { DEFAULT_ROUNDING, QUANTITIES, roundToStep, roundingStep } from '../../src/index';

describe('DEFAULT_ROUNDING (PRD §20, KERNEL §13.2)', () => {
  it('encodes the PRD rounding table', () => {
    // PRD §20: thickness 0.1 mm / 1⁄16 in, lengths 1 mm / ⅛ in, item weights 1 kg / 1 lb,
    // totals 10 kg, summaries in t to 2 decimals.
    expect(DEFAULT_ROUNDING.thickness).toEqual({ metric: 0.1, imperial: 1 / 16 });
    expect(DEFAULT_ROUNDING.length).toEqual({ metric: 1, imperial: 1 / 8 });
    expect(DEFAULT_ROUNDING.itemMass).toEqual({ metric: 1, imperial: 1 });
    expect(DEFAULT_ROUNDING.totalMass.metric).toBe(10);
    expect(DEFAULT_ROUNDING.summaryMass).toEqual({ metric: 0.01, imperial: 0.01 });
  });

  it('has a positive step for every quantity in both systems', () => {
    for (const q of QUANTITIES) {
      expect(DEFAULT_ROUNDING[q].metric).toBeGreaterThan(0);
      expect(DEFAULT_ROUNDING[q].imperial).toBeGreaterThan(0);
    }
  });
});

describe('roundingStep', () => {
  it('falls back to the default when the table has no entry', () => {
    expect(roundingStep('thickness', 'imperial')).toBe(0.0625);
    expect(roundingStep('thickness', 'metric', {})).toBe(0.1);
  });

  it('takes the settings table entry when present', () => {
    const table = { itemMass: { metric: 5, imperial: 10 } };
    expect(roundingStep('itemMass', 'metric', table)).toBe(5);
    expect(roundingStep('itemMass', 'imperial', table)).toBe(10);
    expect(roundingStep('totalMass', 'metric', table)).toBe(10);
  });
});

describe('roundToStep (half away from zero, float-safe)', () => {
  it('rounds to the nearest multiple', () => {
    // 1234.4 / 1 = 1234.4 → 1234
    expect(roundToStep(1234.4, 1)).toBe(1234);
    // 12 344 / 10 = 1234.4 → 1234 → 12 340
    expect(roundToStep(12344, 10)).toBe(12340);
    // 0.47244 in / 0.0625 = 7.559 → 8 → 8 × 0.0625 = 0.5
    expect(roundToStep(12 / 25.4, 1 / 16)).toBe(0.5);
  });

  it('rounds exact halves away from zero', () => {
    // 1234.5 → 1235 ; −1.5 → −2 ; 0.125 / 0.25 = 0.5 → 1 → 0.25
    expect(roundToStep(1234.5, 1)).toBe(1235);
    expect(roundToStep(-1.5, 1)).toBe(-2);
    expect(roundToStep(0.125, 0.25)).toBe(0.25);
    expect(roundToStep(-0.125, 0.25)).toBe(-0.25);
  });

  it('treats decimal halves that binary floats store just below .5 as halves', () => {
    // 1.005 is stored as 1.00499999999999989…; 1.005 / 0.01 = 100.49999999999999 in IEEE doubles.
    // Decimal intent: 100.5 → 101 → 1.01. (Math.round and toFixed(2) both give 1.00 here.)
    expect(1.005 / 0.01).toBeLessThan(100.5);
    // 0.285 / 0.01 = 28.499999999999996 → 29 → 0.29
    expect(0.285 / 0.01).toBeLessThan(28.5);
    expect(roundToStep(0.285, 0.01)).toBe(0.29);
    // 12.345 / 0.01 = 1234.5 exactly in doubles → 1235 → 12.35 ; 2.675 / 0.01 = 267.5 → 268 → 2.68
    expect(roundToStep(12.345, 0.01)).toBe(12.35);
    expect(roundToStep(2.675, 0.01)).toBe(2.68);
    expect(roundToStep(1.005, 0.01)).toBe(1.01);
  });

  it('returns clean decimals, not float artefacts', () => {
    // 0.3 / 0.1 = 2.9999999999999996 → 3 → 3 × 0.1 = 0.30000000000000004 → cleaned to 0.3
    expect(roundToStep(0.3, 0.1)).toBe(0.3);
    expect(roundToStep(7.849, 0.1)).toBe(7.8);
  });

  it('never returns negative zero', () => {
    // −0.4 / 1 → 0 (not −0)
    expect(Object.is(roundToStep(-0.4, 1), 0)).toBe(true);
  });

  it('keeps integer precision for large values', () => {
    // 123 456 789 012.4 → 123 456 789 012
    expect(roundToStep(123456789012.4, 1)).toBe(123456789012);
  });

  it('passes non-finite values through and ignores a non-positive step', () => {
    expect(roundToStep(Number.NaN, 1)).toBeNaN();
    expect(roundToStep(Number.POSITIVE_INFINITY, 1)).toBe(Number.POSITIVE_INFINITY);
    expect(roundToStep(1.234, 0)).toBe(1.234);
    expect(roundToStep(1.234, -1)).toBe(1.234);
  });
});
