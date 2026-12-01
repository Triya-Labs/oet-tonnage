// Part fixtures for parts/ tests (docs/KERNEL.md §15, PRD §12).
//
// These parts are TEST INPUTS with made-up dimensions, not shipped built-in parts: the real built-ins are
// authored in M2 item 7. Every expected value derived from them is worked by hand in the test that uses it.
import type { LookupTable, Pack, Part } from '../../src/index';

/**
 * A saddle-like part: dimensions scale with the bound shell OD and thickness; a step table keyed on `D`
 * drives `h_web` and `ribs`.
 *
 *   web   plate-rect  w = 0.3*D        h = h_web   t = max(t_shell, 8)   qty  1
 *   base  plate-rect  w = 0.3*D + 50   h = 200     t = max(t_shell, 8)   qty  1
 *   ribs  fixed       kg = ribs*3.5                                       qty  1
 *   hole  plate-circle d = 50                       t = max(t_shell, 8)   qty −2  (two bolt holes)
 */
export const SADDLE_TABLE: LookupTable = {
  name: 'saddle_dims',
  keyInput: 'D',
  mode: 'step',
  rows: [
    { key: 1000, values: { h_web: 250, ribs: 2 } },
    { key: 2000, values: { h_web: 350, ribs: 3 } },
    { key: 2800, values: { h_web: 450, ribs: 4 } },
  ],
};

export const SADDLE: Part = {
  id: 'test-saddle',
  name: 'Test saddle',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [
    { name: 'D', unit: 'mm', default: 2000, binding: 'shell.OD' },
    { name: 't_shell', unit: 'mm', default: 10, binding: 'shell.t' },
    { name: 'h_web', unit: 'mm', default: 300 },
    { name: 'ribs', unit: 'count', default: 2 },
  ],
  tables: [SADDLE_TABLE],
  primitives: [
    { id: 'web', kind: 'plate-rect', params: { w: '0.3*D', h: 'h_web', t: 'max(t_shell, 8)' }, qty: 1 },
    { id: 'base', kind: 'plate-rect', params: { w: '0.3*D + 50', h: 200, t: 'max(t_shell, 8)' }, qty: 1 },
    { id: 'ribs', kind: 'fixed', params: { kg: 'ribs*3.5' }, qty: 1, note: 'rib set' },
    { id: 'hole', kind: 'plate-circle', params: { d: 50, t: 'max(t_shell, 8)' }, qty: -2 },
  ],
  category: 'support',
  tags: ['saddle'],
};

/** A lug whose plate thickness comes from an exact-match table keyed on a rating class. */
export const LUG: Part = {
  id: 'test-lug',
  name: 'Test lug',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [
    { name: 'cls', unit: 'none', default: 150 },
    { name: 't', unit: 'mm', default: 20 },
  ],
  tables: [
    {
      name: 'lug_t',
      keyInput: 'cls',
      mode: 'exact',
      rows: [
        { key: 150, values: { t: 10 } },
        { key: 300, values: { t: 16 } },
      ],
    },
  ],
  primitives: [{ id: 'plate', kind: 'plate-rect', params: { w: 100, h: 200, t: 't' }, qty: 1 }],
  category: 'welded-external',
  tags: [],
};

/** A nozzle-reinforcement-like part: pipe primitive whose NPS is bound to the nozzle, and a revolve profile. */
export const NECK: Part = {
  id: 'test-neck',
  name: 'Test neck',
  version: '1.0.0',
  scope: 'library',
  inputs: [
    { name: 'NPS', unit: 'none', default: 2, binding: 'nozzle.NPS' },
    { name: 'L', unit: 'mm', default: 300 },
    { name: 'R', unit: 'mm', default: 100 },
  ],
  primitives: [
    { id: 'neck', kind: 'pipe', params: { nps: 'NPS', schedule: '40', L: 'L' }, qty: 1 },
    { id: 'neck2', kind: 'pipe', params: { nps: '1 1/2', schedule: 'XS', L: 100 }, qty: 1 },
    {
      id: 'ring',
      kind: 'revolve',
      params: {
        profile: [
          ['R', 0],
          ['R + 10', 0],
          ['R + 10', 'L/10'],
          ['R', 'L/10'],
        ],
      },
      qty: 1,
    },
    { id: 'sec', kind: 'section', params: { designation: 'ISMC 100', L: 'L' }, qty: 1 },
  ],
  category: 'nozzle',
  tags: [],
};

/** A pack whose `saddle_dims` table replaces the saddle part's own (company standard as data, PRD §12.5). */
export const PACK: Pack = {
  id: 'acme-supports',
  name: 'ACME supports',
  version: '1.2.0',
  parts: [
    {
      ...LUG,
      id: 'acme-lug',
      name: 'ACME lug',
      scope: 'library',
      tables: [],
    },
  ],
  tables: [
    {
      name: 'saddle_dims',
      keyInput: 'D',
      mode: 'step',
      rows: [
        { key: 0, values: { h_web: 600, ribs: 6 } },
        { key: 4000, values: { h_web: 700, ribs: 8 } },
      ],
    },
  ],
  attribution: 'Fixture pack, no real company standard.',
};
