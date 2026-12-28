// Ready parts to start from (M9 step 4, ADR-0132): the four parts engineers named first. Each is entered the way a user
// would, as text in the boxes, so it reads back as formulas that can be changed.
import type { BindingValues, Part, PartInput } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import {
  addPiece,
  addSize,
  namedSizes,
  numberText,
  readText,
  roundSize,
  rowsOf,
  startPiece,
  unitsOf,
  withSize,
} from './sheet';
import { shapeByKey } from './shapes';

export const EXAMPLES = ['chimney-tray', 'vortex-breaker', 'packing-support', 'internal-dome'] as const;
export type ExampleKey = (typeof EXAMPLES)[number];

interface ExamplePiece {
  shape: string;
  name: string;
  /** Text of the boxes that differ from the start; `{60}` is 60 mm as a round size in the part's units. */
  sizes: Readonly<Record<string, string>>;
  qty: string;
}

interface Example {
  category: Part['category'];
  sizes?: readonly { label: string; unit: PartInput['unit']; text: string }[];
  pieces: readonly ExamplePiece[];
}

/** Sections by where the part is made: an Indian channel in a metric part, an American one in an inch part. */
const CHANNEL = {
  metric: { deep: 'ISMC 200', shallow: 'ISMC 150' },
  imperial: { deep: 'C8X11.5', shallow: 'C6X8.2' },
} as const;

const EXAMPLE: Readonly<Record<ExampleKey, Example>> = {
  'chimney-tray': {
    category: 'welded-internal',
    sizes: [
      { label: 'Number of risers', unit: 'count', text: '12' },
      { label: 'Riser OD', unit: 'mm', text: '{212}' },
    ],
    pieces: [
      { shape: 'disc', name: 'Deck plate', sizes: { d: '=Shell ID - {60}', t: '{6}' }, qty: '1' },
      {
        shape: 'disc',
        name: 'Holes for the risers',
        sizes: { d: '=Riser OD - {12}', t: '{6}' },
        qty: '=-Number of risers',
      },
      {
        shape: 'cylinder',
        name: 'Risers',
        sizes: { d: '=Riser OD', t: '{6}', L: '{350}' },
        qty: '=Number of risers',
      },
      {
        shape: 'ring',
        name: 'Support ring',
        sizes: { od: '=Shell ID', id: '=Shell ID - {150}', t: '{12}' },
        qty: '1',
      },
      {
        shape: 'section',
        name: 'Support beams',
        sizes: { designation: 'deep', L: '=Shell ID - {200}' },
        qty: '2',
      },
    ],
  },
  'vortex-breaker': {
    category: 'welded-internal',
    sizes: [{ label: 'Outlet dia', unit: 'mm', text: '{200}' }],
    pieces: [
      { shape: 'pipe', name: 'Pipe', sizes: { nps: '4', schedule: '40', L: '=Outlet dia' }, qty: '1' },
      {
        shape: 'plate',
        name: 'Cross plates',
        sizes: { h: '=2*Outlet dia', w: '=Outlet dia', t: '{10}' },
        qty: '2',
      },
    ],
  },
  'packing-support': {
    category: 'welded-internal',
    pieces: [
      {
        shape: 'ring',
        name: 'Ring',
        sizes: { od: '=Shell ID', id: '=Shell ID - {100}', t: '{12}' },
        qty: '1',
      },
      {
        shape: 'section',
        name: 'Beams',
        sizes: { designation: 'shallow', L: '=Shell ID - {100}' },
        qty: '2',
      },
    ],
  },
  'internal-dome': {
    category: 'welded-internal',
    pieces: [
      {
        shape: 'dome',
        name: 'Dome',
        sizes: { R: '=2*Shell ID', d_bot: '=Shell ID', d_top: '=Shell ID/2', t: '{12}' },
        qty: '1',
      },
    ],
  },
};

const mm = (text: string, part: Part): string =>
  text.replace(/\{([\d.]+)\}/g, (_m, n: string) =>
    numberText(roundSize(Number(n), part), 'length', unitsOf(part)),
  );

/** `part` (an empty one) filled with the example. */
export function withExample(part: Part, key: ExampleKey, bindings: BindingValues): Part {
  const e = EXAMPLE[key];
  let next: Part = {
    ...part,
    name: t(`customPart.example.${key}` as StringKey),
    category: e.category,
  };
  const read = (text: string, unit: Parameters<typeof readText>[1]) => {
    const r = readText(mm(text, next), unit, next, namedSizes(next, ALL_SIZES), { negative: true });
    if (!r.ok) throw new Error(`${key}: ${text}: ${r.message}`);
    return r.value;
  };
  for (const s of e.sizes ?? [])
    next = addSize(next, s.label, s.unit, read(s.text, s.unit === 'mm' ? 'length' : 'count'), bindings);
  for (const p of e.pieces) {
    let piece = { ...startPiece(next, p.shape, bindings, ''), note: p.name, qty: read(p.qty, 'count') };
    for (const f of shapeByKey(p.shape)!.fields) {
      const text = p.sizes[f.key];
      if (text === undefined) continue;
      const row = rowsOf({ ...next, primitives: [piece], parts: [] })[0]!;
      if (row.type !== 'shape') continue;
      const value =
        f.unit === 'section'
          ? CHANNEL[unitsOf(next)][text as 'deep' | 'shallow']
          : f.unit === 'nps' || f.unit === 'schedule'
            ? text
            : read(text, f.unit);
      piece = withSize(row, f.key, value) as typeof piece;
    }
    next = addPiece(next, piece, bindings);
  }
  return next;
}

/** An example names the shell even on equipment that has none; it then starts at the size's own number. */
const ALL_SIZES: BindingValues = { 'shell.ID': 1, 'shell.OD': 1, 'shell.t': 1, 'body.length': 1 };
