// Element-stack body builder (docs/KERNEL.md §16.6, ADR-0022, PRD §8.2): the elements of a vessel or exchanger
// body → one pressure-part line each, and the whole-vessel liquid compartment from geometry/heads. Shells,
// spools, cones, skirts and sphere shells are density primitives; a dished or flat head is one solid `volume`
// primitive whose material volume and blank come from `headGeometry` (KERNEL §2.1). Lengths mm, areas m²,
// volumes m³. The builder never computes a weight: geometry/ does, with the material evaluate/ resolves.
import type { Compartment, CompartmentQuery } from '../buckets/liquids';
import { fmtDim, fmtSig } from '../geometry/format';
import {
  HEAD_TYPES,
  headGeometry,
  headOffsetAreaMm2,
  vesselCompartment,
  type HeadBlankFactors,
  type HeadGeometry,
  type HeadInput,
  type HeadType,
  type StackSegment,
  type VesselCompartment,
} from '../geometry/heads';
import type { Element, ElementType, Equipment, ExchangerBody } from '../model/equipment';
import type { DatasetResolver } from '../datasets/resolve';
import { bundleHardwareItems } from '../exchanger/hardware';
import { baffleItems } from '../exchanger/baffles';
import { temaDiagnostics } from '../exchanger/tema';
import { exchangerSideElements, placeBundleItems, tubeBoreM3 } from '../exchanger/sides';
import { tubeBundleItems, type ExchangerTubeGeometry } from '../exchanger/tubes';
import type { Diagnostic, LineItem, LinePosition, Primitive, Provenance } from '../model/lines';
import type { ProjectSettings } from '../model/settings';
import { type Builder, type BuiltItem, customBodyBuilder } from './builders';
import { jacketItems } from './jackets';
import { jointDiagnostics } from './joints';
import { sphereCompartment } from '../geometry/sphere';
import { bodyLayout, type BodyLayout } from './layout';
import { hairpinBodyLiquids } from './hairpin';
import { sphereSupportItems } from './sphere';
import { tankBodyBuilder, tankCompartment } from './tank/index';

/** Display names of element types, for line labels (PRD §8.2). */
export const ELEMENT_TYPE_NAMES: Readonly<Record<ElementType, string>> = Object.freeze({
  'head-hemi': 'Hemispherical head',
  'head-ellip': '2:1 ellipsoidal head',
  'head-tori': 'Torispherical head',
  'head-flat': 'Flat head',
  shell: 'Shell',
  cone: 'Cone',
  skirt: 'Skirt',
  'girth-flange': 'Girth flange',
  spool: 'Spool',
  'sphere-shell': 'Sphere shell',
});

export function isHead(type: ElementType): type is HeadType {
  return (HEAD_TYPES as readonly string[]).includes(type);
}

/** ID, OD and t of an element, mm (DATA-MODEL §3): ID basis → OD = d + 2t; OD basis → ID = d − 2t. */
export function elementDiameters(e: Pick<Element, 'diameterBasis' | 'diameter' | 'thickness'>): {
  id: number;
  od: number;
  t: number;
} {
  const t = e.thickness;
  return e.diameterBasis === 'OD'
    ? { id: e.diameter - 2 * t, od: e.diameter, t }
    : { id: e.diameter, od: e.diameter + 2 * t, t };
}

/** The `HeadInput` of a head element (KERNEL §2.1). */
export function headInput(e: Element & { type: HeadType }): HeadInput {
  const h: HeadInput = { type: e.type, diameter: e.diameter, basis: e.diameterBasis, thickness: e.thickness };
  if (e.straightFlange !== undefined) h.straightFlange = e.straightFlange;
  if (e.crownRadius !== undefined) h.crownRadius = e.crownRadius;
  if (e.knuckleRadius !== undefined) h.knuckleRadius = e.knuckleRadius;
  return h;
}

/** `headGeometry` of a head element with the project plate series (ordered thickness) and blank factors. */
export function elementHeadGeometry(
  e: Element & { type: HeadType },
  settings: Pick<ProjectSettings, 'plateSeriesMm'>,
  blank?: Partial<HeadBlankFactors>,
): HeadGeometry {
  return headGeometry(headInput(e), { sourceId: e.id, plateSeriesMm: settings.plateSeriesMm, blank });
}

/** The dataset holding head blank factors by head type (DATASETS §3, group `heads`; ADR-0026). */
export const HEADS_BLANK_DATASET = 'heads.blank';

const BLANK_COLUMNS: readonly (keyof HeadBlankFactors)[] = [
  'thinningPct',
  'ellipFactor',
  'toriDivisor',
  'toriKnuckleFactor',
  'extraMm',
];

/**
 * Blank factors of one head type from the `heads.blank` row (after pack/library/project overrides), with the
 * row's provenance. Only numeric factor columns are taken; an empty cell keeps the `DEFAULT_HEAD_BLANK` value.
 * Without the dataset or the row, `undefined`: `headGeometry` then uses `DEFAULT_HEAD_BLANK` (KERNEL §2).
 */
export function headBlankFromDatasets(
  datasets: Pick<DatasetResolver, 'row'>,
  type: HeadType,
): { blank: Partial<HeadBlankFactors>; provenance: Provenance } | undefined {
  const r = datasets.row(HEADS_BLANK_DATASET, type);
  if (!r.ok) return undefined;
  const blank: Partial<HeadBlankFactors> = {};
  for (const c of BLANK_COLUMNS) {
    const v = r.value.values[c];
    if (typeof v === 'number' && Number.isFinite(v)) blank[c] = v;
  }
  return { blank, provenance: r.value.provenance };
}

/** Elements outside the pressure envelope (not in the liquid compartment): skirts. */
const OUTSIDE_ENVELOPE: ReadonlySet<ElementType> = new Set(['skirt']);

/**
 * The primitives of one element (KERNEL §16.6). Line id `<elementId>:element`; primitive ids
 * `<lineId>:shell|cone|head|sphere`. Returns `undefined` for an element type with no geometry rule
 * (girth flange), which the caller reports.
 */
function elementPrimitives(
  e: Element,
  lineId: string,
  settings: ProjectSettings,
  diagnostics: Diagnostic[],
  path: string,
  blankFor: (type: HeadType) => Partial<HeadBlankFactors> | undefined = () => undefined,
): Primitive[] | undefined {
  const material = e.materialSpecId === undefined ? {} : { materialSpecId: e.materialSpecId };
  const basis = e.diameterBasis;
  switch (e.type) {
    case 'shell':
    case 'spool':
    case 'skirt': {
      if (e.type === 'skirt' && e.diameter2 !== undefined && e.diameter2 !== e.diameter) {
        const params: Primitive['params'] = { d1: e.diameter, d2: e.diameter2, t: e.thickness, basis };
        if (e.length !== undefined) params['h'] = e.length;
        return [{ id: `${lineId}:cone`, kind: 'cone', params, qty: 1, form: 'plate', ...material }];
      }
      const params: Primitive['params'] = { d: e.diameter, t: e.thickness, basis };
      if (e.length !== undefined) params['L'] = e.length;
      return [{ id: `${lineId}:shell`, kind: 'cylinder', params, qty: 1, form: 'plate', ...material }];
    }
    case 'cone': {
      const params: Primitive['params'] = { d1: e.diameter, t: e.thickness, basis };
      if (e.diameter2 !== undefined) params['d2'] = e.diameter2;
      if (e.length !== undefined) params['h'] = e.length;
      return [{ id: `${lineId}:cone`, kind: 'cone', params, qty: 1, form: 'plate', ...material }];
    }
    case 'sphere-shell': {
      // Whole sphere: mean radius R = (ID + t)/2, zone from −R to +R → A = 4πR² (KERNEL §1 sphere-zone).
      const { id } = elementDiameters(e);
      const R = (id + e.thickness) / 2;
      return [
        {
          id: `${lineId}:sphere`,
          kind: 'sphere-zone',
          params: { R, z_top: R, z_bot: -R, t: e.thickness },
          qty: 1,
          form: 'plate',
          note: `sphere ID ${fmtDim(id)} × t ${fmtDim(e.thickness)} mm`,
          ...material,
        },
      ];
    }
    case 'head-hemi':
    case 'head-ellip':
    case 'head-tori':
    case 'head-flat': {
      const g = elementHeadGeometry(e as Element & { type: HeadType }, settings, blankFor(e.type));
      for (const d of g.diagnostics)
        diagnostics.push({ ...d, sourceId: e.id, path: `${path}.${d.path ?? ''}` });
      const area = g.dish.areaMidM2 + g.straightFlange.areaMidM2;
      const label = g.basis.split(':')[0];
      const ok = !g.diagnostics.some((d) => d.severity === 'error');
      return [
        {
          id: `${lineId}:head`,
          kind: 'volume',
          params: ok
            ? { volumeM3: g.solidVolumeM3, areaM2: area, orderedVolumeM3: g.blankSolidVolumeM3 }
            : { volumeM3: 0 },
          qty: 1,
          form: 'plate',
          note: ok
            ? `${label} (mid area ${fmtSig(area)} m², blank Ø${fmtSig(g.blankDiameterMm)} × t ${fmtSig(g.orderedThicknessMm)} mm approx.)`
            : `${label}`,
          ...material,
        },
      ];
    }
    case 'girth-flange':
      return undefined;
  }
}

/** The stack segment of an element inside the pressure envelope, `'sphere'` for a sphere shell (its own compartment, KERNEL §2.2), or `undefined` (skirt, girth flange). */
function segmentOf(e: Element): StackSegment | undefined | 'sphere' {
  if (OUTSIDE_ENVELOPE.has(e.type) || e.type === 'girth-flange') return undefined;
  if (isHead(e.type)) return { kind: 'head', head: headInput(e as Element & { type: HeadType }) };
  if (e.type === 'sphere-shell') return 'sphere';
  const base = {
    diameter: e.diameter,
    basis: e.diameterBasis,
    thickness: e.thickness,
    length: e.length ?? NaN,
  };
  if (e.type === 'cone') return { kind: 'cone', ...base, diameter2: e.diameter2 ?? NaN };
  return { kind: 'cylinder', ...base };
}

/**
 * Body builder (KERNEL §16.6): vessel and exchanger elements → `<elementId>:element` lines (category
 * `pressure`; skirts `support`), in stack order; a vessel's liquid compartment from the elements inside the
 * envelope (KERNEL §2.1; a mid-stack head divides it, ADR-0099). A per-element query uses that element alone, levels from its own
 * bottom. Custom bodies: the lump lines of `customBodyBuilder`. An exchanger body is checked against its TEMA
 * type (`temaDiagnostics`, KERNEL §6) and gets its tubes and tubesheets (`tubeBundleItems`, KERNEL §6.5), bundle
 * hardware lines (`bundleHardwareItems`, KERNEL §6.3) and baffle line (`baffleItems`, KERNEL §6.4, reusing the
 * tube count). Tank bodies go to `tankBodyBuilder` (KERNEL §7, ADR-0066).
 */
export const elementStackBodyBuilder: Builder = (ctx) => {
  const { equipment, settings } = ctx;
  const body = equipment.body;
  if (body.kind === 'tank') return tankBodyBuilder(ctx);
  if (body.kind !== 'vessel' && body.kind !== 'exchanger') return customBodyBuilder(ctx);

  const diagnostics: Diagnostic[] = [];
  const items: BuiltItem[] = [];
  // Head blank factors per head type from heads.blank (ADR-0026), looked up once per type.
  const blanks = new Map<HeadType, ReturnType<typeof headBlankFromDatasets>>();
  const blankRow = (type: HeadType) => {
    if (!blanks.has(type)) blanks.set(type, headBlankFromDatasets(ctx.datasets, type));
    return blanks.get(type);
  };
  body.elements.forEach((e, i) => {
    const path = `body.elements.${i}`;
    const lineId = `${e.id}:element`;
    const primitives = elementPrimitives(e, lineId, settings, diagnostics, path, (t) => blankRow(t)?.blank);
    if (!primitives) {
      diagnostics.push({
        severity: 'warning',
        code: 'element.unsupported',
        message: `${ELEMENT_TYPE_NAMES[e.type]} (element ${i + 1}) has no geometry rule yet and is not weighed; model it as a custom part.`,
        sourceId: e.id,
        path: `${path}.type`,
      });
      return;
    }
    const line: LineItem = {
      id: lineId,
      source: 'elements',
      sourceId: e.id,
      label: `${ELEMENT_TYPE_NAMES[e.type]} (element ${i + 1})`,
      category: e.type === 'skirt' ? 'support' : 'pressure',
      primitives,
      flags: {},
    };
    const blank = (HEAD_TYPES as readonly string[]).includes(e.type)
      ? blankRow(e.type as HeadType)
      : undefined;
    items.push(
      blank
        ? { line, elementId: e.id, provenance: { [`${lineId}:head`]: [blank.provenance] } }
        : { line, elementId: e.id },
    );
  });

  // Walls that do not line up where two elements meet (KERNEL §16.15).
  diagnostics.push(...jointDiagnostics(body.elements));

  if (body.kind === 'vessel') {
    const sphere = sphereSupportItems(equipment);
    items.push(...sphere.items);
    diagnostics.push(...sphere.diagnostics);
  }

  if (body.kind === 'exchanger') {
    diagnostics.push(...temaDiagnostics(body, equipment.id));
    const tb = tubeBundleItems(ctx);
    items.push(...tb.items);
    diagnostics.push(...tb.diagnostics);
    const hw = bundleHardwareItems(ctx);
    items.push(...hw.items);
    diagnostics.push(...hw.diagnostics);
    const baffles = baffleItems(ctx, tb.tubeCount ? { tubes: tb.tubeCount } : {});
    items.push(...baffles.items);
    diagnostics.push(...baffles.diagnostics);
    const sides = exchangerSides(equipment, settings, tb.tubes, diagnostics);
    const range = sides.shell ? bundleLevelRange(body, sides.shell) : undefined;
    const placed = placeBundleItems(equipment.id, body, items, { tubes: tb.tubes, levelRangeMm: range });
    const out = { items: placed.items, diagnostics, bundleLineIds: placed.bundleLineIds };
    // No shell side (no shell, stack error): evaluate/ reports `evaluate.volume-missing` for liquids and tests.
    if (!sides.shell) return out;
    const resolver = compartmentResolver(body, settings, sides.shell);
    return {
      ...out,
      compartments: (q: CompartmentQuery) =>
        q.elementId !== undefined ? resolver(q) : q.side === 'tube' ? sides.tube : sides.shell,
      testSides: ['shell', 'tube'] as const,
    };
  }

  // Jackets round the stack (KERNEL §16.12, ADR-0085): their metal, fluid and test water lines follow the elements.
  const jackets = jacketItems(ctx);
  items.push(...jackets.items);
  diagnostics.push(...jackets.diagnostics);

  // A hairpin's fluids are in its piping runs, by side (KERNEL §16.13, ADR-0087).
  if (equipment.type === 'hairpin') {
    const h = hairpinBodyLiquids(equipment, ctx.datasets);
    diagnostics.push(...h.diagnostics);
    return {
      items,
      diagnostics,
      ...(h.compartments && { compartments: h.compartments, testSides: h.testSides }),
    };
  }

  const whole = vesselStackCompartment(equipment, settings, diagnostics);
  const compartments = compartmentResolver(body, settings, whole);
  // A stack with no volume model (a sphere shell with other elements, stack error, no elements): evaluate/ reports
  // `evaluate.volume-missing` for liquids and hydrotest.
  if (!whole) return { items, diagnostics };
  return { items, diagnostics, compartments };
};

/** Compartment lookup of a vessel body: the whole stack, or one element alone (levels from its own bottom). */
function compartmentResolver(
  body: Extract<Equipment['body'], { kind: 'vessel' | 'exchanger' }>,
  settings: ProjectSettings,
  whole: Compartment | undefined,
): (q: CompartmentQuery) => Compartment | undefined {
  const perElement = new Map<string, Compartment | undefined>();
  let layout: BodyLayout | undefined;
  return (q) => {
    if (q.side === 'tube' && body.kind === 'vessel') return undefined;
    if (q.elementId === undefined) return whole;
    if (perElement.has(q.elementId)) return perElement.get(q.elementId);
    const index = body.elements.findIndex((x) => x.id === q.elementId);
    const e = body.elements[index];
    const seg = e ? segmentOf(e) : undefined;
    let c: Compartment | undefined;
    layout ??= bodyLayout(body, settings);
    if (seg === 'sphere') {
      // A sphere shell alone, levels from its own outside bottom (vertical) or the bottom of its ID (horizontal).
      const { id, t } = elementDiameters(e!);
      const sc = sphereCompartment(id, body.orientation === 'vertical' ? t : 0, `element ${q.elementId}`);
      c = sc && laidOutSphere(sc, body.orientation, layout.elements[index]!.start, id, t);
    } else if (seg) {
      const vc = vesselCompartment(
        { orientation: body.orientation, segments: [seg], label: `element ${q.elementId}` },
        { sourceId: e!.id, head: { plateSeriesMm: settings.plateSeriesMm } },
      ).compartment;
      c = vc && laidOut(vc, body.orientation, stackAxialMap(body, settings, layout, [index]));
    }
    perElement.set(q.elementId, c);
    return c;
  };
}

/**
 * A stack compartment with `centroidMm` in body layout coordinates (KERNEL §16.14, ADR-0111): `map` takes the stack's
 * axial coordinate to the layout's; a horizontal body's height above the axis becomes `offsetMm[0]` (0° is up).
 */
function laidOut(
  c: VesselCompartment,
  orientation: 'vertical' | 'horizontal',
  map: (x: number) => number,
): VesselCompartment & Compartment {
  return {
    ...c,
    centroidMm: (level) => {
      const g = c.centroidAtLevelMm(level);
      if (!g) return undefined;
      const p: LinePosition = { axialMm: map(g.axialMm) };
      if (orientation === 'horizontal' && Math.abs(g.upMm) > 1e-9) p.offsetMm = [g.upMm, 0];
      return p;
    },
  };
}

/**
 * A sphere-shell compartment in layout coordinates (KERNEL §16.14): vertical, its levels are axial positions (from
 * `start`, the shell's outside bottom in the layout, when `bottomMm` is its own t); horizontal, the centroid is at the
 * centre along the axis (start + t + ID/2) and the level-axis centroid less the inside radius above it.
 */
function laidOutSphere(
  c: VesselCompartment,
  orientation: 'vertical' | 'horizontal',
  start: number,
  id: number,
  t: number,
): VesselCompartment & Compartment {
  return {
    ...c,
    centroidMm: (level) => {
      const g = c.centroidAtLevelMm(level);
      if (!g) return undefined;
      if (orientation === 'vertical') return { axialMm: start + g.axialMm };
      const up = g.axialMm - id / 2;
      return {
        axialMm: start + t + id / 2,
        ...(Math.abs(up) > 1e-9 && { offsetMm: [up, 0] as [number, number] }),
      };
    },
  };
}

/**
 * The map from a sub-stack's own axial coordinate (`vesselCompartment` lays its first segment from 0: a first head
 * faces down with its tangent line at 0) to the body layout (KERNEL §16.8), for the elements at `index` (layout order).
 * The body's leading head is at the layout datum already; a later head that starts a sub-stack faces +z in the layout,
 * so a one-head stack is mirrored about its tangent line (start + sf); any other first element shifts by its start.
 */
function stackAxialMap(
  body: Extract<Equipment['body'], { kind: 'vessel' | 'exchanger' }>,
  settings: ProjectSettings,
  layout: BodyLayout,
  index: readonly number[],
): (x: number) => number {
  const i0 = index[0];
  if (i0 === undefined) return (x) => x;
  const e = body.elements[i0]!;
  const l = layout.elements[i0]!;
  if (!isHead(e.type)) return (x) => l.start + x;
  if (i0 === body.elements.findIndex((x) => x.type !== 'skirt')) return (x) => x;
  const tl = l.start + elementHeadGeometry(e as Element & { type: HeadType }, settings).straightFlangeMm;
  return index.length === 1 ? (x) => tl - x : (x) => tl + x;
}

/**
 * The liquid compartment a vessel body offers for a query (whole vessel, or one element), exactly what the
 * evaluation uses for operating liquids and test water (KERNEL §8.1), so the UI can show the valid level range
 * and the full volume without computing geometry itself. `undefined` for a body with no volume model
 * (custom, a sphere shell with other elements, an invalid stack). Tanks: `tankCompartment` (KERNEL §7), whole tank only. `settings` are the effective settings. Exchangers (KERNEL §6.6):
 * `side` `shell` (also when omitted) or `tube`, gross (the bundle displaces in the liquid lines, not here); the tube
 * side needs `datasets` for the tube count, and is `undefined` without them. Hairpins (KERNEL §16.13): the side's
 * piping runs, `undefined` without `datasets`.
 */
export function bodyCompartment(
  equipment: Equipment,
  settings: ProjectSettings,
  query: CompartmentQuery = {},
  datasets?: DatasetResolver,
): Compartment | undefined {
  const body = equipment.body;
  if (body.kind === 'tank')
    return query.side === 'tube' || query.elementId !== undefined ? undefined : tankCompartment(body);
  if (body.kind === 'exchanger') {
    const tubes = datasets ? tubeBundleItems({ equipment, datasets }).tubes : undefined;
    const sides = exchangerSides(equipment, settings, tubes, []);
    if (!sides.shell) return undefined;
    if (query.elementId !== undefined) return compartmentResolver(body, settings, sides.shell)(query);
    return query.side === 'tube' ? sides.tube : sides.shell;
  }
  if (body.kind !== 'vessel') return undefined;
  if (equipment.type === 'hairpin') {
    // A hairpin's sides are its piping runs (KERNEL §16.13); they need the pipe and fitting rows.
    return datasets ? hairpinBodyLiquids(equipment, datasets).compartments?.(query) : undefined;
  }
  const whole = vesselStackCompartment(equipment, settings, []);
  return whole ? compartmentResolver(body, settings, whole)(query) : undefined;
}

/** Stack diagnostics of a sub-stack (`segments.<k>` → `body.elements.<index[k]>`), only `geometry.stack-*`. */
function pushStackDiagnostics(
  ds: readonly Diagnostic[],
  index: readonly number[],
  equipment: Equipment,
  out: Diagnostic[],
): void {
  const body = equipment.body;
  if (body.kind === 'custom' || body.kind === 'tank') return;
  for (const d of ds) {
    if (!d.code.startsWith('geometry.stack-')) continue;
    const m = /^segments\.(\d+)(.*)$/.exec(d.path ?? '');
    const at = m ? index[Number(m[1])] : undefined;
    out.push({
      ...d,
      sourceId: at === undefined ? equipment.id : body.elements[at]!.id,
      path: at === undefined ? 'body.elements' : `body.elements.${at}`,
    });
  }
}

/**
 * Level range the bundle's displacers submerge over linearly (KERNEL §6.6), mm: the shell side's range, except
 * that a horizontal bundle lies in its own shell (the first `shell` element) from the bottom, 0 … that ID. For a
 * one-diameter horizontal shell side both are 0 … ID; for a flat-bottom kettle the bundle fills the port shell
 * band and is covered once the level reaches the port shell's top.
 */
function bundleLevelRange(body: ExchangerBody, shell: Compartment): { from: number; to: number } {
  const { min, max } = shell.levelRangeMm;
  if (body.orientation !== 'horizontal') return { from: min, to: max };
  const first = body.elements.find((e) => e.type === 'shell');
  const id = first ? elementDiameters(first).id : NaN;
  return id > 0 && id < max ? { from: min, to: id } : { from: min, to: max };
}

/**
 * The shell-side and tube-side compartments of an exchanger (KERNEL §6.6, ADR-0063), gross (before the bundle
 * displaces, which the liquid lines do):
 * - shell side: the shell-side elements (`exchangerSideElements`: first to last `shell`, plus a rear S/T shell
 *   cover or U head) as one stack, levels as for a vessel (horizontal: from the bottom of the shell ID). A
 *   horizontal kettle (cone, two diameters) is a flat-bottom stack (`vesselCompartment` `bottom: 'flat'`): every
 *   element stands on one bottom line, levels 0 … the largest ID (info `exchanger.shell-flat-bottom`).
 * - tube side: the front head stack + the rear head stack (rear channel heads) + the tube bores (`tubeBoreM3`).
 *   Same level range as the shell side; at a level it holds the shell side's filled fraction of its full volume.
 *   Needs the tubes (a tube count and dimensions); else `undefined`.
 */
function exchangerSides(
  equipment: Equipment,
  settings: ProjectSettings,
  tubes: ExchangerTubeGeometry | undefined,
  diagnostics: Diagnostic[],
): { shell?: Compartment; tube?: Compartment } {
  const body = equipment.body;
  if (body.kind !== 'exchanger') return {};
  const split = exchangerSideElements(body);
  if (!split) return {};
  const head = { plateSeriesMm: settings.plateSeriesMm };
  const layout = bodyLayout(body, settings);
  // Each sub-stack's compartment with its centroid in layout coordinates (KERNEL §16.14).
  const usedOf = new Map<VesselCompartment, number[]>();
  const placed = (c: VesselCompartment): VesselCompartment & Compartment =>
    laidOut(c, body.orientation, stackAxialMap(body, settings, layout, usedOf.get(c) ?? []));
  const stack = (
    index: readonly number[],
    label: string,
    orientation: 'vertical' | 'horizontal',
    sink: Diagnostic[],
    bottom?: 'flat',
  ): VesselCompartment | 'empty' | undefined => {
    const segments: StackSegment[] = [];
    const used: number[] = [];
    for (const i of index) {
      const seg = segmentOf(body.elements[i]!);
      if (seg === 'sphere') return undefined;
      if (seg) {
        segments.push(seg);
        used.push(i);
      }
    }
    if (segments.length === 0) return 'empty';
    const r = vesselCompartment(
      { orientation, segments, label, ...(bottom ? { bottom } : {}) },
      { sourceId: equipment.id, head },
    );
    pushStackDiagnostics(r.diagnostics, used, equipment, sink);
    if (r.compartment) usedOf.set(r.compartment, used);
    return r.compartment && placed(r.compartment);
  };

  const shellIndex = split.rearSide === 'shell' ? [...split.shell, ...split.rear] : split.shell;
  let shell: Compartment | undefined;
  const cone = shellIndex.some((i) => body.elements[i]!.type === 'cone');
  if (body.orientation === 'horizontal' && cone) {
    // A horizontal kettle: an eccentric, flat-bottom stack (KERNEL §6.6).
    const flat = stack(shellIndex, 'shell side', 'horizontal', diagnostics, 'flat');
    if (flat && flat !== 'empty') {
      shell = flat;
      diagnostics.push({
        severity: 'info',
        code: 'exchanger.shell-flat-bottom',
        message: `The horizontal shell side has a cone: its elements are taken to stand on one bottom line (an eccentric kettle), levels 0 … ${fmtDim(flat.levelRangeMm.max)} mm from the bottom; the bundle lies in the port shell from the bottom.`,
        sourceId: equipment.id,
        path: 'body.elements',
      });
    }
  } else {
    const c = stack(shellIndex, 'shell side', body.orientation, diagnostics);
    if (c && c !== 'empty') shell = c;
  }
  if (!shell || !tubes) return shell ? { shell } : {};

  const front = stack(split.front, 'front head', body.orientation, diagnostics);
  const rear =
    split.rearSide === 'tube' ? stack(split.rear, 'rear head', body.orientation, diagnostics) : 'empty';
  if (!front || !rear) return { shell };
  const vol = (x: VesselCompartment | 'empty') => (x === 'empty' ? 0 : x.fullVolumeM3);
  const bores = tubeBoreM3(tubes);
  const full = vol(front) + vol(rear) + bores;
  const s = shell;
  // Tube-side centroid (KERNEL §16.14): the front and rear heads full at their own centroids and the bores at the
  // middle of the shell side, by volume; a part fill keeps this full-side centroid (the side's level model is a share).
  let m = 0;
  let w = 0;
  let up = 0;
  for (const x of [front, rear]) {
    if (x === 'empty') continue;
    const g = (x as Compartment).centroidMm?.(x.levelRangeMm.max);
    if (!g) continue;
    m += x.fullVolumeM3 * g.axialMm;
    up += x.fullVolumeM3 * (g.offsetMm?.[0] ?? 0);
    w += x.fullVolumeM3;
  }
  const first = layout.elements[split.shell[0]!];
  const last = layout.elements[split.shell[split.shell.length - 1]!];
  if (first && last && bores > 0) {
    m += (bores * (first.start + last.end)) / 2;
    w += bores;
  }
  const tubeCentroid: LinePosition | undefined =
    w > 0
      ? { axialMm: m / w, ...(Math.abs(up) > 1e-9 * w && { offsetMm: [up / w, 0] as [number, number] }) }
      : undefined;
  return {
    shell,
    tube: {
      label: 'tube side',
      fullVolumeM3: full,
      levelRangeMm: s.levelRangeMm,
      volumeAtLevelM3: (h) => (s.fullVolumeM3 > 0 ? (full * s.volumeAtLevelM3(h)) / s.fullVolumeM3 : 0),
      centroidMm: (h) => (s.volumeAtLevelM3(h) > 0 ? tubeCentroid : undefined),
    },
  };
}

/**
 * The whole-vessel compartment of a body whose only element inside the envelope is the sphere shell at `index`
 * (KERNEL §2.2, ADR-0082). Vertical: levels are body-layout elevations (KERNEL §16.8), so the inside runs from the
 * shell's start + t to start + t + ID and internals, coils and nozzles share the datum; horizontal: 0 … ID from the
 * bottom of the inside diameter, as for any horizontal vessel. `undefined` for a sphere without a diameter.
 */
function sphereStackCompartment(
  body: Extract<Equipment['body'], { kind: 'vessel' }>,
  index: number,
  settings: ProjectSettings,
): Compartment | undefined {
  const { id, t } = elementDiameters(body.elements[index]!);
  const start = bodyLayout(body, settings).elements[index]!.start;
  if (body.orientation === 'horizontal') {
    const c = sphereCompartment(id, 0, 'whole vessel');
    return c && laidOutSphere(c, 'horizontal', start, id, t);
  }
  const c = sphereCompartment(id, start + t, 'whole vessel');
  return c && laidOutSphere(c, 'vertical', 0, id, t);
}

/**
 * The whole-vessel compartment of a vessel body, or `undefined` (pushing `geometry.stack-invalid` with the
 * element path; a mid-stack head's `geometry.stack-divider` info likewise). Missing dimensions are already reported by the element primitives, so only stack problems
 * are added here.
 */
function vesselStackCompartment(
  equipment: Equipment,
  settings: ProjectSettings,
  diagnostics: Diagnostic[],
): Compartment | undefined {
  const body = equipment.body;
  if (body.kind !== 'vessel') return undefined;
  const segments: StackSegment[] = [];
  const index: number[] = [];
  const spheres: number[] = [];
  body.elements.forEach((e, i) => {
    const seg = segmentOf(e);
    if (seg === 'sphere') spheres.push(i);
    else if (seg) {
      segments.push(seg);
      index.push(i);
    }
  });
  if (spheres.length > 0) {
    if (spheres.length === 1 && segments.length === 0)
      return sphereStackCompartment(body, spheres[0]!, settings);
    diagnostics.push({
      severity: 'info',
      code: 'element.volume-unsupported',
      message:
        'A sphere shell holds liquid only as the one element inside the envelope (KERNEL §2.2); with other ' +
        'shells, heads, cones or spools (or a second sphere) liquids and test water are not computed.',
      sourceId: equipment.id,
      path: 'body.elements',
    });
    return undefined;
  }
  if (segments.length === 0) return undefined;
  const r = vesselCompartment(
    { orientation: body.orientation, segments },
    { sourceId: equipment.id, head: { plateSeriesMm: settings.plateSeriesMm } },
  );
  for (const d of r.diagnostics) {
    if (!d.code.startsWith('geometry.stack-')) continue;
    const m = /^segments\.(\d+)(.*)$/.exec(d.path ?? '');
    const at = m ? index[Number(m[1])] : undefined;
    diagnostics.push({
      ...d,
      sourceId: at === undefined ? equipment.id : body.elements[at]!.id,
      path: at === undefined ? 'body.elements' : `body.elements.${at}`,
    });
  }
  // The whole stack starts at the layout datum (KERNEL §16.8): its coordinate is the layout's.
  return r.compartment && laidOut(r.compartment, body.orientation, (x) => x);
}

/**
 * Outside surface of an element offset outward by `offsetMm` (insulation thickness), m² (KERNEL §5):
 * cylinder π·(OD + 2·u)·L; cone π·((OD₁ + OD₂)/2 + 2·u)·s with s the slant at the given height; dished head
 * the inside surface offset by t + u (`headOffsetAreaMm2`) plus π·(OD + 2·u)·sf; flat head π/4·(OD + 2·u)²;
 * sphere 4π·(ID/2 + t + u)². `undefined` for a girth flange or missing dimensions.
 */
export function elementOutsideAreaM2(
  e: Element,
  offsetMm: number,
  settings: Pick<ProjectSettings, 'plateSeriesMm'>,
): number | undefined {
  const { id, od, t } = elementDiameters(e);
  const u = offsetMm;
  const PI = Math.PI;
  switch (e.type) {
    case 'shell':
    case 'spool':
    case 'skirt':
    case 'cone': {
      if (e.length === undefined) return undefined;
      const conical = e.type === 'cone' || (e.type === 'skirt' && e.diameter2 !== undefined);
      if (!conical) return PI * (od + 2 * u) * e.length * 1e-6;
      if (e.diameter2 === undefined) return undefined;
      const od2 = e.diameterBasis === 'OD' ? e.diameter2 : e.diameter2 + 2 * t;
      const s = Math.hypot(e.length, (od - od2) / 2);
      return PI * ((od + od2) / 2 + 2 * u) * s * 1e-6;
    }
    case 'sphere-shell':
      return 4 * PI * (id / 2 + t + u) ** 2 * 1e-6;
    case 'head-flat':
      return (PI / 4) * (od + 2 * u) ** 2 * 1e-6 + PI * (od + 2 * u) * (e.straightFlange ?? 0) * 1e-6;
    case 'head-hemi':
    case 'head-ellip':
    case 'head-tori': {
      const g = elementHeadGeometry(e as Element & { type: HeadType }, settings);
      if (g.diagnostics.some((d) => d.severity === 'error')) return undefined;
      return (headOffsetAreaMm2(g, t + u) + PI * (od + 2 * u) * g.straightFlangeMm) * 1e-6;
    }
    case 'girth-flange':
      return undefined;
  }
}
