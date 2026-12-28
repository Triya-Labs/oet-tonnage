// section (KERNEL §1): kg/m from the section dataset row by designation; mass = L·kg/m.
// The row is a synthetic stub, not a shipped dataset value.
import type { PrimitiveFixture } from './types';

export const section: PrimitiveFixture[] = [
  {
    name: 'stub section 25 kg/m × 6000 L',
    kind: 'section',
    params: { designation: 'STUB 200', L: 6000 },
    sectionRow: { kgPerM: 25 },
    // m = 6.000 × 25 = 150 kg
    expected: { finishedKg: 150, kgPerM: 25, lengthM: 6 },
  },
  {
    name: 'two legs (qty 2)',
    kind: 'section',
    params: { designation: 'STUB 200', L: 2500 },
    qty: 2,
    sectionRow: { kgPerM: 25 },
    // per leg 2.500 × 25 = 62.5 kg; × 2 = 125 kg; length 5 m
    expected: { finishedKg: 125, lengthM: 5 },
  },
  {
    name: 'known weight per metre: 5 kg/m × 2400',
    kind: 'section',
    params: { kgPerM: 5, L: 2400 },
    density: 7850,
    // 5 × 2.4 = 12 kg, whatever the density
    expected: { finishedKg: 12, lengthM: 2.4, kgPerM: 5 },
  },
];
