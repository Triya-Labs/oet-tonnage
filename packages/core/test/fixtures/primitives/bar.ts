// bar (KERNEL §1): solid or thin-walled bar by its sizes, V = A·L with L given or π·Dm for a bar bent to a ring.
import type { PrimitiveFixture } from './types';

export const bar: PrimitiveFixture[] = [
  {
    name: 'round Ø16 × 1000',
    kind: 'bar',
    params: { shape: 'round', d: 16, L: 1000 },
    density: 7850,
    // A = π/4 × 16² = 64·π mm²; kg/m = 64e-6·π × 7850 = 0.5024·π = 1.57834
    expected: { finishedKg: 0.5024 * Math.PI, lengthM: 1, kgPerM: 0.5024 * Math.PI },
  },
  {
    name: 'flat 50 × 6 × 2000, three of them',
    kind: 'bar',
    params: { shape: 'flat', w: 50, t: 6, L: 2000 },
    qty: 3,
    density: 7850,
    // 300 mm² → 2.355 kg/m; × 2 m × 3 = 14.13 kg
    expected: { finishedKg: 14.13, lengthM: 6, kgPerM: 2.355 },
  },
  {
    name: 'square 20 × 1000',
    kind: 'bar',
    params: { shape: 'square', w: 20, L: 1000 },
    density: 7850,
    // 400 mm² → 3.14 kg
    expected: { finishedKg: 3.14, solidVolumeM3: 0.0004 },
  },
  {
    name: 'tee 100 × 100 × 8, 1000 L',
    kind: 'bar',
    params: { shape: 'tee', w: 100, h: 100, t: 8, L: 1000 },
    density: 7850,
    // flange 100 × 8 = 800, web 92 × 8 = 736 → 1536 mm² → 12.0576 kg
    expected: { finishedKg: 12.0576 },
  },
  {
    name: 'box 100 × 60 × 6, 1000 L',
    kind: 'bar',
    params: { shape: 'box', w: 100, h: 60, t: 6, L: 1000 },
    density: 7850,
    // outside 100 × 60 = 6000 less inside 88 × 48 = 4224 → 1776 mm² → 13.9416 kg
    expected: { finishedKg: 13.9416 },
  },
  {
    name: 'round Ø20 bent to a ring of centre Ø1000',
    kind: 'bar',
    params: { shape: 'round', d: 20, Dm: 1000 },
    density: 7850,
    // A = 100·π mm²; L = π m; m = 100e-6·π × π × 7850 = 0.785·π² = 7.74764 kg
    expected: { finishedKg: 0.785 * Math.PI ** 2, lengthM: Math.PI },
  },
];
