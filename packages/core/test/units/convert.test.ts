import { describe, expect, it } from 'vitest';
import {
  QUANTITIES,
  UNIT_FACTORS,
  fromDisplay,
  storageUnit,
  toDisplay,
  unitLabel,
  type Quantity,
} from '../../src/index';

// Exact definitions (NIST SP 811 App. B; international yard and pound agreement, 1959):
//   1 in = 25.4 mm, 1 ft = 12 in = 304.8 mm = 0.3048 m, 1 lb = 0.45359237 kg, 1 short ton = 2000 lb.
// Derived (hand arithmetic):
//   ft² = 0.3048² = 0.09290304 m²
//   ft³ = 0.3048³ = 0.09290304 × 0.3048 = 0.028316846592 m³
//   lb/ft  = 0.45359237 / 0.3048       = 1.488163943569553… kg/m
//   lb/ft² = 0.45359237 / 0.09290304   = 4.882427636383…    kg/m²
//   lb/ft³ = 0.45359237 / 0.028316846592 = 16.01846337396…  kg/m³
//   short ton = 2000 × 0.45359237 = 907.18474 kg

describe('unit factors', () => {
  it('uses the exact defined constants', () => {
    expect(UNIT_FACTORS.inch).toBe(25.4);
    expect(UNIT_FACTORS.foot).toBe(304.8);
    expect(UNIT_FACTORS.pound).toBe(0.45359237);
    expect(UNIT_FACTORS.shortTon).toBeCloseTo(907.18474, 10);
    expect(UNIT_FACTORS.squareFoot).toBeCloseTo(0.09290304, 15);
    expect(UNIT_FACTORS.cubicFoot).toBeCloseTo(0.028316846592, 15);
  });

  it('derives the compound factors from the base ones', () => {
    expect(UNIT_FACTORS.poundPerFoot).toBeCloseTo(1.488163943569553, 12);
    expect(UNIT_FACTORS.poundPerSquareFoot).toBeCloseTo(4.882427636383, 10);
    expect(UNIT_FACTORS.poundPerCubicFoot).toBeCloseTo(16.01846337396, 10);
  });
});

describe('storage and display units', () => {
  const expected: Record<Quantity, [string, string, string]> = {
    // quantity: [SI storage, metric display, imperial display]
    thickness: ['mm', 'mm', 'in'],
    length: ['mm', 'mm', 'in'],
    area: ['m²', 'm²', 'ft²'],
    volume: ['m³', 'm³', 'ft³'],
    density: ['kg/m³', 'kg/m³', 'lb/ft³'],
    linearMass: ['kg/m', 'kg/m', 'lb/ft'],
    arealMass: ['kg/m²', 'kg/m²', 'lb/ft²'],
    itemMass: ['kg', 'kg', 'lb'],
    totalMass: ['kg', 'kg', 'lb'],
    summaryMass: ['kg', 't', 'sh tn'],
  };

  it('covers every quantity', () => {
    expect([...QUANTITIES].sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(Object.entries(expected))('%s labels', (q, [si, metric, imperial]) => {
    const quantity = q as Quantity;
    expect(storageUnit(quantity)).toBe(si);
    expect(unitLabel(quantity, 'metric')).toBe(metric);
    expect(unitLabel(quantity, 'imperial')).toBe(imperial);
  });
});

describe('toDisplay / fromDisplay', () => {
  it('is the identity for metric quantities stored in their display unit', () => {
    expect(toDisplay(1500, 'length', 'metric')).toBe(1500);
    expect(toDisplay(7850, 'density', 'metric')).toBe(7850);
    expect(toDisplay(1234.5, 'itemMass', 'metric')).toBe(1234.5);
  });

  it('shows summary masses in tonnes', () => {
    // 12 345 kg / 1000 = 12.345 t
    expect(toDisplay(12345, 'summaryMass', 'metric')).toBeCloseTo(12.345, 12);
    expect(fromDisplay(12.345, 'summaryMass', 'metric')).toBeCloseTo(12345, 9);
  });

  it('converts lengths to inches', () => {
    // 1500 mm / 25.4 = 59.0551181… in
    expect(toDisplay(1500, 'length', 'imperial')).toBeCloseTo(59.05511811023622, 12);
    // 3/8 in × 25.4 = 9.525 mm
    expect(fromDisplay(0.375, 'thickness', 'imperial')).toBeCloseTo(9.525, 12);
  });

  it('converts areas and volumes', () => {
    // 10 m² / 0.09290304 = 107.639104… ft²
    expect(toDisplay(10, 'area', 'imperial')).toBeCloseTo(107.63910416709722, 9);
    // 1 m³ / 0.028316846592 = 35.3146667… ft³
    expect(toDisplay(1, 'volume', 'imperial')).toBeCloseTo(35.31466672148859, 9);
  });

  it('converts masses and mass rates', () => {
    // 1000 kg / 0.45359237 = 2204.62262… lb
    expect(toDisplay(1000, 'itemMass', 'imperial')).toBeCloseTo(2204.6226218487757, 9);
    // 1000 kg / 907.18474 = 1.10231131… short tons
    expect(toDisplay(1000, 'summaryMass', 'imperial')).toBeCloseTo(1.1023113109243878, 12);
    // 7850 kg/m³ / 16.01846337396 = 490.059… lb/ft³
    //   check: 16.01846337396 × 490 = 7849.04705; (7850 − 7849.04705) / 16.0185 = 0.05949 → 490.0595
    expect(toDisplay(7850, 'density', 'imperial')).toBeCloseTo(490.0595, 3);
    // 28.26 kg/m / 1.48816394357 = 18.98985… lb/ft
    //   check: 1.48816394357 × 19 = 28.27511; (28.26 − 28.27511) / 1.48816 = −0.01015 → 18.98985
    expect(toDisplay(28.26, 'linearMass', 'imperial')).toBeCloseTo(18.98985, 4);
    // 50 kg/m² / 4.882427636 = 10.24080… lb/ft²
    //   check: 4.882427636 × 10.24 = 49.99606; (50 − 49.99606) / 4.8824 = 0.000807 → 10.240807
    expect(toDisplay(50, 'arealMass', 'imperial')).toBeCloseTo(10.240807, 5);
  });

  it('round-trips every quantity in both systems', () => {
    for (const q of QUANTITIES) {
      for (const system of ['metric', 'imperial'] as const) {
        expect(fromDisplay(toDisplay(1234.567, q, system), q, system)).toBeCloseTo(1234.567, 9);
      }
    }
  });
});
