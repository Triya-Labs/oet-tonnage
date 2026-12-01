// fixed, area, volume (KERNEL §1): a looked-up or entered mass, or a rate × quantity. No density, except a
// solid `volume` (no kgPerM3), whose rate is the material density (ADR-0022).
import type { PrimitiveFixture } from './types';

export const fixed: PrimitiveFixture[] = [
  {
    name: 'fixed 120 kg × 2',
    kind: 'fixed',
    params: { kg: 120 },
    qty: 2,
    // 120 × 2 = 240 kg
    expected: { finishedKg: 240, basis: 'fixed 120 kg × 2 = 240 kg' },
  },
];

export const area: PrimitiveFixture[] = [
  {
    name: 'tray deck 12.5 m² × 45 kg/m²',
    kind: 'area',
    params: { areaM2: 12.5, kgPerM2: 45 },
    // 12.5 × 45 = 562.5 kg
    expected: { finishedKg: 562.5, areaM2: 12.5, basis: 'area 12.5 m² × 45 kg/m² → 562.5 kg' },
  },
];

export const volume: PrimitiveFixture[] = [
  {
    name: 'packing bed 3.2 m³ × 450 kg/m³',
    kind: 'volume',
    params: { volumeM3: 3.2, kgPerM3: 450 },
    // 3.2 × 450 = 1440 kg
    expected: { finishedKg: 1440, basis: 'volume 3.2 m³ × 450 kg/m³ → 1,440 kg' },
  },
  {
    name: 'solid 0.0125 m³ of material at ρ 8000 (no kgPerM3)',
    kind: 'volume',
    params: { volumeM3: 0.0125 },
    density: 8000,
    // 0.0125 × 8000 = 100 kg; the solid volume is the material volume
    expected: {
      finishedKg: 100,
      solidVolumeM3: 0.0125,
      basis: 'solid 0.0125 m³, ρ 8000 → 100 kg',
    },
  },
  {
    name: 'solid with a reported area and an ordered (blank) volume, × 2',
    kind: 'volume',
    params: { volumeM3: 0.0125, areaM2: 1.5, orderedVolumeM3: 0.015 },
    qty: 2,
    density: 8000,
    // finished 0.0125 × 8000 = 100 kg × 2 = 200 kg; area 1.5 × 2 = 3 m²; solid 0.0125 × 2 = 0.025 m³
    // ordered 0.015 × 8000 = 120 kg × 2 = 240 kg
    expected: {
      finishedKg: 200,
      areaM2: 3,
      solidVolumeM3: 0.025,
      orderedKg: 240,
      basis: 'solid 0.0125 m³, ρ 8000 → 100 kg × 2 = 200 kg; ordered 0.015 m³ → 120 kg × 2 = 240 kg',
    },
  },
];
