// tube (KERNEL §1): kg/m = π·ρ·(od − wall)·wall·10⁻⁶; mass = L·kg/m.
import type { PrimitiveFixture } from './types';

export const tube: PrimitiveFixture[] = [
  {
    name: '19.05 × 2.11 × 6000 carbon steel',
    kind: 'tube',
    params: { od: 19.05, wall: 2.11, L: 6000 },
    density: 7850,
    // (19.05 − 2.11) × 2.11 = 16.94 × 2.11 = 35.7434; × 7850 × 10⁻⁶ = 0.28058569
    // kg/m = 0.28058569·π = 0.881486; m = 6.000 × 0.881486 = 1.68351414·π = 5.28892 kg
    expected: { finishedKg: 1.68351414 * Math.PI, kgPerM: 0.28058569 * Math.PI, lengthM: 6 },
  },
  {
    name: '25.4 × 1.65 × 3000 stainless (ρ 8000)',
    kind: 'tube',
    params: { od: 25.4, wall: 1.65, L: 3000 },
    density: 8000,
    // (25.4 − 1.65) × 1.65 = 23.75 × 1.65 = 39.1875; × 8000 × 10⁻⁶ = 0.3135 → kg/m = 0.3135·π = 0.984889
    // m = 3.000 × 0.3135·π = 0.9405·π = 2.95467 kg
    expected: { finishedKg: 0.9405 * Math.PI, kgPerM: 0.3135 * Math.PI, lengthM: 3 },
  },
];
