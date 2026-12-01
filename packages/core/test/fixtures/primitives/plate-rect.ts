// plate-rect (KERNEL §1): A = w·h; mass = A·t·ρ. Dimensions mm → m before multiplying.
import type { PrimitiveFixture } from './types';

export const plateRect: PrimitiveFixture[] = [
  {
    name: '2000 × 1000 × 10 carbon steel',
    kind: 'plate-rect',
    params: { w: 2000, h: 1000, t: 10 },
    density: 7850,
    // A = 2.000 × 1.000 = 2.0 m²; V = 2.0 × 0.010 = 0.020 m³; m = 0.020 × 7850 = 157.0 kg
    expected: {
      finishedKg: 157,
      areaM2: 2,
      solidVolumeM3: 0.02,
      basis: 'plate-rect 2000 × 1000 × t 10 mm, ρ 7850 → 157 kg',
    },
  },
  {
    name: 'qty 4 (four identical gussets)',
    kind: 'plate-rect',
    params: { w: 300, h: 150, t: 8 },
    qty: 4,
    density: 7850,
    // A = 0.300 × 0.150 = 0.045 m²; V = 0.045 × 0.008 = 0.00036 m³; m = 0.00036 × 7850 = 2.826 kg
    // × 4 → 11.304 kg; area × 4 = 0.18 m²; V × 4 = 0.00144 m³
    expected: {
      finishedKg: 11.304,
      areaM2: 0.18,
      solidVolumeM3: 0.00144,
      basis: 'plate-rect 300 × 150 × t 8 mm, ρ 7850 → 2.826 kg × 4 = 11.3 kg',
    },
  },
  {
    name: 'qty −1 (a rectangular cut-out)',
    kind: 'plate-rect',
    params: { w: 100, h: 50, t: 12 },
    qty: -1,
    density: 7850,
    // A = 0.100 × 0.050 = 0.005 m²; V = 0.005 × 0.012 = 0.00006 m³; m = 0.00006 × 7850 = 0.471 kg
    // × −1 → −0.471 kg
    expected: { finishedKg: -0.471, areaM2: -0.005, solidVolumeM3: -0.00006 },
  },
];
