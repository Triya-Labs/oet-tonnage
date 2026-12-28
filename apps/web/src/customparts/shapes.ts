// The shapes of the custom part sheet (M9 step 4, ADR-0132): what an engineer picks, the sizes each asks for, and the
// kernel primitive a piece becomes. A shape only says how to ask and how to store; `geometry/` weighs the primitive.
import type { ParamValue, PartPrimitive, PrimitiveKind } from '@oet/tonnage-core';
import type { StringKey } from '../app/i18n';

/** What a size box holds. Numbers are stored in SI units whatever the part is shown in. */
export type FieldUnit =
  | 'length'
  | 'count'
  | 'deg'
  | 'kg'
  | 'kgPerM'
  | 'kgPerM2'
  | 'kgPerM3'
  | 'm2'
  | 'm3'
  /** One of a few words, `options`. */
  | 'choice'
  /** A steel section of the data book. */
  | 'section'
  | 'nps'
  | 'schedule';

/** A size as stored: a number (SI), an expression over the part's inputs, or the word of a list. */
export type FieldValue = number | string;
export type Values = Readonly<Record<string, FieldValue>>;

export interface Field {
  key: string;
  label: StringKey;
  unit: FieldUnit;
  /** Options of a `choice`; the first is the usual one. */
  options?: readonly { value: string | number; label: StringKey }[];
  /** Names this box by another one's choice: Outside dia or Inside dia. */
  labelBy?: { key: string; labels: Readonly<Record<string, StringKey>> };
  /** May be left blank. */
  optional?: true;
  start?: Start;
}

/** A starting size: a number (mm, count, kg …), a share of the shell ID, or the shell ID less a number of mm. */
export type Start = number | string | { shell: number; less?: number };

export const SHAPE_GROUPS = ['plates', 'rolled', 'bars', 'steel', 'weight'] as const;
export type ShapeGroup = (typeof SHAPE_GROUPS)[number];

export interface Shape {
  key: string;
  group: ShapeGroup;
  /** Outline of its button, in a 52 × 44 box. */
  icon: string;
  fields: readonly Field[];
  build: (v: Values) => { kind: PrimitiveKind; params: Record<string, ParamValue> };
  /** The sizes of a stored piece, or undefined when it is not this shape. */
  read: (p: Pick<PartPrimitive, 'kind' | 'params'>) => Values | undefined;
}

type Params = Record<string, ParamValue>;
const isScalar = (v: ParamValue | undefined): v is FieldValue =>
  typeof v === 'number' || typeof v === 'string';
const same = (a: Params, b: Params): boolean => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]))
  );
};

const len = (key: string, label: StringKey, start: Start): Field => ({ key, label, unit: 'length', start });
const T = (start = 10): Field => len('t', 'customPart.f.t', start);
const L = (start: Start = 1000): Field => len('L', 'customPart.f.length', start);
const count = (key: string, label: StringKey, start: number): Field => ({ key, label, unit: 'count', start });
const deg = (key: string, start: number): Field => ({
  key,
  label: 'customPart.f.angle',
  unit: 'deg',
  start,
});

/** The diameter box and, before it, whether it is the outside or the inside one. */
const measured = (key: string, start: Start, outside: StringKey, inside: StringKey): Field[] => [
  {
    key: 'basis',
    label: 'customPart.f.basis',
    unit: 'choice',
    options: [
      { value: 'OD', label: 'customPart.f.od' },
      { value: 'ID', label: 'customPart.f.id' },
    ],
  },
  { ...len(key, outside, start), labelBy: { key: 'basis', labels: { OD: outside, ID: inside } } },
];
const dia = (start: Start) => measured('d', start, 'customPart.f.od', 'customPart.f.id');

/** A shape whose boxes are the primitive's own params, with `fixed` ones that never change. */
function plain(
  key: string,
  group: ShapeGroup,
  icon: string,
  kind: PrimitiveKind,
  fields: readonly Field[],
  fixed: Params = {},
): Shape {
  return {
    key,
    group,
    icon,
    fields,
    build: (v) => {
      const params: Params = { ...fixed };
      for (const f of fields) if (v[f.key] !== undefined) params[f.key] = v[f.key]!;
      return { kind, params };
    },
    read: (p) => {
      if (p.kind !== kind) return undefined;
      for (const [k, x] of Object.entries(fixed)) if (p.params[k] !== x) return undefined;
      const out: Record<string, FieldValue> = {};
      for (const [k, x] of Object.entries(p.params)) {
        if (k in fixed) continue;
        if (!isScalar(x) || !fields.some((f) => f.key === k)) return undefined;
        out[k] = x;
      }
      for (const f of fields) {
        if (out[f.key] !== undefined || f.optional) continue;
        // A stored part without the word (`basis` left out) means the kernel's own default.
        if (f.key === 'basis') out['basis'] = 'ID';
        else if (f.key === 'halfPipe') out['halfPipe'] = 0;
        else return undefined;
      }
      return out;
    },
  };
}

type Corner = readonly [string | 0, string | 0];
/** A flat plate whose corners are its own sizes: `['B', 'e']` is the point (Base, Edge). */
function cornered(
  key: string,
  icon: string,
  sizes: readonly Field[],
  corners: readonly Corner[],
  t = 10,
): Shape {
  const build = (v: Values) => {
    const at = (c: string | 0): FieldValue => (c === 0 ? 0 : v[c]!);
    return {
      kind: 'plate-polygon' as const,
      params: { points: corners.map(([x, y]) => [at(x), at(y)] as [FieldValue, FieldValue]), t: v['t']! },
    };
  };
  return {
    key,
    group: 'plates',
    icon,
    fields: [...sizes, T(t)],
    build,
    read: (p) => {
      const pts = p.params['points'];
      const thickness = p.params['t'];
      if (p.kind !== 'plate-polygon' || !Array.isArray(pts) || !isScalar(thickness)) return undefined;
      if (pts.length !== corners.length) return undefined;
      const v: Record<string, FieldValue> = { t: thickness };
      corners.forEach(([x, y], i) => {
        if (x !== 0) v[x] ??= pts[i]![0];
        if (y !== 0) v[y] ??= pts[i]![1];
      });
      return same(build(v).params, p.params) ? v : undefined;
    },
  };
}

export type OutlinePoint = readonly [FieldValue, FieldValue];
/** What an own outline is made into. */
export const OUTLINE_USES = ['plate', 'bar', 'turned'] as const;
export type OutlineUse = (typeof OUTLINE_USES)[number];

export const SHAPES: readonly Shape[] = [
  // Plates
  plain('plate', 'plates', 'M6 12H40L46 6V30L40 36H6ZM40 12V36M6 12L12 6H46', 'plate-rect', [
    len('h', 'customPart.f.length', 1000),
    len('w', 'customPart.f.width', 500),
    T(),
  ]),
  plain('disc', 'plates', 'M26 4A18 18 0 1 0 26 40A18 18 0 1 0 26 4Z', 'plate-circle', [
    len('d', 'customPart.f.dia', 300),
    T(),
  ]),
  plain(
    'ring',
    'plates',
    'M26 4A18 18 0 1 0 26 40A18 18 0 1 0 26 4ZM26 13A9 9 0 1 1 26 31A9 9 0 1 1 26 13Z',
    'annulus',
    [
      len('od', 'customPart.f.od', { shell: 1, less: 10 }),
      len('id', 'customPart.f.id', { shell: 1, less: 150 }),
      T(),
    ],
  ),
  plain('part-ring', 'plates', 'M6 30A22 22 0 0 1 46 30L36 34A11 11 0 0 0 16 34Z', 'annulus', [
    len('od', 'customPart.f.od', { shell: 1 }),
    len('id', 'customPart.f.id', { shell: 1, less: 150 }),
    deg('sweepDeg', 90),
    T(),
  ]),
  plain('cut-disc', 'plates', 'M12 12H40A18 18 0 1 1 12 12Z', 'plate-circle', [
    len('d', 'customPart.f.dia', { shell: 1, less: 10 }),
    len('cut', 'customPart.f.cut', { shell: 0.25 }),
    T(),
  ]),
  cornered(
    'triangle',
    'M10 6V38H44Z',
    [len('H', 'customPart.f.height', 200), len('B', 'customPart.f.base', 150)],
    [
      [0, 0],
      ['B', 0],
      [0, 'H'],
    ],
  ),
  cornered(
    'gusset',
    'M10 6H20L44 30V38H10Z',
    [
      len('H', 'customPart.f.height', 250),
      len('B', 'customPart.f.base', 200),
      len('e', 'customPart.f.edge', 25),
    ],
    [
      [0, 0],
      ['B', 0],
      ['B', 'e'],
      ['e', 'H'],
      [0, 'H'],
    ],
  ),
  cornered(
    'taper',
    'M16 8H30L46 38H16Z',
    [
      len('B', 'customPart.f.longSide', 400),
      len('b', 'customPart.f.shortSide', 200),
      len('H', 'customPart.f.height', 300),
    ],
    [
      [0, 0],
      ['B', 0],
      ['b', 'H'],
      [0, 'H'],
    ],
  ),

  // Rolled and dished
  plain(
    'cylinder',
    'rolled',
    'M10 10V34C10 42 42 42 42 34V10M10 10C10 2 42 2 42 10C42 18 10 18 10 10Z',
    'cylinder',
    [...dia(300), T(6), L(400)],
  ),
  plain(
    'half-pipe',
    'rolled',
    'M6 32A20 20 0 0 1 46 32H40A14 14 0 0 0 12 32Z',
    'cylinder',
    [...dia(219.1), T(8), L()],
    { sweepDeg: 180 },
  ),
  plain('cone', 'rolled', 'M18 8L6 36C6 42 46 42 46 36L34 8M18 8C18 4 34 4 34 8C34 12 18 12 18 8Z', 'cone', [
    ...measured('d1', 600, 'customPart.f.largeOd', 'customPart.f.largeId'),
    len('d2', 'customPart.f.smallDia', 200),
    len('h', 'customPart.f.height', 200),
    T(6),
  ]),
  plain('dished-end', 'rolled', 'M6 34C6 14 46 14 46 34H42C42 19 10 19 10 34Z', 'head', [
    {
      key: 'type',
      label: 'customPart.f.headType',
      unit: 'choice',
      options: [
        { value: 'head-ellip', label: 'customPart.o.ellip' },
        { value: 'head-tori', label: 'customPart.o.tori' },
      ],
    },
    ...dia(600),
    T(),
    len('sf', 'customPart.f.straight', 40),
  ]),
  plain(
    'half-sphere',
    'rolled',
    'M6 34A20 20 0 0 1 46 34H42A16 16 0 0 0 10 34Z',
    'head',
    [...dia(600), T()],
    { type: 'head-hemi', sf: 0 },
  ),
  plain(
    'dome',
    'rolled',
    'M6 32C12 18 18 14 22 13V18C17 20 13 24 10 34ZM46 32C40 18 34 14 30 13V18C35 20 39 24 42 34Z',
    'sphere-zone',
    [
      len('R', 'customPart.f.domeRadius', { shell: 2 }),
      len('d_bot', 'customPart.f.od', { shell: 1 }),
      len('d_top', 'customPart.f.hole', { shell: 0.5 }),
      T(),
    ],
  ),
  plain('curved-plate', 'rolled', 'M8 14C18 4 34 4 44 14V36C34 26 18 26 8 36Z', 'cylinder', [
    {
      key: 'basis',
      label: 'customPart.f.basis',
      unit: 'choice',
      options: [
        { value: 'OD', label: 'customPart.f.outsideR' },
        { value: 'ID', label: 'customPart.f.insideR' },
      ],
    },
    {
      ...len('r', 'customPart.f.outsideR', { shell: 0.5 }),
      labelBy: { key: 'basis', labels: { OD: 'customPart.f.outsideR', ID: 'customPart.f.insideR' } },
    },
    deg('sweepDeg', 60),
    T(),
    L(),
  ]),
  plain(
    'spiral',
    'rolled',
    'M23 4H29V40H23ZM6 12C16 6 36 6 46 14C36 20 16 18 6 12ZM6 28C16 22 36 22 46 30C36 36 16 34 6 28Z',
    'helicoid',
    [
      len('od', 'customPart.f.od', 600),
      len('id', 'customPart.f.id', 100),
      len('pitch', 'customPart.f.pitch', 400),
      count('turns', 'customPart.f.turns', 2),
      T(),
    ],
  ),
  plain('bend', 'rolled', 'M8 40V28A20 20 0 0 1 28 8H44V20H28A8 8 0 0 0 20 28V40Z', 'torus', [
    len('od', 'customPart.f.od', 168.3),
    len('wall', 'customPart.f.t', 7.11),
    len('bendR', 'customPart.f.bendR', 229),
    deg('angleDeg', 90),
  ]),
  plain('coil', 'rolled', 'M6 9C20 1 46 7 46 13C46 19 6 15 6 21C6 27 46 23 46 29C46 35 20 37 6 33', 'torus', [
    {
      key: 'halfPipe',
      label: 'customPart.f.coilOf',
      unit: 'choice',
      options: [
        { value: 0, label: 'customPart.o.fullPipe' },
        { value: 1, label: 'customPart.o.halfPipe' },
      ],
    },
    len('od', 'customPart.f.pipeOd', 60.3),
    len('wall', 'customPart.f.t', 3.91),
    len('Dm', 'customPart.f.coilDia', { shell: 1, less: 200 }),
    len('pitch', 'customPart.f.pitch', 120),
    count('turns', 'customPart.f.turns', 10),
  ]),

  // Bars
  plain(
    'round-bar',
    'bars',
    'M8 26L36 10A6 6 0 0 1 44 20L16 36A6 6 0 0 1 8 26Z',
    'bar',
    [len('d', 'customPart.f.dia', 16), L()],
    { shape: 'round' },
  ),
  plain(
    'flat-bar',
    'bars',
    'M6 26L38 10L46 16L14 32ZM14 32V36L46 20V16M6 26V30L14 36',
    'bar',
    [len('w', 'customPart.f.width', 50), T(6), L()],
    { shape: 'flat' },
  ),
  plain(
    'square-bar',
    'bars',
    'M6 24H18V36H6ZM6 24L30 8H42L18 24M42 8V20L18 36',
    'bar',
    [len('w', 'customPart.f.side', 20), L()],
    { shape: 'square' },
  ),
  plain(
    'bar-ring',
    'bars',
    'M26 5A17 17 0 1 0 26 39A17 17 0 1 0 26 5ZM26 10A12 12 0 1 1 26 34A12 12 0 1 1 26 10Z',
    'bar',
    [len('d', 'customPart.f.barDia', 20), len('Dm', 'customPart.f.ringDia', { shell: 1, less: 100 })],
    { shape: 'round' },
  ),
  plain(
    'flat-ring',
    'bars',
    'M8 12C8 4 44 4 44 12V30C44 38 8 38 8 30ZM8 12C8 20 44 20 44 12',
    'bar',
    [len('w', 'customPart.f.width', 50), T(6), len('Dm', 'customPart.f.ringDia', { shell: 1, less: 100 })],
    { shape: 'flat' },
  ),

  // Steel sections and pipe
  plain('section', 'steel', 'M10 6H42V12H29V32H42V38H10V32H23V12H10Z', 'section', [
    { key: 'designation', label: 'customPart.f.section', unit: 'section' },
    L(),
  ]),
  plain(
    'pipe',
    'steel',
    'M26 5A17 17 0 1 0 26 39A17 17 0 1 0 26 5ZM26 10A12 12 0 1 1 26 34A12 12 0 1 1 26 10Z',
    'pipe',
    [
      { key: 'nps', label: 'customPart.f.nps', unit: 'nps', start: '4' },
      { key: 'schedule', label: 'customPart.f.schedule', unit: 'schedule', start: '40' },
      L(),
    ],
  ),
  plain(
    'tee',
    'steel',
    'M8 8H44V14H29V38H23V14H8Z',
    'bar',
    [len('w', 'customPart.f.flange', 100), len('h', 'customPart.f.totalHeight', 100), T(8), L()],
    { shape: 'tee' },
  ),
  plain(
    'box',
    'steel',
    'M10 6H42V38H10ZM16 12V32H36V12Z',
    'bar',
    [len('w', 'customPart.f.width', 100), len('h', 'customPart.f.height', 100), T(6), L()],
    { shape: 'box' },
  ),

  // By weight
  plain('known', 'weight', 'M20 12A6 6 0 1 1 32 12M14 12H38L44 38H8Z', 'fixed', [
    { key: 'kg', label: 'customPart.f.weight', unit: 'kg', start: 25 },
  ]),
  plain('per-length', 'weight', 'M6 20H46V28H6ZM6 12V16M46 12V16M6 14H46', 'section', [
    { key: 'kgPerM', label: 'customPart.f.perLength', unit: 'kgPerM', start: 5 },
    L(),
  ]),
  plain('per-area', 'weight', 'M8 8H44V36H8ZM20 8V36M32 8V36M8 22H44', 'area', [
    { key: 'kgPerM2', label: 'customPart.f.perArea', unit: 'kgPerM2', start: 30 },
    { key: 'areaM2', label: 'customPart.f.area', unit: 'm2', start: 1 },
  ]),
  plain('filling', 'weight', 'M10 8V36H42V8M10 18C18 14 24 22 32 18S42 18 42 18', 'volume', [
    { key: 'kgPerM3', label: 'customPart.f.density', unit: 'kgPerM3', start: 800 },
    { key: 'volumeM3', label: 'customPart.f.volume', unit: 'm3', start: 1 },
  ]),
];

/** Own outline: its corners are typed as a list of points. */
export const OUTLINE = 'outline';
export const OUTLINE_ICON = 'M8 34L14 10L28 16L40 6L46 26L30 38Z';
const OUTLINE_KINDS: Readonly<Record<OutlineUse, { kind: PrimitiveKind; points: string; size?: Field }>> = {
  plate: { kind: 'plate-polygon', points: 'points', size: T() },
  bar: { kind: 'extrude', points: 'profile', size: L() },
  turned: { kind: 'revolve', points: 'profile' },
};
export const outlineSize = (use: OutlineUse): Field | undefined => OUTLINE_KINDS[use].size;

export interface Outline {
  use: OutlineUse;
  points: readonly OutlinePoint[];
  /** Thickness of a plate, length of a bar. */
  size?: FieldValue;
}

export function buildOutline(o: Outline): { kind: PrimitiveKind; params: Params } {
  const { kind, points, size } = OUTLINE_KINDS[o.use];
  return {
    kind,
    params: {
      [points]: o.points.map(([x, y]) => [x, y]),
      ...(size ? { [size.key]: o.size ?? (size.start as number) } : {}),
    },
  };
}

export function readOutline(p: Pick<PartPrimitive, 'kind' | 'params'>): Outline | undefined {
  for (const use of OUTLINE_USES) {
    const { kind, points, size } = OUTLINE_KINDS[use];
    const list = p.params[points];
    if (p.kind !== kind || !Array.isArray(list)) continue;
    const s = size && p.params[size.key];
    const extra = Object.keys(p.params).filter((k) => k !== points && k !== size?.key);
    if (extra.length > 0 || (size && !isScalar(s))) return undefined;
    return { use, points: list, ...(isScalar(s) ? { size: s } : {}) };
  }
  return undefined;
}

const BY_KEY = new Map(SHAPES.map((s) => [s.key, s]));
export const shapeByKey = (key: string | undefined): Shape | undefined => (key ? BY_KEY.get(key) : undefined);

/** The shape a stored piece is shown as: the one it was entered as, else the first whose sizes describe it. */
export function shapeOf(p: PartPrimitive): { shape: Shape; values: Values } | undefined {
  const tagged = shapeByKey(p.shape);
  for (const shape of tagged ? [tagged, ...SHAPES] : SHAPES) {
    const values = shape.read(p);
    if (values) return { shape, values };
  }
  return undefined;
}
