// extrude (KERNEL §1): closed profile, length L. With t: thin wall, mass = perimeter·L·t·ρ.
// Without t: solid, mass = A_profile·L·ρ (A by shoelace).
import type { PrimitiveFixture } from './types';

export const extrude: PrimitiveFixture[] = [
  {
    name: 'square hollow 100 × 100 profile, L 1000, wall 5 (thin-wall)',
    kind: 'extrude',
    params: {
      profile: [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
      L: 1000,
      t: 5,
    },
    density: 7850,
    // perimeter (closed) = 4 × 100 = 400 mm; A = 0.400 × 1.000 = 0.4 m²
    // V = 0.4 × 0.005 = 0.002 m³; m = 0.002 × 7850 = 15.7 kg
    expected: { finishedKg: 15.7, areaM2: 0.4, solidVolumeM3: 0.002, lengthM: 1 },
  },
  {
    name: 'solid flat bar 100 × 20, L 2000',
    kind: 'extrude',
    params: {
      profile: [
        [0, 0],
        [100, 0],
        [100, 20],
        [0, 20],
      ],
      L: 2000,
    },
    density: 7850,
    // A_profile = 100 × 20 = 2000 mm² = 0.002 m²; V = 0.002 × 2.000 = 0.004 m³
    // m = 0.004 × 7850 = 31.4 kg
    expected: { finishedKg: 31.4, solidVolumeM3: 0.004, lengthM: 2 },
  },
];
