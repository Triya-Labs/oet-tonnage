// Test fixtures for the user library (ADR-0049). A one-primitive part whose mass is its `kg` input, so a
// weight check is plain arithmetic: n × kg.
import type { DatasetOverride, MaterialSpec, Part } from '@oet/tonnage-core';

export function testPart(over: Partial<Part> = {}): Part {
  return {
    id: 'acme.lug',
    name: 'ACME lug',
    version: '1.0.0',
    scope: 'project',
    inputs: [{ name: 'kg', unit: 'kg', default: 50 }],
    primitives: [{ id: 'mass', kind: 'fixed', params: { kg: 'kg' }, qty: 1 }],
    category: 'welded-external',
    tags: [],
    ...over,
  };
}

export function testSpec(over: Partial<MaterialSpec> = {}): MaterialSpec {
  return {
    id: 'acme.cs-plate',
    name: 'ACME CS plate',
    familyId: 'carbon-steel',
    form: 'plate',
    density: 7850,
    aliases: ['ACME-CS'],
    scope: 'project',
    ...over,
  };
}

export function testOverride(over: Partial<DatasetOverride> = {}): DatasetOverride {
  return {
    id: '0190a1b2-0000-7000-8000-0000000000aa',
    dataset: 'flange.texasflange',
    key: '6|150|WN',
    values: { kg: 12.5 },
    note: 'vendor drawing',
    ...over,
  };
}
