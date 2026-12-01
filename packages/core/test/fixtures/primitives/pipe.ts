// pipe (KERNEL §1): OD and wall from the pipe dataset row; kg/m = π·ρ·(OD − t)·t·10⁻⁶ (= 0.0246615·(OD − t)·t
// at ρ 7850, ASME B36.10M); mass = L·kg/m. The row below is a synthetic stub, not a shipped dataset value.
import type { PrimitiveFixture } from './types';

export const pipe: PrimitiveFixture[] = [
  {
    name: 'NPS 6 SCH 40 (stub row OD 100 × 10), 6000 L',
    kind: 'pipe',
    params: { nps: 6, schedule: '40', L: 6000 },
    density: 7850,
    pipeRow: { od: 100, wall: 10 },
    // kg/m = π × 7850 × (100 − 10) × 10 × 10⁻⁶ = 7.065·π = 22.1953 kg/m
    // m = 6.000 × 7.065·π = 42.39·π = 133.172 kg
    expected: {
      finishedKg: 42.39 * Math.PI,
      kgPerM: 7.065 * Math.PI,
      lengthM: 6,
      basis: 'pipe NPS 6 SCH 40 (OD 100 × 10) × 6000 L, ρ 7850, 22.2 kg/m → 133.2 kg',
    },
  },
];
