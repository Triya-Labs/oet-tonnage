// plate-circle (KERNEL §1): A = π/4·d²; mass = A·t·ρ.
import type { PrimitiveFixture } from './types';

export const plateCircle: PrimitiveFixture[] = [
  {
    name: 'Ø1000 × 10 carbon steel',
    kind: 'plate-circle',
    params: { d: 1000, t: 10 },
    density: 7850,
    // A = π/4 × 1.000² = 0.785398 m²; V = 0.785398 × 0.010 = 0.00785398 m³
    // m = 0.00785398 × 7850 = 61.6538 kg   (closed form 78.5·π/4 = 19.625·π)
    expected: { finishedKg: 19.625 * Math.PI, areaM2: Math.PI / 4, solidVolumeM3: Math.PI / 400 },
  },
  {
    name: 'Ø500 × 6 stainless (ρ 8000)',
    kind: 'plate-circle',
    params: { d: 500, t: 6 },
    density: 8000,
    // A = π/4 × 0.5² = 0.0625·π = 0.196350 m²; V = 0.0625·π × 0.006 = 0.000375·π m³
    // m = 0.000375·π × 8000 = 3·π = 9.42478 kg
    expected: { finishedKg: 3 * Math.PI, areaM2: 0.0625 * Math.PI, solidVolumeM3: 0.000375 * Math.PI },
  },
];
