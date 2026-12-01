// sphere-zone (KERNEL §1): zone height h from the chords at the mean radius R, A = 2·π·R·h, mass = A·t·ρ.
// Chords d_top/d_bot sit on the same hemisphere: z = √(R² − (d/2)²), h = |z(d_top) − z(d_bot)|.
// A zone across the equator is given by signed heights z_top/z_bot from the centre instead: h = z_top − z_bot.
import type { PrimitiveFixture } from './types';

export const sphereZone: PrimitiveFixture[] = [
  {
    name: 'hemisphere R 5000 × 30 (cap with d_top = 0, d_bot = 2R)',
    kind: 'sphere-zone',
    params: { R: 5000, d_top: 0, d_bot: 10000, t: 30 },
    density: 7850,
    // z(0) = 5000, z(10000) = 0 → h = 5000 mm; A = 2π × 5.0 × 5.0 = 50·π = 157.080 m²
    // m = 50·π × 0.030 × 7850 = 11775·π = 36 992.3 kg
    expected: { finishedKg: 11775 * Math.PI, areaM2: 50 * Math.PI, solidVolumeM3: 1.5 * Math.PI },
  },
  {
    name: 'shallow cap R 2000, chord Ø2400, t 10',
    kind: 'sphere-zone',
    params: { R: 2000, d_top: 0, d_bot: 2400, t: 10 },
    density: 7850,
    // z(2400) = √(2000² − 1200²) = 1600 → h = 2000 − 1600 = 400 mm
    // A = 2π × 2.0 × 0.4 = 1.6·π = 5.02655 m²; m = 1.6·π × 0.010 × 7850 = 125.6·π = 394.584 kg
    expected: { finishedKg: 125.6 * Math.PI, areaM2: 1.6 * Math.PI },
  },
  {
    name: 'band between chords Ø6000 and Ø8000, R 5000, t 20',
    kind: 'sphere-zone',
    params: { R: 5000, d_top: 6000, d_bot: 8000, t: 20 },
    density: 7850,
    // z(6000) = √(5000² − 3000²) = 4000; z(8000) = √(5000² − 4000²) = 3000 → h = 1000 mm
    // A = 2π × 5.0 × 1.0 = 10·π m²; m = 10·π × 0.020 × 7850 = 1570·π = 4932.30 kg
    expected: { finishedKg: 1570 * Math.PI, areaM2: 10 * Math.PI },
  },
  {
    name: 'equatorial band by signed heights, R 6000, z −3000 … +3000, t 40',
    kind: 'sphere-zone',
    params: { R: 6000, z_top: 3000, z_bot: -3000, t: 40 },
    density: 7850,
    // h = 3000 − (−3000) = 6000 mm; A = 2π × 6.0 × 6.0 = 72·π = 226.195 m²
    // m = 72·π × 0.040 × 7850 = 22608·π = 71 025.1 kg
    expected: { finishedKg: 22608 * Math.PI, areaM2: 72 * Math.PI },
  },
  {
    name: 'full sphere by heights ±R equals 4πR²',
    kind: 'sphere-zone',
    params: { R: 1000, z_top: 1000, z_bot: -1000, t: 10 },
    density: 7850,
    // h = 2000; A = 2π × 1.0 × 2.0 = 4·π m² (= 4πR²); m = 4·π × 0.010 × 7850 = 314·π = 986.460 kg
    expected: { finishedKg: 314 * Math.PI, areaM2: 4 * Math.PI },
  },
];
