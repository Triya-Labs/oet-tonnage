// A standard pack file for the M4 item 4 e2e and screenshot specs (ADR-0053). TEST INPUT, no real company
// standard: its `saddle_arcs` table replaces the built-in saddle set's (arc → k_chord), so every saddle arc takes
// k_chord 0.707107 (the sin 45° of a 90° arc) and the saddle webs and base plates get narrower; it also carries
// one fixed-mass part of its own.
export const PACK = {
  id: 'acme-saddles',
  name: 'ACME saddle standard',
  version: '1.0.0',
  attribution: 'Test fixture for Tonnage e2e, no real company standard.',
  license: 'MIT',
  parts: [
    {
      id: 'acme.nameplate-bracket',
      name: 'ACME nameplate bracket',
      version: '1.0.0',
      scope: 'library',
      inputs: [{ name: 'kg', unit: 'kg', default: 4 }],
      primitives: [{ id: 'mass', kind: 'fixed', params: { kg: 'kg' }, qty: 1 }],
      category: 'welded-external',
      tags: [],
    },
  ],
  tables: [
    { name: 'saddle_arcs', keyInput: 'arc', mode: 'step', rows: [{ key: 0, values: { k_chord: 0.707107 } }] },
  ],
};

export function packFile(pack: unknown = PACK, name = 'acme-saddles.json') {
  return { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack, null, 2)) };
}

/** The same pack laid out as oet-datasets keeps it: `pack.json` naming `tables/saddle_arcs.csv`, plus that CSV file. */
export function csvPackFiles() {
  const pack = {
    ...PACK,
    tables: [{ name: 'saddle_arcs', keyInput: 'arc', mode: 'step', csv: 'tables/saddle_arcs.csv' }],
  };
  return [
    packFile(pack, 'pack.json'),
    {
      name: 'saddle_arcs.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('# Test fixture, no real company standard\narc (deg),k_chord\n0,0.707107\n'),
    },
  ];
}
