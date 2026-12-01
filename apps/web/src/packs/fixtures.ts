// Test fixtures for standard packs (ADR-0053). `tabledPart` is a one-primitive part whose mass is its `kg` input,
// driven by its own table `lug_kg` (row 0 → 50 kg); `testPack` replaces that table (row 0 → 80 kg) and carries a
// part of its own (`acme.pad`, 30 kg). So the weight checks are plain arithmetic: n × kg.
import type { Pack, Part } from '@oet/tonnage-core';
import { testPart } from '../library/fixtures';

export function tabledPart(over: Partial<Part> = {}): Part {
  return testPart({
    inputs: [
      { name: 'n', unit: 'count', default: 1 },
      { name: 'kg', unit: 'kg', default: 10 },
    ],
    tables: [{ name: 'lug_kg', keyInput: 'n', mode: 'step', rows: [{ key: 0, values: { kg: 50 } }] }],
    ...over,
  });
}

export function testPack(over: Partial<Pack> = {}): Pack {
  return {
    id: 'acme-supports',
    name: 'ACME supports',
    version: '1.0.0',
    parts: [
      testPart({
        id: 'acme.pad',
        name: 'ACME pad',
        scope: 'library',
        inputs: [{ name: 'kg', unit: 'kg', default: 30 }],
      }),
    ],
    tables: [{ name: 'lug_kg', keyInput: 'n', mode: 'step', rows: [{ key: 0, values: { kg: 80 } }] }],
    attribution: 'Test fixture, no real company standard.',
    license: 'MIT',
    ...over,
  };
}
