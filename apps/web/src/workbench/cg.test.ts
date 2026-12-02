// The panel's and sketch's reading of the kernel CG (ADR-0111): sign conventions and the base / datum reference.
import type { EquipmentResult } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { cgLine, sketchCg } from './cg';

type Cg = NonNullable<EquipmentResult['cg']>;
const bucket = (axialMm: number, offsetMm: [number, number], placedKg = 1000, totalKg = 1000) => ({
  axialMm,
  offsetMm,
  placedKg,
  totalKg,
});

describe('sketchCg', () => {
  it('is undefined without a CG or without the bucket', () => {
    expect(sketchCg(undefined)).toBeUndefined();
    expect(sketchCg({ orientation: 'vertical', buckets: {}, unplacedLineIds: [] })).toBeUndefined();
  });
  it('vertical: across is the 90° offset (to the right on the page)', () => {
    const cg: Cg = {
      orientation: 'vertical',
      baseMm: -1500,
      buckets: { operating: bucket(4200, [30, -40]) },
      unplacedLineIds: [],
    };
    expect(sketchCg(cg)).toEqual({ cgMm: 4200, cgAcrossMm: -40 });
  });
  it('horizontal: across is minus the height above the axis (y runs down the page)', () => {
    const cg: Cg = {
      orientation: 'horizontal',
      buckets: { operating: bucket(1260, [-282.5, 0]) },
      unplacedLineIds: [],
    };
    expect(sketchCg(cg)).toEqual({ cgMm: 1260, cgAcrossMm: 282.5 });
  });
});

describe('cgLine', () => {
  it('vertical with a base: the height above the base and the distance off the axis', () => {
    // Base −1500 (legs), CG 4200 from the datum → 5700 above base; offset (30, −40) → √(900 + 1600) = 50 off axis.
    const cg: Cg = {
      orientation: 'vertical',
      baseMm: -1500,
      buckets: { operating: bucket(4200, [30, -40], 900, 1000) },
      unplacedLineIds: ['x'],
    };
    expect(cgLine(cg)).toEqual({
      axialMm: 5700,
      reference: 'base',
      acrossMm: 50,
      acrossKind: 'off',
      covered: 0.9,
    });
  });
  it('horizontal: from the datum, signed height above the axis; a zero total counts as fully placed', () => {
    const cg: Cg = {
      orientation: 'horizontal',
      baseMm: 0,
      buckets: { operating: bucket(1260, [-282.5, 0], 0, 0) },
      unplacedLineIds: [],
    };
    expect(cgLine(cg)).toEqual({
      axialMm: 1260,
      reference: 'datum',
      acrossMm: -282.5,
      acrossKind: 'up',
      covered: 1,
    });
  });
  it('another bucket on request', () => {
    const cg: Cg = {
      orientation: 'vertical',
      buckets: { hydrotest: bucket(100, [0, 0]) },
      unplacedLineIds: [],
    };
    expect(cgLine(cg)).toBeUndefined();
    expect(cgLine(cg, 'hydrotest')?.axialMm).toBe(100);
  });
});
