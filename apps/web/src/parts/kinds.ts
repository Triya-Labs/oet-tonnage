// What each primitive kind takes (docs/KERNEL.md §1 table), for the part authoring screen (PRD §12.6, ADR-0050):
// param names, their units, which are required, and a starting set of params for a new primitive. Descriptive
// only: the kernel's `geometry/` decides what a param means and weighs it. `kinds.test.ts` keeps this list in
// step with the kernel (every listed required param is one the kernel reports missing, and every starting set
// evaluates cleanly).
import { PRIMITIVE_KINDS, type ParamValue, type PrimitiveKind } from '@oet/tonnage-core';

/** Unit a param is authored in. Parts are authored in SI storage units whatever the project shows (KERNEL §1). */
export type ParamUnit =
  'mm' | 'deg' | 'kg' | 'm²' | 'm³' | 'kg/m' | 'kg/m²' | 'kg/m³' | 'count' | 'label' | 'points';

export interface ParamSpec {
  name: string;
  unit: ParamUnit;
  /** Missing → the kernel reports `geometry.param-missing`. Alternatives (cone h | halfAngle) are optional. */
  required: boolean;
}

export interface KindSpec {
  kind: PrimitiveKind;
  params: readonly ParamSpec[];
  /** Params of a new primitive of this kind: small, valid, obviously placeholder values. */
  start: Readonly<Record<string, ParamValue>>;
  /** Whether the kind has a size to draw to scale (rate kinds are drawn as a token). */
  drawn: boolean;
}

const req = (name: string, unit: ParamUnit): ParamSpec => ({ name, unit, required: true });
const opt = (name: string, unit: ParamUnit): ParamSpec => ({ name, unit, required: false });

const SPECS: readonly KindSpec[] = [
  {
    kind: 'plate-rect',
    params: [req('w', 'mm'), req('h', 'mm'), req('t', 'mm')],
    start: { w: 200, h: 100, t: 10 },
    drawn: true,
  },
  {
    kind: 'plate-circle',
    params: [req('d', 'mm'), req('t', 'mm'), opt('cut', 'mm')],
    start: { d: 200, t: 10 },
    drawn: true,
  },
  {
    kind: 'plate-polygon',
    params: [req('points', 'points'), req('t', 'mm')],
    start: {
      points: [
        [0, 0],
        [200, 0],
        [0, 100],
      ],
      t: 10,
    },
    drawn: true,
  },
  {
    kind: 'annulus',
    params: [req('od', 'mm'), req('id', 'mm'), req('t', 'mm'), opt('sweepDeg', 'deg')],
    start: { od: 300, id: 200, t: 10 },
    drawn: true,
  },
  {
    kind: 'cylinder',
    params: [
      opt('d', 'mm'),
      opt('r', 'mm'),
      opt('basis', 'label'),
      req('L', 'mm'),
      req('t', 'mm'),
      opt('sweepDeg', 'deg'),
    ],
    start: { d: 200, L: 300, t: 10 },
    drawn: true,
  },
  {
    kind: 'cone',
    params: [
      req('d1', 'mm'),
      req('d2', 'mm'),
      opt('h', 'mm'),
      opt('halfAngle', 'deg'),
      opt('basis', 'label'),
      req('t', 'mm'),
    ],
    start: { d1: 300, d2: 150, h: 200, t: 10 },
    drawn: true,
  },
  {
    kind: 'sphere-zone',
    params: [
      req('R', 'mm'),
      opt('d_top', 'mm'),
      opt('d_bot', 'mm'),
      opt('z_top', 'mm'),
      opt('z_bot', 'mm'),
      req('t', 'mm'),
    ],
    start: { R: 500, d_top: 0, d_bot: 600, t: 10 },
    drawn: true,
  },
  {
    kind: 'torus',
    params: [
      opt('Dm', 'mm'),
      opt('pitch', 'mm'),
      opt('bendR', 'mm'),
      opt('angleDeg', 'deg'),
      opt('turns', 'count'),
      opt('H', 'mm'),
      opt('kgPerM', 'kg/m'),
      opt('od', 'mm'),
      opt('wall', 'mm'),
      opt('nps', 'label'),
      opt('schedule', 'label'),
      opt('halfPipe', 'count'),
    ],
    start: { Dm: 1000, pitch: 100, turns: 5, od: 60.3, wall: 3.91 },
    drawn: true,
  },
  {
    kind: 'revolve',
    params: [req('profile', 'points'), opt('sweepDeg', 'deg'), opt('t', 'mm')],
    start: {
      profile: [
        [100, 0],
        [200, 0],
        [200, 50],
      ],
      t: 10,
    },
    drawn: true,
  },
  {
    kind: 'extrude',
    params: [req('profile', 'points'), req('L', 'mm'), opt('t', 'mm')],
    start: {
      profile: [
        [0, 0],
        [100, 0],
        [100, 50],
        [0, 50],
      ],
      L: 500,
    },
    drawn: true,
  },
  {
    kind: 'pipe',
    params: [req('nps', 'label'), req('schedule', 'label'), req('L', 'mm')],
    start: { nps: '2', schedule: '40', L: 500 },
    drawn: true,
  },
  {
    kind: 'tube',
    params: [req('od', 'mm'), req('wall', 'mm'), req('L', 'mm')],
    start: { od: 25.4, wall: 2.11, L: 1000 },
    drawn: true,
  },
  {
    kind: 'section',
    params: [opt('designation', 'label'), opt('kgPerM', 'kg/m'), req('L', 'mm')],
    start: { designation: 'ISA 50x50x6', L: 500 },
    drawn: true,
  },
  { kind: 'fixed', params: [req('kg', 'kg')], start: { kg: 10 }, drawn: false },
  {
    kind: 'area',
    params: [req('areaM2', 'm²'), req('kgPerM2', 'kg/m²')],
    start: { areaM2: 1, kgPerM2: 10 },
    drawn: false,
  },
  {
    kind: 'volume',
    params: [
      req('volumeM3', 'm³'),
      opt('kgPerM3', 'kg/m³'),
      opt('areaM2', 'm²'),
      opt('orderedVolumeM3', 'm³'),
    ],
    start: { volumeM3: 0.01, kgPerM3: 1000 },
    drawn: false,
  },
  {
    kind: 'bar',
    params: [
      req('shape', 'label'),
      opt('d', 'mm'),
      opt('w', 'mm'),
      opt('h', 'mm'),
      opt('t', 'mm'),
      opt('L', 'mm'),
      opt('Dm', 'mm'),
    ],
    start: { shape: 'flat', w: 50, t: 10, L: 500 },
    drawn: true,
  },
  {
    kind: 'head',
    params: [
      req('type', 'label'),
      req('d', 'mm'),
      opt('basis', 'label'),
      req('t', 'mm'),
      opt('sf', 'mm'),
      opt('Rc', 'mm'),
      opt('rk', 'mm'),
    ],
    start: { type: 'head-ellip', d: 1000, t: 10, sf: 50 },
    drawn: true,
  },
  {
    kind: 'helicoid',
    params: [req('od', 'mm'), req('id', 'mm'), req('pitch', 'mm'), req('turns', 'count'), req('t', 'mm')],
    start: { od: 600, id: 200, pitch: 400, turns: 2, t: 6 },
    drawn: true,
  },
];

export const KIND_SPECS: ReadonlyMap<PrimitiveKind, KindSpec> = new Map(SPECS.map((s) => [s.kind, s]));

/** Every kind, in the kernel's order. */
export const AUTHORING_KINDS: readonly PrimitiveKind[] = PRIMITIVE_KINDS;

export function kindSpec(kind: PrimitiveKind): KindSpec {
  return KIND_SPECS.get(kind)!;
}

/** Param spec of `name` on `kind`, or undefined when the kind does not take it. */
export function paramSpec(kind: PrimitiveKind, name: string): ParamSpec | undefined {
  return kindSpec(kind).params.find((p) => p.name === name);
}

/** Params read as labels, verbatim (KERNEL §1.1); `nps` too unless it names an input (KERNEL §15.1). */
export const isLabelParam = (kind: PrimitiveKind, name: string): boolean =>
  paramSpec(kind, name)?.unit === 'label';

export const isPointParam = (kind: PrimitiveKind, name: string): boolean =>
  paramSpec(kind, name)?.unit === 'points';

/** Deep copy of a kind's starting params. */
export function startParams(kind: PrimitiveKind): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const [k, v] of Object.entries(kindSpec(kind).start)) {
    out[k] = Array.isArray(v) ? v.map(([a, b]) => [a, b] as [typeof a, typeof b]) : v;
  }
  return out;
}
