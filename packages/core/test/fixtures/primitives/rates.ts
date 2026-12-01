// fixed, area, volume (KERNEL §1): a looked-up or entered mass, or a rate × quantity. No density.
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
];
