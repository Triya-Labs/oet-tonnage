// cone (KERNEL §1): s = √(h² + ((d1−d2)/2)²); Dm = (d1+d2)/2 ± t; A = π·Dm·s; mass = A·t·ρ.
// With halfAngle α instead of h: h = |d1−d2|/2 / tan α, so s = |d1−d2|/2 / sin α.
import type { PrimitiveFixture } from './types';

export const cone: PrimitiveFixture[] = [
  {
    name: 'Ø2000 → Ø1200 ID, h 300, t 10 (3-4-5 slant)',
    kind: 'cone',
    params: { d1: 2000, d2: 1200, h: 300, t: 10, basis: 'ID' },
    density: 7850,
    // (d1 − d2)/2 = 400; s = √(300² + 400²) = 500 mm; Dm = (2000 + 1200)/2 + 10 = 1610 mm
    // A = π × 1.610 × 0.500 = 0.805·π = 2.52898 m²; V = 0.805·π × 0.010 = 0.00805·π m³
    // m = 0.00805·π × 7850 = 63.1925·π = 198.525 kg
    expected: { finishedKg: 63.1925 * Math.PI, areaM2: 0.805 * Math.PI, solidVolumeM3: 0.00805 * Math.PI },
  },
  {
    name: 'Ø2000 → Ø1000 OD by half-angle 30°, t 12',
    kind: 'cone',
    params: { d1: 2000, d2: 1000, halfAngle: 30, t: 12, basis: 'OD' },
    density: 7850,
    // Δr = 500; s = 500 / sin 30° = 1000 mm (h = 500 / tan 30° = 866.03 mm)
    // Dm = (2000 + 1000)/2 − 12 = 1488 mm; A = π × 1.488 × 1.000 = 1.488·π = 4.67469 m²
    // m = 1.488·π × 0.012 × 7850 = 140.1696·π = 440.356 kg
    expected: { finishedKg: 140.1696 * Math.PI, areaM2: 1.488 * Math.PI },
  },
  {
    name: 'small end first gives the same cone',
    kind: 'cone',
    params: { d1: 1200, d2: 2000, h: 300, t: 10, basis: 'ID' },
    density: 7850,
    // |d1 − d2|/2 = 400 → identical to the first case: 63.1925·π kg
    expected: { finishedKg: 63.1925 * Math.PI },
  },
];
