// cylinder (KERNEL §1): Dm = d + t (ID basis) or d − t (OD basis); A = π·Dm·L; mass = A·t·ρ.
import type { PrimitiveFixture } from './types';

export const cylinder: PrimitiveFixture[] = [
  {
    name: 'shell Ø1500 ID × 3000 L × 12',
    kind: 'cylinder',
    params: { d: 1500, basis: 'ID', L: 3000, t: 12 },
    density: 7850,
    // Dm = 1500 + 12 = 1512 mm; A = π × 1.512 × 3.000 = 4.536·π = 14.2503 m²
    // V = 4.536·π × 0.012 = 0.054432·π m³; m = 0.054432·π × 7850 = 427.2912·π = 1342.37 kg
    expected: {
      finishedKg: 427.2912 * Math.PI,
      areaM2: 4.536 * Math.PI,
      solidVolumeM3: 0.054432 * Math.PI,
      basis: 'cylinder Ø1500 ID × 3000 L × t 12 mm (Dm 1512), ρ 7850 → 1,342 kg',
    },
  },
  {
    name: 'same shell given on OD basis (Ø1524 OD)',
    kind: 'cylinder',
    params: { d: 1524, basis: 'OD', L: 3000, t: 12 },
    density: 7850,
    // Dm = 1524 − 12 = 1512 mm → identical to the ID case: 427.2912·π = 1342.37 kg
    expected: { finishedKg: 427.2912 * Math.PI, areaM2: 4.536 * Math.PI },
  },
  {
    name: 'basis omitted defaults to ID',
    kind: 'cylinder',
    params: { d: 1500, L: 3000, t: 12 },
    density: 7850,
    // as the first case: 427.2912·π kg
    expected: { finishedKg: 427.2912 * Math.PI },
  },
];
