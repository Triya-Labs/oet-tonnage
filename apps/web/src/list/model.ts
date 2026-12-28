// The equipment list as rows (M9 step 6, ADR-0140): what a row shows of an equipment, and what the typed or pasted cells
// of a row make of it. Cells are collected first and applied together, so the order of the pasted columns does not
// matter. Inputs only: the kernel weighs and works out thicknesses.
import {
  bodyBindings,
  catalogueKind,
  createMaterialResolver,
  designInUse,
  followDiameters,
  type Bucket,
  type DesignConditions,
  type Element,
  type Equipment,
  type EquipmentType,
  type EvaluationContext,
  type ExchangerBody,
  type MaterialSpec,
  type ProjectDoc,
  type StatedWeights,
  type TankBody,
} from '@oet/tonnage-core';
import { HARDWARE_SEEDS } from '../builders/exchanger';
import { defaultExchangerQuickStart, exchangerQuickStartEquipment } from '../builders/exchangerQuickstart';
import { effectivePlate, withMainMaterial } from '../builders/mainMaterial';
import { SUPPORT_PARTS, defaultQuickStart, quickStartEquipment } from '../builders/quickstart';
import {
  QUICKSTART_TANK_COURSE_HEIGHT_MM,
  defaultTankQuickStart,
  tankQuickStartEquipment,
} from '../builders/tankQuickstart';
import { createEquipment } from '../store/defaults';
import { renewIds } from '../store/ids';
import { kindOf, temaOf, type KindText } from './read';

/** Every value a row holds. `null` is an empty cell. Lengths mm, pressures MPa gauge, temperatures °C, weights kg. */
export interface Values {
  tag: string | null;
  service: string | null;
  kind: KindText | null;
  /** Plate spec id. */
  material: string | null;
  diameter: number | null;
  length: number | null;
  pressure: number | null;
  tubePressure: number | null;
  vacuum: boolean;
  temperature: number | null;
  tubeTemperature: number | null;
  corrosion: number | null;
  shell: number | null;
  head: number | null;
  qty: number | null;
  basis: Bucket;
  datasheet: number | null;
  bid: number | null;
  /** Sub-category id. */
  group: string | null;
  pds: string | null;
}

/** A row of the list. `edits` are cells typed or pasted since the equipment was made; a new row has only those. */
export interface ListRow {
  id: string;
  equipment: Equipment | undefined;
  edits: Partial<Values>;
}

export interface ListContext {
  doc: ProjectDoc;
  evaluation: EvaluationContext;
  specs: readonly MaterialSpec[];
  newId: () => string;
  partVersion: (partId: string) => string | undefined;
}

/** What a row starts as before its type is given. */
export const DEFAULT_KIND: EquipmentType = 'vessel-vertical';

// ── reading an equipment ────────────────────────────────────────────────────────────────────────

const stackOf = (e: Equipment): readonly Element[] =>
  e.body.kind === 'vessel' || e.body.kind === 'exchanger' ? e.body.elements : [];
const isHead = (e: Element) => e.type.startsWith('head-');
const shellsOf = (e: Equipment) => stackOf(e).filter((x) => x.type === 'shell');
const positive = (n: number | undefined) => (n !== undefined && n > 0 ? n : null);

/** One thickness for all of `els`, or null when they differ, are open or there are none. */
const commonThickness = (els: readonly Element[]): number | null => {
  const first = els[0]?.thickness;
  return first && els.every((x) => x.thickness === first) ? first : null;
};

export function lengthOf(e: Equipment): number | null {
  const { body } = e;
  if (body.kind === 'exchanger') return positive(body.tubes.length);
  if (body.kind === 'tank') return positive(body.courses.reduce((n, c) => n + c.height, 0));
  // A shell of length 0 is one whose length was not given; the straight flanges alone are no length.
  if (!shellsOf(e).some((s) => (s.length ?? 0) > 0)) return null;
  return positive(bodyBindings(body)['body.length']);
}

export function valuesOf(e: Equipment): Values {
  const b = bodyBindings(e.body);
  const heads = stackOf(e).filter(isHead);
  return {
    tag: e.tag,
    service: e.service ?? null,
    kind:
      e.body.kind === 'exchanger'
        ? `exchanger/${e.body.tema.front}${e.body.tema.shell}${e.body.tema.rear}`
        : e.type,
    material: null,
    diameter: positive(b['shell.ID']),
    length: lengthOf(e),
    pressure: e.design?.pressureMPa ?? null,
    tubePressure: e.design?.tubePressureMPa ?? null,
    vacuum: e.design?.vacuum ?? false,
    temperature: e.design?.tempC ?? null,
    tubeTemperature: e.design?.tubeTempC ?? null,
    corrosion: e.design?.corrosionAllowance ?? null,
    shell: e.body.kind === 'tank' ? (e.body.courses[0]?.thickness ?? null) : commonThickness(shellsOf(e)),
    head: e.body.kind === 'vessel' ? commonThickness(heads) : null,
    qty: e.qty,
    basis: e.statedWeights?.basis ?? 'fabrication',
    datasheet: e.statedWeights?.datasheetKg ?? null,
    bid: e.statedWeights?.bidKg ?? null,
    group: e.subCategoryId,
    pds: e.pdsRef ?? null,
  };
}

/** The value of a cell: what was typed since, else what the equipment has. */
export function valueOf<K extends keyof Values>(row: ListRow, key: K, project: ProjectDoc): Values[K] | null {
  if (key in row.edits) return row.edits[key]!;
  if (!row.equipment) return key === 'kind' ? (DEFAULT_KIND as Values[K]) : null;
  if (key === 'material')
    return (effectivePlate(row.equipment, project.settings.formDefaults) ?? null) as Values[K];
  return valuesOf(row.equipment)[key];
}

export const isExchanger = (row: ListRow, project: ProjectDoc): boolean =>
  kindOf(valueOf(row, 'kind', project) ?? DEFAULT_KIND) === 'exchanger';

/** Name of the type as an engineer says it: a tall upright vessel is a column. */
export function kindLabelKey(e: Equipment): EquipmentType | 'column' {
  return e.type === 'vessel-vertical' && catalogueKind(e) === 'column' ? 'column' : e.type;
}

// ── which cells can be typed in ─────────────────────────────────────────────────────────────────

/** Nothing was added yet that a new body would lose. */
const isBare = (e: Equipment): boolean =>
  [e.nozzles, e.internals, e.piping, e.platforms, e.insulation, e.lining, e.attachments].every(
    (rows) => rows.length === 0,
  );

const SIZED_KINDS: readonly EquipmentType[] = [
  'vessel-vertical',
  'vessel-horizontal',
  'reactor',
  'exchanger',
  'tank',
];
export const isSized = (kind: KindText): boolean => SIZED_KINDS.includes(kindOf(kind));

/** The diameter or the length is still open: the parts that could be weighed say nothing about the item. */
export function isUnsized(e: Equipment): boolean {
  if (!isSized(e.type)) return false;
  return positive(bodyBindings(e.body)['shell.ID']) === null || lengthOf(e) === null;
}

/**
 * Whether a cell of the row takes a value. A vessel with several diameters or shell lengths is changed on its own page:
 * one number cannot say which of them is meant.
 */
export function canEdit(row: ListRow, key: keyof Values, project: ProjectDoc): boolean {
  const e = row.equipment;
  const kind = valueOf(row, 'kind', project) ?? DEFAULT_KIND;
  switch (key) {
    case 'kind':
      return !e || (isBare(e) && (isSized(e.type) || e.type === 'custom'));
    case 'diameter': {
      if (!isSized(kind)) return false;
      const stack = e ? stackOf(e).filter((x) => x.type !== 'skirt') : [];
      return stack.every((x) => x.diameter === stack[0]!.diameter && x.diameter2 === undefined);
    }
    case 'length':
      if (!isSized(kind)) return false;
      if (!e) return true;
      if (e.body.kind === 'tank') return e.body.courses.every((c, _, all) => c.height === all[0]!.height);
      return shellsOf(e).length === 1;
    case 'shell':
      return isSized(kind) && kind !== 'tank';
    case 'head':
      return isSized(kind) && kind !== 'tank' && kindOf(kind) !== 'exchanger';
    case 'pressure':
    case 'temperature':
    case 'corrosion':
      return isSized(kind);
    default:
      return true;
  }
}

// ── making and changing an equipment ────────────────────────────────────────────────────────────

/** Legs carry a small upright vessel; a taller or wider one stands on a skirt (Review issue). */
const LEGS_MAX_ID_MM = 1500;
const LEGS_MAX_LENGTH_MM = 4000;
/** A self-supporting cone roof is for small tanks; above this it rests on rafters (Review issue). */
const SELF_SUPPORTING_ROOF_MAX_MM = 12000;

const GROUP_WORDS: Readonly<Record<string, RegExp>> = {
  column: /column|tower/i,
  'vessel-vertical': /vessel|drum/i,
  'vessel-horizontal': /vessel|drum/i,
  reactor: /reactor/i,
  exchanger: /exchanger/i,
  tank: /tank/i,
  custom: /package/i,
};

/** The group a new item goes to by its type, else the first vessel group, else the first. */
function groupFor(kind: string, doc: ProjectDoc): string {
  const groups = [...doc.subCategories].sort((a, b) => a.order - b.order);
  const find = (words: RegExp | undefined) => words && groups.find((g) => words.test(g.name));
  return (find(GROUP_WORDS[kind]) ?? find(/vessel/i) ?? groups[0])?.id ?? '';
}

const isColumn = (kind: string, v: { diameter: number | null; length: number | null }) =>
  kind === 'vessel-vertical' && v.diameter !== null && v.length !== null && v.length >= 6 * v.diameter;

/** The equipment of a new row, or of a row whose type changed or whose size is now known. */
function build(v: Values, ctx: ListContext, base: Equipment | undefined): Equipment {
  const kind = v.kind ?? DEFAULT_KIND;
  const type = kindOf(kind);
  const D = v.diameter ?? 0;
  const L = v.length ?? 0;
  const sized = D > 0 && L > 0;
  const group = v.group ?? groupFor(isColumn(type, v) ? 'column' : type, ctx.doc);
  const tag = v.tag ?? '';
  const blank = createEquipment({ newId: ctx.newId, subCategoryId: group, tag });
  let made: Equipment;
  if (type === 'exchanger') {
    const seed = defaultExchangerQuickStart(tag);
    const [front, shell, rear] = [...(temaOf(kind) ?? `${seed.front}${seed.shell}${seed.rear}`)];
    made = exchangerQuickStartEquipment(
      {
        ...seed,
        front: front!,
        shell: shell!,
        rear: rear!,
        shellId: D,
        shellThickness: 0,
        tubeLength: L,
        ...(rear === 'U' ? {} : { passes: seed.passes }),
      },
      { newId: ctx.newId, subCategoryId: group, partVersion: ctx.partVersion },
    );
    if (made.body.kind === 'exchanger' && !(D > 0)) {
      const { spacing: _spacing, ...baffles } = made.body.baffles;
      made = { ...made, body: { ...made.body, baffles } };
    }
    if (sized) made = { ...made, supports: supportsOf('saddles', ctx) };
  } else if (type === 'tank') {
    made = tankQuickStartEquipment(
      {
        ...defaultTankQuickStart(tag),
        insideDiameter: D,
        shellHeight: L,
        bottomCourseThickness: 6,
        topCourseThickness: 6,
        roofType: D > SELF_SUPPORTING_ROOF_MAX_MM ? 'cone-supported' : 'cone-self',
      },
      { newId: ctx.newId, subCategoryId: group },
    );
    if (made.body.kind === 'tank')
      made = {
        ...made,
        body: { ...made.body, courses: made.body.courses.map((c) => ({ ...c, autoThickness: '' })) },
      };
  } else if (type === 'custom') {
    made = blank;
  } else {
    const orientation = type === 'vessel-horizontal' ? 'horizontal' : 'vertical';
    const support = !sized
      ? 'none'
      : orientation === 'horizontal'
        ? 'saddles'
        : D <= LEGS_MAX_ID_MM && L <= LEGS_MAX_LENGTH_MM
          ? 'legs'
          : 'skirt';
    const seed = defaultQuickStart(orientation, tag);
    made = quickStartEquipment(
      { ...seed, insideDiameter: D, shellThickness: 0, tlToTl: L, headThickness: 0, support },
      {
        newId: ctx.newId,
        subCategoryId: group,
        projectPlateSpecId: undefined,
        partVersion: ctx.partVersion,
        insulation: undefined,
      },
    );
    made = {
      ...made,
      type,
      body: mapStack(made.body, (x) =>
        x.type === 'skirt'
          ? { ...x, autoThickness: '' }
          : x.type === 'shell' && !(L > 0)
            ? { ...x, length: 0 }
            : x,
      ),
    };
  }
  if (!base) return made;
  const { type: _t, body: _b, supports: _s, hydrotest: _h, subCategoryId: _g, ...kept } = base;
  // The group follows the type until the user chose one.
  const wasByType = groupFor(kindLabelKey(base), ctx.doc) === base.subCategoryId;
  return {
    ...made,
    ...kept,
    subCategoryId: wasByType ? groupFor(isColumn(type, v) ? 'column' : type, ctx.doc) : base.subCategoryId,
  };
}

function supportsOf(kind: 'saddles', ctx: ListContext): Equipment['supports'] {
  return SUPPORT_PARTS[kind].flatMap((partId) => {
    const partVersion = ctx.partVersion(partId);
    return partVersion === undefined ? [] : [{ id: ctx.newId(), part: { partId, partVersion, qty: 1 } }];
  });
}

function mapStack(body: Equipment['body'], change: (e: Element, i: number) => Element): Equipment['body'] {
  return body.kind === 'vessel' || body.kind === 'exchanger'
    ? { ...body, elements: body.elements.map(change) }
    : body;
}

const channelLength = (id: number) => Math.max(300, 0.5 * id);

function withDiameter(e: Equipment, to: number): Equipment {
  const { body } = e;
  if (body.kind === 'tank') {
    const domed = body.roof.domeRadius === body.diameter;
    return {
      ...e,
      body: { ...body, diameter: to, roof: { ...body.roof, ...(domed ? { domeRadius: to } : {}) } },
    };
  }
  const from = bodyBindings(body)['shell.ID'] ?? 0;
  const by = to - from;
  const next = mapStack(body, (x) => ({
    ...x,
    diameter: x.diameter + by,
    ...(x.diameter2 !== undefined ? { diameter2: x.diameter2 + by } : {}),
    // A channel made to the app's own proportion keeps it.
    ...(body.kind === 'exchanger' && x.type === 'spool' && x.length === channelLength(from)
      ? { length: channelLength(to) }
      : {}),
  }));
  if (next.kind !== 'exchanger') return { ...e, body: next };
  const spacing = (id: number) => Math.round(id * HARDWARE_SEEDS.baffleSpacingFactor);
  const seeded = next.baffles.spacing === spacing(from) || next.baffles.spacing === undefined;
  return {
    ...e,
    body:
      seeded && next.baffles.count === undefined
        ? { ...next, baffles: { ...next.baffles, spacing: spacing(to) } }
        : next,
  };
}

function withLength(e: Equipment, to: number): Equipment {
  const { body } = e;
  if (body.kind === 'tank') return { ...e, body: withShellHeight(body, to) };
  const by = to - (lengthOf(e) ?? 0);
  const next = mapStack(body, (x) => (x.type === 'shell' ? { ...x, length: (x.length ?? 0) + by } : x));
  return {
    ...e,
    body:
      next.kind === 'exchanger'
        ? ({ ...next, tubes: { ...next.tubes, length: to } } satisfies ExchangerBody)
        : next,
  };
}

/** Equal courses of about 2.4 m; what a course had (thickness, material) stays with it, counted from the bottom. */
function withShellHeight(body: TankBody, height: number): TankBody {
  const old = body.courses;
  const n = Math.max(1, Math.ceil(height / Math.max(old[0]!.height, QUICKSTART_TANK_COURSE_HEIGHT_MM)));
  return {
    ...body,
    courses: Array.from({ length: n }, (_, i) => ({
      ...old[Math.min(i, old.length - 1)]!,
      height: height / n,
    })),
  };
}

const withThickness = (x: Element, t: number): Element => {
  const { thicknessFromHelper: _record, autoThickness: _auto, ...rest } = x;
  return { ...rest, thickness: t };
};

/** Typed plate: the shells, the heads, or both. An empty cell opens the thickness again. */
function withThicknesses(e: Equipment, edits: Partial<Values>): Equipment {
  if (edits.shell === undefined && edits.head === undefined) return e;
  const conditions = e.design?.pressureMPa !== undefined && e.design.tempC !== undefined;
  const before = stackOf(e);
  const body = mapStack(e.body, (x) => {
    if (x.type === 'skirt' || x.type === 'girth-flange') return x;
    if (edits.head !== undefined && e.body.kind === 'vessel' && isHead(x))
      return withThickness(x, edits.head ?? 0);
    if (edits.shell === undefined) return x;
    // With one thickness and no conditions to work out the rest, the whole vessel is of that plate.
    if (x.type === 'shell' || (edits.shell && x.thickness === 0 && !conditions))
      return withThickness(x, edits.shell ?? 0);
    return x;
  });
  if (body.kind !== 'vessel' && body.kind !== 'exchanger') return e;
  return { ...e, body: { ...body, elements: followDiameters(before, body.elements).elements } };
}

const DESIGN_KEYS = {
  pressure: 'pressureMPa',
  tubePressure: 'tubePressureMPa',
  temperature: 'tempC',
  tubeTemperature: 'tubeTempC',
  corrosion: 'corrosionAllowance',
} as const satisfies Partial<Record<keyof Values, keyof DesignConditions>>;

function withDesign(e: Equipment, edits: Partial<Values>): Equipment {
  const design: DesignConditions = { ...e.design };
  let changed = false;
  for (const [key, field] of Object.entries(DESIGN_KEYS) as [
    keyof typeof DESIGN_KEYS,
    keyof DesignConditions,
  ][]) {
    if (!(key in edits)) continue;
    changed = true;
    const v = edits[key];
    if (v === null || v === undefined) delete design[field];
    else Object.assign(design, { [field]: v });
  }
  if ('vacuum' in edits) {
    changed = true;
    if (edits.vacuum) design.vacuum = true;
    else delete design.vacuum;
  }
  if (!changed) return e;
  if (e.body.kind !== 'exchanger') {
    delete design.tubePressureMPa;
    delete design.tubeTempC;
  }
  const { design: _old, ...rest } = e;
  return Object.keys(design).length > 0 ? { ...rest, design } : e.design ? { ...rest, design: {} } : rest;
}

function withStated(e: Equipment, edits: Partial<Values>): Equipment {
  if (!('basis' in edits) && !('datasheet' in edits) && !('bid' in edits)) return e;
  const v = { ...valuesOf(e), ...edits };
  const stated: StatedWeights = {
    ...(v.basis !== 'fabrication' ? { basis: v.basis } : {}),
    ...(v.datasheet ? { datasheetKg: v.datasheet } : {}),
    ...(v.bid ? { bidKg: v.bid } : {}),
  };
  const { statedWeights: _old, ...rest } = e;
  return Object.keys(stated).length > 0 ? { ...rest, statedWeights: stated } : rest;
}

const text = <K extends 'service' | 'pdsRef'>(
  e: Equipment,
  key: K,
  value: string | null | undefined,
): Equipment => {
  if (value === undefined) return e;
  const { [key]: _old, ...rest } = e;
  return (value ? { ...rest, [key]: value } : rest) as unknown as Equipment;
};

/** The equipment a row stands for once its typed and pasted cells are applied. */
export function applyRow(row: ListRow, ctx: ListContext): Equipment {
  const { edits } = row;
  const old = row.equipment;
  if (old && Object.keys(edits).length === 0) return old;
  const project = ctx.doc.settings.formDefaults;
  const merged: Values = { ...(old ? valuesOf(old) : EMPTY_VALUES), ...edits };
  const before = old && valuesOf(old);
  const kindChanged =
    old !== undefined && edits.kind !== undefined && edits.kind !== null && edits.kind !== before!.kind;
  const unsized = (v: Values) => !v.diameter || !v.length;
  const nowSized =
    old !== undefined &&
    isSized(old.type) &&
    isBare(old) &&
    old.supports.length === 0 &&
    unsized(before!) &&
    !unsized(merged);
  const fresh = !old || (kindChanged && canEdit({ ...row, edits: {} }, 'kind', ctx.doc)) || nowSized;

  let e = fresh
    ? { ...build({ ...merged, kind: merged.kind ?? before?.kind ?? DEFAULT_KIND }, ctx, old), id: row.id }
    : old;
  if (edits.tag) e = { ...e, tag: edits.tag };
  if (edits.qty) e = { ...e, qty: edits.qty };
  if (edits.group) e = { ...e, subCategoryId: edits.group };
  e = text(e, 'service', edits.service);
  e = text(e, 'pdsRef', edits.pds);
  if (edits.material !== undefined || (fresh && old)) {
    const plateBefore = effectivePlate(e, project);
    const plate = edits.material === undefined ? plateBefore : (edits.material ?? project.plate);
    const { plate: _plate, ...forms } = e.formDefaultsOverride ?? {};
    const next = plate !== undefined && plate !== project.plate ? { ...forms, plate } : forms;
    const { formDefaultsOverride: _forms, ...rest } = e;
    e = withMainMaterial(
      Object.keys(next).length > 0 ? { ...rest, formDefaultsOverride: next } : rest,
      ctx.specs,
      project,
      plateBefore,
    );
  }
  if (!fresh) {
    if (edits.diameter && canEdit({ ...row, edits: {} }, 'diameter', ctx.doc))
      e = withDiameter(e, edits.diameter);
    if (edits.length && canEdit({ ...row, edits: {} }, 'length', ctx.doc)) e = withLength(e, edits.length);
  }
  e = withDesign(e, edits);
  // What was typed before the size was known is typed still.
  e = withThicknesses(e, fresh && old ? typedThicknesses(old, edits) : edits);
  return withStated(e, edits);
}

function typedThicknesses(old: Equipment, edits: Partial<Values>): Partial<Values> {
  const v = valuesOf(old);
  const typed = (els: readonly Element[]) =>
    els.length > 0 && els.every((x) => x.autoThickness === undefined);
  return {
    ...(v.shell !== null && old.body.kind !== 'tank' && typed(shellsOf(old)) ? { shell: v.shell } : {}),
    ...(v.head !== null && typed(stackOf(old).filter(isHead)) ? { head: v.head } : {}),
    ...edits,
  };
}

const EMPTY_VALUES: Values = {
  tag: null,
  service: null,
  kind: null,
  material: null,
  diameter: null,
  length: null,
  pressure: null,
  tubePressure: null,
  vacuum: false,
  temperature: null,
  tubeTemperature: null,
  corrosion: null,
  shell: null,
  head: null,
  qty: 1,
  basis: 'fabrication',
  datasheet: null,
  bid: null,
  group: null,
  pds: null,
};

/** A free tag for a copy: `V-101` → `V-101 (2)`, `V-101 (3)`. */
export function copyTag(tag: string, used: readonly string[]): string {
  const base = tag.replace(/ \(\d+\)$/, '');
  for (let n = 2; ; n++) if (!used.includes(`${base} (${n})`)) return `${base} (${n})`;
}

/**
 * A copy of an equipment with ids of its own, revision A and a free tag. The weights others stated and the document
 * numbers belong to the original only.
 */
export function copyEquipment(e: Equipment, tags: readonly string[], newId: () => string): Equipment {
  const { statedWeights: _weights, pdsRef: _pds, docNumber: _doc, subCategoryId, ...rest } = e;
  return { ...renewIds(rest, newId), subCategoryId, tag: copyTag(e.tag, tags), workingRev: 'A' };
}

/** The plate a typed or pasted material name means: `SA-516-70`, `SS316L`, `CS`. */
export function readMaterial(name: string, ctx: ListContext): string | undefined {
  const resolve = createMaterialResolver(ctx.evaluation.materials, {
    project: ctx.doc.settings.formDefaults,
  });
  const clean = name.replace(/\s*\+.*$/, '').replace(/\bgrade\b/i, 'Gr.');
  for (const ref of [clean, clean.replace(/\s*plate\s*$/i, '')]) {
    const { material, diagnostics } = resolve({ form: 'plate', ref });
    if (
      material?.via === 'item' &&
      material.specForm === 'plate' &&
      !diagnostics.some((d) => d.severity === 'error')
    )
      return material.specId;
  }
  return undefined;
}

export const corrosionInUse = (e: Equipment, ctx: ListContext): number =>
  designInUse(ctx.evaluation, e).corrosionAllowance;
