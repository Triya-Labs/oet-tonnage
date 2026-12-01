// Builders: equipment rows → line items and part uses (docs/KERNEL.md §16.2, ARCHITECTURE §3 step 3).
// A builder never computes a weight; it emits primitives (or part instances for evaluate/ to expand) with
// category tags. The registry is keyed by builder section so later milestones plug in the element stack,
// nozzles, trays, piping, platforms, insulation and lining builders without changing the pipeline.
import type { Compartment, CompartmentQuery, LiquidSide } from '../buckets/liquids';
import type { DatasetResolver } from '../datasets/resolve';
import type { Equipment, InternalItem } from '../model/equipment';
import type { Diagnostic, LineItem, LineSource, Provenance } from '../model/lines';
import type { PartInstance } from '../model/parts';
import { BUCKETS, type Bucket, type BucketOverride } from '../model/scalars';
import type { ProjectSettings } from '../model/settings';
import type { BindingValues } from '../parts/expand';

/** Builder sections in pipeline (and BOM line) order. */
export const BUILDER_SECTIONS = [
  'body',
  'nozzles',
  'supports',
  'internals',
  'piping',
  'platforms',
  'insulation',
  'lining',
  'attachments',
] as const;
export type BuilderSection = (typeof BUILDER_SECTIONS)[number];

/** Where an item sits, for liquids and displacement (KERNEL §8.1). */
export interface ItemPlacement {
  /** Element the item is in; a per-element liquid counts only its own items. */
  elementId?: string | undefined;
  /** Exchanger side; omitted = shell side. */
  side?: LiquidSide | undefined;
  /** Levels the item spans, mm, same datum as liquid levels; omitted = fully submerged at any level. */
  levelRangeMm?: { from: number; to: number } | undefined;
}

/** A part instance for evaluate/ to expand (step 4), with what the line needs around it. */
export interface PartRef {
  instance: PartInstance;
  /** Line item id, also the prefix of the derived primitive ids. */
  id: string;
  source: LineSource;
  /** The row/item holding the instance. */
  sourceId: string;
  /** Equipment-relative path of the instance, e.g. `supports.0.part`; diagnostics append `.partId`, … */
  path: string;
  label?: string | undefined;
  flags?: LineItem['flags'] | undefined;
  bucketOverride?: BucketOverride | undefined;
  /** Binding values the builder knows beyond shell/element (e.g. `nozzle.NPS`). */
  bindings?: BindingValues | undefined;
}

/**
 * One builder output item: a finished line, or a part instance to expand. A finished line may name the
 * dataset rows a primitive's value came from (`provenance`, by primitive id: flange, bolting and preset
 * weights the builder looked up); they are appended to that primitive's basis and to the line's provenance.
 */
export type BuiltItem = (
  | { line: LineItem; provenance?: Readonly<Record<string, readonly Provenance[]>> | undefined }
  | { part: PartRef }
) &
  ItemPlacement;

export interface BuilderOutput {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
  /**
   * Inside volumes for liquids and test water (`body` builder only): vessel partial volumes, exchanger sides.
   * Without it, liquids and computed test water are skipped with `evaluate.volume-missing`.
   */
  compartments?: ((query: CompartmentQuery) => Compartment | undefined) | undefined;
  /** Exchangers: `['shell', 'tube']`, one test water line per side (`body` builder only). */
  testSides?: readonly LiquidSide[] | undefined;
}

/** What every builder may read. Pure inputs; builders must not mutate them. */
export interface BuilderContext {
  equipment: Equipment;
  /** Effective settings (equipment overrides applied, `resolveSettings`). */
  settings: ProjectSettings;
  /** Dataset accessors with the project's override layers (flanges, bolting, presets…). */
  datasets: DatasetResolver;
}

export type Builder = (ctx: BuilderContext) => BuilderOutput;
export type Builders = Partial<Record<BuilderSection, Builder>>;

// ── default builders (M1.10) ─────────────────────────────────────────────────────────────────────────

function missing(equipmentId: string, path: string, message: string): Diagnostic {
  return { severity: 'warning', code: 'evaluate.builder-missing', message, sourceId: equipmentId, path };
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The lump weights of a custom body, one `fixed` line per bucket given (KERNEL §16.2). */
function lumpItems(equipment: Equipment): BuiltItem[] {
  const body = equipment.body;
  if (body.kind !== 'custom') return [];
  const items: BuiltItem[] = [];
  for (const b of BUCKETS) {
    const kg = body.lump[b];
    if (kg === undefined) continue;
    const id = `${equipment.id}:lump:${b}`;
    const only = {} as Record<Bucket, boolean>;
    for (const x of BUCKETS) only[x] = x === b;
    items.push({
      line: {
        id,
        source: 'custom',
        sourceId: equipment.id,
        label: `Lump weight (${b})`,
        category: 'loose',
        primitives: [{ id: `${id}:kg`, kind: 'fixed', params: { kg }, qty: 1 }],
        flags: {},
        bucketOverride: only,
      },
    });
  }
  return items;
}

/**
 * Body builder for custom bodies: the lump weights. On its own (the M1.10 default) it reports vessel,
 * exchanger and tank contents `evaluate.builder-missing`; `elementStackBodyBuilder` (ADR-0022) now builds
 * vessel and exchanger elements and delegates custom bodies here.
 */
export const customBodyBuilder: Builder = ({ equipment }) => {
  const body = equipment.body;
  const diagnostics: Diagnostic[] = [];
  if (body.kind === 'custom') return { items: lumpItems(equipment), diagnostics };
  if (body.kind === 'tank') {
    diagnostics.push(
      missing(
        equipment.id,
        'body',
        `The tank body (${plural(body.courses.length, 'course')}, bottom, roof) is not evaluated: no tank builder yet.`,
      ),
    );
  } else if (body.elements.length > 0) {
    diagnostics.push(
      missing(
        equipment.id,
        'body.elements',
        `${plural(body.elements.length, 'element')} ${body.elements.length === 1 ? 'is' : 'are'} not evaluated: no element-stack builder yet.`,
      ),
    );
  }
  if (body.kind === 'exchanger') {
    diagnostics.push(
      missing(equipment.id, 'body.tubes', 'The tube bundle is not evaluated: no exchanger builder yet.'),
    );
  }
  return { items: [], diagnostics };
};

/** Supports: each item is a part instance (KERNEL §4), line `<itemId>:part`. */
export const supportsBuilder: Builder = ({ equipment }) => ({
  items: equipment.supports.map((s, i) => ({
    part: {
      instance: s.part,
      id: `${s.id}:part`,
      source: 'supports',
      sourceId: s.id,
      path: `supports.${i}.part`,
    },
    elementId: s.part.elementId,
  })),
  diagnostics: [],
});

/** Internals of kind `part` (line `<itemId>:part`, flags from the item); trays, packing and demisters wait for M3. */
export const internalsBuilder: Builder = ({ equipment }) => {
  const items: BuiltItem[] = [];
  const other: Partial<Record<InternalItem['kind'], number>> = {};
  equipment.internals.forEach((it, i) => {
    if (it.kind !== 'part') {
      other[it.kind] = (other[it.kind] ?? 0) + 1;
      return;
    }
    const flags: LineItem['flags'] = {};
    if (it.shopFitted !== undefined) flags.shopFitted = it.shopFitted;
    if (it.installedDuringTest !== undefined) flags.installedDuringTest = it.installedDuringTest;
    items.push({
      part: {
        instance: it.part,
        id: `${it.id}:part`,
        source: 'internals',
        sourceId: it.id,
        path: `internals.${i}.part`,
        flags,
      },
      elementId: it.part.elementId,
    });
  });
  const kinds = Object.keys(other) as InternalItem['kind'][];
  const n = kinds.reduce((s, k) => s + other[k]!, 0);
  const diagnostics =
    n === 0
      ? []
      : [
          missing(
            equipment.id,
            'internals',
            `${plural(n, 'internal')} (${kinds.join(', ')}) ${n === 1 ? 'is' : 'are'} not evaluated: no builder for ${kinds.length === 1 ? 'it' : 'them'} yet.`,
          ),
        ];
  return { items, diagnostics };
};

/**
 * Attachments: a part instance (`<itemId>:part`), or a loose fixed weight (`<itemId>:loose`, category `loose`).
 * A loose weight booked to `empty` also counts in the empty weight (`bucketOverride { empty: true }`); one booked
 * to `operating` follows the `loose` rule row as is (KERNEL §16.2).
 */
export const attachmentsBuilder: Builder = ({ equipment }) => {
  const items: BuiltItem[] = [];
  equipment.attachments.forEach((a, i) => {
    if (a.part) {
      items.push({
        part: {
          instance: a.part,
          id: `${a.id}:part`,
          source: 'attachments',
          sourceId: a.id,
          path: `attachments.${i}.part`,
        },
        elementId: a.part.elementId,
      });
      return;
    }
    if (!a.loose) return;
    const id = `${a.id}:loose`;
    const line: LineItem = {
      id,
      source: 'attachments',
      sourceId: a.id,
      label: a.loose.description,
      category: 'loose',
      primitives: [{ id: `${id}:kg`, kind: 'fixed', params: { kg: a.loose.kg }, qty: 1 }],
      flags: {},
    };
    if (a.loose.bucket === 'empty') line.bucketOverride = { empty: true };
    items.push({ line });
  });
  return { items, diagnostics: [] };
};

/** Rows a section without a builder leaves unevaluated, for `evaluate.builder-missing`. */
export function unbuiltRows(equipment: Equipment, section: BuilderSection): string | undefined {
  const n = (k: number, one: string, many?: string) => (k === 0 ? undefined : plural(k, one, many));
  switch (section) {
    case 'nozzles':
      return n(equipment.nozzles.length, 'nozzle row');
    case 'supports':
      return n(equipment.supports.length, 'support');
    case 'internals':
      return n(equipment.internals.length, 'internal');
    case 'piping':
      return n(equipment.piping.length, 'piping item');
    case 'platforms':
      return n(equipment.platforms.length, 'platform');
    case 'insulation':
      return n(equipment.insulation.length, 'insulation layer');
    case 'lining':
      return n(equipment.lining.length, 'lining layer');
    case 'attachments':
      return n(equipment.attachments.length, 'attachment');
    case 'body':
      return undefined;
  }
}

export { missing as builderMissing };
