// Sphere liquid volume (docs/KERNEL.md §2.2, ADR-0082). Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import { sphereCompartment, sphereVolumeBelowM3 } from '../../src/index';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-12): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

describe('sphereVolumeBelowM3: cap π·y²·(3r − y)/3 from the lowest inside point', () => {
  // D = 2000, r = 1000.
  it('full (y = D): π × 2000² × (3000 − 2000)/3 = 4π/3 m³ = π·D³/6', () => {
    close(sphereVolumeBelowM3(2000, 2000), (4 * PI) / 3);
    close(sphereVolumeBelowM3(2000, 2000), (PI * 8e9 * 1e-9) / 6);
  });

  it('y = 500: π × 500² × (3000 − 500)/3 = π × 250 000 × 2500/3 = 0.2083333π m³', () => {
    close(sphereVolumeBelowM3(2000, 500), ((250000 * 2500) / 3) * PI * 1e-9);
  });

  it('half (y = r = 1000): π × 1000² × 2000/3 = 2π/3 m³, half the sphere', () => {
    close(sphereVolumeBelowM3(2000, 1000), (2 * PI) / 3);
  });

  it('y = 1500: π × 1500² × 1500/3 = 1.125π m³ = full − the cap of 500 (4π/3 − 0.2083333π)', () => {
    close(sphereVolumeBelowM3(2000, 1500), 1.125 * PI);
    close(sphereVolumeBelowM3(2000, 1500), (4 * PI) / 3 - sphereVolumeBelowM3(2000, 500));
  });

  it('clamped: y ≤ 0 → 0, y ≥ D → full; D ≤ 0 → 0', () => {
    expect(sphereVolumeBelowM3(2000, 0)).toBe(0);
    expect(sphereVolumeBelowM3(2000, -5)).toBe(0);
    close(sphereVolumeBelowM3(2000, 2500), (4 * PI) / 3);
    expect(sphereVolumeBelowM3(0, 500)).toBe(0);
  });
});

describe('sphereCompartment: levels bottom … bottom + D', () => {
  it('bottom 10 (vertical stack, t = 10): levels 10 … 2010, full 4π/3, at 510 the cap of 500', () => {
    const c = sphereCompartment(2000, 10)!;
    expect(c.levelRangeMm).toEqual({ min: 10, max: 2010 });
    close(c.fullVolumeM3, (4 * PI) / 3);
    close(c.volumeAtLevelM3(510), ((250000 * 2500) / 3) * PI * 1e-9);
    expect(c.volumeAtLevelM3(10)).toBe(0);
    close(c.volumeAtLevelM3(2010), (4 * PI) / 3);
    expect(c.label).toBe('sphere');
  });

  it('no compartment without a positive diameter', () => {
    expect(sphereCompartment(0)).toBeUndefined();
    expect(sphereCompartment(NaN)).toBeUndefined();
  });
});
