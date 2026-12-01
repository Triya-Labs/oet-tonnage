// revolve (KERNEL §1): Pappus surface A = (sweep/360)·2π·Σ(r̄ᵢ·ℓᵢ) over the profile segments; mass = A·t·ρ.
// Without t, the closed profile is a solid of revolution: V = (sweep/360)·2π·r̄_c·A_profile (Pappus volume).
import type { PrimitiveFixture } from './types';

export const revolve: PrimitiveFixture[] = [
  {
    name: 'straight line at r 756 reproduces cylinder Ø1500 ID × 3000 × 12',
    kind: 'revolve',
    params: {
      profile: [
        [756, 0],
        [756, 3000],
      ],
      sweepDeg: 360,
      t: 12,
    },
    density: 7850,
    // one segment: r̄ = 756, ℓ = 3000 → A = 2π × 0.756 × 3.000 = 4.536·π m² (same as cylinder Dm 1512)
    // m = 4.536·π × 0.012 × 7850 = 427.2912·π = 1342.37 kg
    expected: { finishedKg: 427.2912 * Math.PI, areaM2: 4.536 * Math.PI },
  },
  {
    name: 'half sweep (180°) halves it',
    kind: 'revolve',
    params: {
      profile: [
        [756, 0],
        [756, 3000],
      ],
      sweepDeg: 180,
      t: 12,
    },
    density: 7850,
    // A = (180/360) × 4.536·π = 2.268·π m²; m = 213.6456·π = 671.187 kg
    expected: { finishedKg: 213.6456 * Math.PI, areaM2: 2.268 * Math.PI },
  },
  {
    name: 'radial line r 0 → 500 reproduces disc Ø1000 × 10; sweep defaults to 360°',
    kind: 'revolve',
    params: {
      profile: [
        [0, 0],
        [500, 0],
      ],
      t: 10,
    },
    density: 7850,
    // r̄ = 250, ℓ = 500 → A = 2π × 0.250 × 0.500 = 0.25·π = π/4 m²; m = 19.625·π = 61.6538 kg
    expected: { finishedKg: 19.625 * Math.PI, areaM2: Math.PI / 4 },
  },
  {
    name: 'conical frustum profile matches the cone primitive (mid-surface given directly)',
    kind: 'revolve',
    params: {
      profile: [
        [805, 0],
        [605, 300],
      ],
      t: 10,
    },
    density: 7850,
    // Δr = 200, Δz = 300 → ℓ = √(200² + 300²) = 360.555 mm; r̄ = 705 mm
    // A = 2π × 0.705 × 0.360555 = 1.41 × 0.360555·π = 0.5083826·π m²
    // m = 1.41 × √0.13·π × 0.010 × 7850 = 110.685 × 0.360555·π = 39.9081·π = 125.375 kg
    expected: { finishedKg: 78.5 * 1.41 * Math.sqrt(0.13) * Math.PI },
  },
  {
    name: 'solid ring (no t): rectangle r 400…500 × z 0…100',
    kind: 'revolve',
    params: {
      profile: [
        [400, 0],
        [500, 0],
        [500, 100],
        [400, 100],
      ],
    },
    density: 7850,
    // A_profile = 100 × 100 = 10 000 mm²; centroid r̄_c = 450 mm
    // V = 2π × 450 × 10 000 = 9·10⁶·π mm³ = 0.009·π m³ (= annulus Ø1000/Ø800 × 100: π/4 × 0.36 × 0.1)
    // m = 0.009·π × 7850 = 70.65·π = 221.954 kg
    expected: { finishedKg: 70.65 * Math.PI, solidVolumeM3: 0.009 * Math.PI },
  },
];
