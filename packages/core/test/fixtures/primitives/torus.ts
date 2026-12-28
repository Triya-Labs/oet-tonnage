// torus / helical coil (KERNEL §1): L = n·√((π·Dm)² + p²) with n = turns, or n = H/p.
// Mass = L·kgPerM; kg/m is given, or computed from od/wall (pipe formula); half-pipe = 0.5 × full pipe kg/m.
import type { PrimitiveFixture } from './types';

export const torus: PrimitiveFixture[] = [
  {
    name: 'coil Dm 1000, pitch 100, 10 turns, 5 kg/m',
    kind: 'torus',
    params: { Dm: 1000, pitch: 100, turns: 10, kgPerM: 5 },
    // one turn = √((π × 1000)² + 100²) = √(9 869 604.401 + 10 000) = √9 879 604.401 = 3143.18380 mm
    // L = 10 × 3.14318380 = 31.4318380 m; m = 31.4318380 × 5 = 157.159190 kg
    expected: { finishedKg: 157.15919000403, lengthM: 31.431838000806, kgPerM: 5 },
  },
  {
    name: 'same coil given by height H 1000 (n = H/p = 10)',
    kind: 'torus',
    params: { Dm: 1000, pitch: 100, H: 1000, kgPerM: 5 },
    // n = 1000 / 100 = 10 → identical to the first case
    expected: { finishedKg: 157.15919000403, lengthM: 31.431838000806 },
  },
  {
    name: 'limpet half-pipe od 100 × 8 on Dm 2000, pitch 150, 5 turns',
    kind: 'torus',
    params: { Dm: 2000, pitch: 150, turns: 5, od: 100, wall: 8, halfPipe: 1 },
    density: 7850,
    // full pipe kg/m = π·ρ·(od − t)·t·10⁻⁶ = π × 7850 × 92 × 8 × 10⁻⁶ = 5.7776·π = 18.1509 kg/m
    // half-pipe = 0.5 × 5.7776·π = 2.8888·π = 9.07543 kg/m
    // one turn = √((π × 2000)² + 150²) = √(39 478 417.604 + 22 500) = 6284.97555 mm
    // L = 5 × 6.28497555 = 31.4248777 m; m = 31.4248777 × 9.07543 = 285.194 kg
    expected: { finishedKg: 285.19436786559, lengthM: 31.424877726237, kgPerM: 2.8888 * Math.PI },
  },
  {
    name: '90° bend, centreline radius 229, OD 168.3 × 7.1',
    kind: 'torus',
    params: { bendR: 229, angleDeg: 90, od: 168.3, wall: 7.1 },
    density: 7850,
    // L = 0.229 × π/2 = 0.1145·π m; kg/m = π × 7850 × (168.3 − 7.1) × 7.1e-6 = 8.984482·π = 28.2256
    // m = 0.1145 × 8.984482·π² = 10.1531 kg
    expected: { finishedKg: 0.1145 * 8.984482 * Math.PI ** 2, lengthM: 0.1145 * Math.PI },
  },
];
