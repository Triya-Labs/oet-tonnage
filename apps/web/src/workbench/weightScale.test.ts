import { describe, expect, it } from 'vitest';
import { scaleFraction, weightScale } from './weightScale';

describe('weightScale', () => {
  it('rounds the largest weight up to whole steps with at most four intervals', () => {
    // 28.44: step 1 → 29 intervals, 2 → 15, 5 → 6, 10 → ceil(2.844) = 3 ≤ 4 → axis 30, ticks 0 10 20 30
    expect(weightScale(28.44)).toEqual({ max: 30, ticks: [0, 10, 20, 30] });
    // 7.49: step 1 → 8, step 2 → ceil(3.745) = 4 ≤ 4 → axis 8, ticks 0 2 4 6 8
    expect(weightScale(7.49)).toEqual({ max: 8, ticks: [0, 2, 4, 6, 8] });
    // 0.35 t: one whole unit → axis 0 – 1
    expect(weightScale(0.35)).toEqual({ max: 1, ticks: [0, 1] });
    // exactly 10: step 1 → 10, 2 → 5, 5 → 2 ≤ 4 → axis 10, ticks 0 5 10
    expect(weightScale(10)).toEqual({ max: 10, ticks: [0, 5, 10] });
    // 112: step 50 → ceil(2.24) = 3 → axis 150 (step 20 → 6, step 50 first with ≤ 4)
    expect(weightScale(112)).toEqual({ max: 150, ticks: [0, 50, 100, 150] });
  });

  it('gives the one-unit axis for no value', () => {
    expect(weightScale(0)).toEqual({ max: 1, ticks: [0, 1] });
    expect(weightScale(Number.NaN)).toEqual({ max: 1, ticks: [0, 1] });
  });

  it('puts the largest weight inside the axis', () => {
    for (const v of [0.01, 0.99, 1, 3.2, 9.99, 17.71, 41.3, 260, 1234]) {
      const s = weightScale(v);
      expect(s.max).toBeGreaterThanOrEqual(v);
      expect(s.ticks.length).toBeLessThanOrEqual(5);
    }
  });
});

describe('scaleFraction', () => {
  it('is the weight over the axis end, clamped to 0–1', () => {
    const s = weightScale(28.44); // axis 30
    expect(scaleFraction(15, s)).toBe(0.5);
    expect(scaleFraction(28.44, s)).toBeCloseTo(0.948, 12);
    expect(scaleFraction(45, s)).toBe(1);
    expect(scaleFraction(undefined, s)).toBe(0);
    expect(scaleFraction(-1, s)).toBe(0);
  });
});
