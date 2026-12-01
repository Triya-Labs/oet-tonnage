// plate-polygon (KERNEL §1): A by shoelace over the closed point list; mass = A·t·ρ.
import type { PrimitiveFixture } from './types';

export const platePolygon: PrimitiveFixture[] = [
  {
    name: 'rectangle 1000 × 500 as four points (counter-clockwise)',
    kind: 'plate-polygon',
    params: {
      points: [
        [0, 0],
        [1000, 0],
        [1000, 500],
        [0, 500],
      ],
      t: 10,
    },
    density: 7850,
    // shoelace: ½|0·0−1000·0 + 1000·500−1000·0 + 1000·500−0·500 + 0·0−0·500| = ½·1 000 000 = 500 000 mm²
    // A = 0.5 m²; V = 0.5 × 0.010 = 0.005 m³; m = 0.005 × 7850 = 39.25 kg
    expected: { finishedKg: 39.25, areaM2: 0.5, solidVolumeM3: 0.005 },
  },
  {
    name: 'L-shape, clockwise, explicitly closed (first point repeated)',
    kind: 'plate-polygon',
    params: {
      points: [
        [0, 0],
        [0, 800],
        [200, 800],
        [200, 200],
        [600, 200],
        [600, 0],
        [0, 0],
      ],
      t: 20,
    },
    density: 7850,
    // L = 600 × 200 (foot) + 200 × 600 (upright above the foot) = 120 000 + 120 000 = 240 000 mm²
    // orientation and the repeated closing point do not change |area|
    // A = 0.24 m²; V = 0.24 × 0.020 = 0.0048 m³; m = 0.0048 × 7850 = 37.68 kg
    expected: { finishedKg: 37.68, areaM2: 0.24, solidVolumeM3: 0.0048 },
  },
  {
    name: 'right triangle 1000 × 1000',
    kind: 'plate-polygon',
    params: {
      points: [
        [0, 0],
        [1000, 0],
        [0, 1000],
      ],
      t: 8,
    },
    density: 7850,
    // A = ½ × 1.0 × 1.0 = 0.5 m²; V = 0.5 × 0.008 = 0.004 m³; m = 0.004 × 7850 = 31.4 kg
    expected: { finishedKg: 31.4, areaM2: 0.5, solidVolumeM3: 0.004 },
  },
];
