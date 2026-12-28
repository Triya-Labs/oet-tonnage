// head (KERNEL §1, §2): dished end by type and diameter, material volume and blank from the head formulas.
import type { PrimitiveFixture } from './types';

// Half sphere, inside radius 490, t 10: V = 2π/3 × (0.500³ − 0.490³) = 2π/3 × 0.007351 = 0.00490066…·π m³
const HEMI_KG = ((2 * 0.007351) / 3) * Math.PI * 7850;
// Blank (KERNEL §2): mid area 2π × 0.495² = 0.49005·π m² × 1.1, thickness 10/0.9 → 0.0059895·π m³
const HEMI_ORDERED_KG = 0.0059895 * Math.PI * 7850;

export const head: PrimitiveFixture[] = [
  {
    name: 'half sphere OD 1000 × 10',
    kind: 'head',
    params: { type: 'head-hemi', d: 1000, basis: 'OD', t: 10 },
    density: 7850,
    // 38.470233·π = 120.8578 kg
    expected: { finishedKg: HEMI_KG, areaM2: 0.49005 * Math.PI, orderedKg: HEMI_ORDERED_KG },
  },
  {
    name: 'half sphere ID 980 × 10, two of them, is the same head twice',
    kind: 'head',
    params: { type: 'head-hemi', d: 980, t: 10 },
    qty: 2,
    density: 7850,
    expected: { finishedKg: 2 * HEMI_KG, orderedKg: 2 * HEMI_ORDERED_KG },
  },
  {
    name: 'flat end ID 1000 × 20 with a 50 straight flange',
    kind: 'head',
    params: { type: 'head-flat', d: 1000, t: 20, sf: 50 },
    density: 7850,
    // plate π/4 × 1.0² × 0.020 = 0.005·π m³; flange π × 1.020 × 0.050 × 0.020 = 0.00102·π m³
    // V = 0.00602·π → 47.257·π = 148.462 kg
    // blank Ø(1000 + 2 × 50) = 1100 × 20 → 0.00605·π m³ → 47.4925·π kg
    expected: { finishedKg: 47.257 * Math.PI, orderedKg: 47.4925 * Math.PI },
  },
];
