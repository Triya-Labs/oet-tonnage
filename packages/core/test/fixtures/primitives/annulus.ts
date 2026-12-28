// annulus (KERNEL §1): A = π/4·(od² − id²); mass = A·t·ρ.
import type { PrimitiveFixture } from './types';

export const annulus: PrimitiveFixture[] = [
  {
    name: 'base ring Ø1200/Ø1000 × 20',
    kind: 'annulus',
    params: { od: 1200, id: 1000, t: 20 },
    density: 7850,
    // A = π/4 × (1.2² − 1.0²) = π/4 × 0.44 = 0.11·π = 0.345575 m²
    // V = 0.11·π × 0.020 = 0.0022·π m³; m = 0.0022·π × 7850 = 17.27·π = 54.2553 kg
    expected: { finishedKg: 17.27 * Math.PI, areaM2: 0.11 * Math.PI, solidVolumeM3: 0.0022 * Math.PI },
  },
  {
    name: 'id 0 equals a full disc',
    kind: 'annulus',
    params: { od: 1000, id: 0, t: 10 },
    density: 7850,
    // same as plate-circle Ø1000 × 10: 19.625·π = 61.6538 kg
    expected: { finishedKg: 19.625 * Math.PI, areaM2: Math.PI / 4 },
  },
  {
    name: 'quarter of the base ring (90°)',
    kind: 'annulus',
    params: { od: 1200, id: 1000, sweepDeg: 90, t: 20 },
    density: 7850,
    // a quarter of 17.27·π = 4.3175·π = 13.5638 kg
    expected: { finishedKg: 4.3175 * Math.PI, areaM2: 0.0275 * Math.PI },
  },
];
