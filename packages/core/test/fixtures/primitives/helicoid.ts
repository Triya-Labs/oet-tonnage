// helicoid (KERNEL §1): flat spiral blade, area per turn ∫ √((2πr)² + p²) dr; mass = turns·A·t·ρ.
import type { PrimitiveFixture } from './types';

export const helicoid: PrimitiveFixture[] = [
  {
    name: 'no pitch: a flat ring per turn',
    kind: 'helicoid',
    params: { od: 1200, id: 1000, pitch: 0, turns: 1, t: 20 },
    density: 7850,
    // the annulus Ø1200/Ø1000 × 20: 17.27·π kg
    expected: { finishedKg: 17.27 * Math.PI, areaM2: 0.11 * Math.PI },
  },
  {
    name: 'blade Ø600 to the centre, pitch 800·π, 2 turns, t 10',
    kind: 'helicoid',
    params: { od: 600, id: 0, pitch: 800 * Math.PI, turns: 2, t: 10 },
    density: 7850,
    // c = p/2π = 400; r_o = 300 → √(300² + 400²) = 500
    // A/turn = π × (300 × 500 + 400² × asinh(0.75)) = π × (150 000 + 160 000·ln 2) mm²  (asinh ¾ = ln(¾ + 1¼))
    // 2 turns: 2π × (0.15 + 0.16·ln 2) = 1.639286 m²; m = A × 0.010 × 7850 = 128.684 kg
    expected: {
      finishedKg: 78.5 * 2 * Math.PI * (0.15 + 0.16 * Math.LN2),
      areaM2: 2 * Math.PI * (0.15 + 0.16 * Math.LN2),
    },
  },
];
