// Internals builder (docs/KERNEL.md §5, §16.7, ADR-0027, PRD §8.6): trays (deck + support ring), packing beds
// (bed, support grid, hold-down, distributors), demister pads, and internals that are part instances. Decks,
// beds, grids and pads are rate primitives (kg/m², kg/m³) from the item or a preset row, which travels with
// its provenance; support rings are annuli of the shell material. Lengths mm, areas m², volumes m³, masses kg.
import { tableName } from '../datasets/names';
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim, fmtSig } from '../geometry/format';
import type { Element, Equipment, InternalItem } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../model/lines';
import type { Builder, BuiltItem } from './builders';
import { elementDiameters } from './elements';

/** Tray preset row used when a trays item names none: the one generic `preset.trays` row (oet-datasets 1.0.0). */
export const DEFAULT_TRAY_PRESET = 'GENERIC';
/** Tray support ring when the item gives no size (KERNEL §5): width 60 mm, thickness 10 mm. */
export const DEFAULT_TRAY_RING = Object.freeze({ widthMm: 60, thicknessMm: 10 });
/** Demister pad thickness for a kg/m³ preset when the item gives no kg/m² rate, mm (150 mm = 6 in pad). */
export const DEFAULT_DEMISTER_PAD_MM = 150;
/** Preset groups for packing support grids and hold-downs named by `presetId` (`preset.<group>`, column kgPerM2). */
export const PACKING_SUPPORT_PRESET_GROUP = 'packing-support';
export const PACKING_HOLDDOWN_PRESET_GROUP = 'packing-holddown';

/** The element an item sits in, with its diameters (mm). */
export interface HostElement {
  element: Element;
  id: number;
  od: number;
  t: number;
}

/**
 * The element an internal or platform sits in or on (KERNEL §16.7): `elementId`, else the first `shell` of a
 * vessel or exchanger body. An unknown `elementId` is `evaluate.element-unknown` (warning, the first shell is
 * used); no shell at all is `<code>` (warning) and `undefined`, and the caller leaves the item out.
 */
export function hostElement(
  equipment: Equipment,
  elementId: string | undefined,
  where: { sourceId: string; path: string; what: string; code: string },
  diagnostics: Diagnostic[],
): HostElement | undefined {
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : [];
  const host = (e: Element): HostElement => ({ element: e, ...elementDiameters(e) });
  if (elementId !== undefined) {
    const e = elements.find((x) => x.id === elementId);
    if (e) return host(e);
    diagnostics.push({
      severity: 'warning',
      code: 'evaluate.element-unknown',
      message: `${where.what}: the part of the vessel it was on is no longer there; the first shell is used.`,
      sourceId: where.sourceId,
      path: `${where.path}.elementId`,
    });
  }
  const shell = elements.find((x) => x.type === 'shell');
  if (shell) return host(shell);
  diagnostics.push({
    severity: 'warning',
    code: where.code,
    message: `${where.what}: the body has no shell element to size it from; it is left out.`,
    sourceId: where.sourceId,
    path: where.path,
  });
  return undefined;
}

/** A number from a preset row (`preset.<group>` row `key`, column `column`), with its provenance. */
export type PresetNumber =
  { ok: true; value: number; provenance: Provenance } | { ok: false; diagnostic: Diagnostic };

/**
 * `preset(group, key)[column]` as a number (KERNEL §5). A missing dataset or row is the resolver's `dataset.*`
 * diagnostic; a row without a numeric `column` is `dataset.value-missing` (error).
 */
export function presetNumber(
  datasets: DatasetResolver,
  group: string,
  key: string,
  column: string,
): PresetNumber {
  const r = datasets.preset(group, key);
  if (!r.ok) return r;
  const v = r.value.values[column];
  if (typeof v === 'number' && Number.isFinite(v))
    return { ok: true, value: v, provenance: r.value.provenance };
  return {
    ok: false,
    diagnostic: {
      severity: 'error',
      code: 'dataset.value-missing',
      message: `The ${tableName(`preset.${group}`)} have no usable value for ${key}.`,
    },
  };
}

function itemFlags(it: {
  shopFitted?: boolean | undefined;
  installedDuringTest?: boolean | undefined;
}): LineItem['flags'] {
  const flags: LineItem['flags'] = {};
  if (it.shopFitted !== undefined) flags.shopFitted = it.shopFitted;
  if (it.installedDuringTest !== undefined) flags.installedDuringTest = it.installedDuringTest;
  return flags;
}

type Ctx = { equipment: Equipment; datasets: DatasetResolver };
type Out = { items: BuiltItem[]; diagnostics: Diagnostic[] };

const spec = (id: string | undefined) => (id === undefined ? {} : { materialSpecId: id });
const crossSectionM2 = (idMm: number) => (Math.PI / 4) * (idMm / 1000) ** 2;

/** Trays of a tray item (KERNEL §5): entered, else ⌊(top − bottom) / spacing⌋ + 1, never less than 0. */
export function trayCount(it: Extract<InternalItem, { kind: 'trays' }>): number {
  const span = it.topElevation - it.bottomElevation;
  return it.count ?? Math.max(0, Math.floor(span / it.spacing + 1e-9) + 1);
}

/**
 * Trays (KERNEL §5): count = entered, else floor((top − bottom) / spacing) + 1.
 * - line `<itemId>:trays`, category `tray` (site-fitted when `shopFitted: false`, rule row `tray-site`):
 *   `:deck` `area(π/4 · ID², kg/m²)` × count, rate = `preset('trays', presetId ?? 'GENERIC').kgPerM2`,
 *   material `materialSpecId` (MTO only);
 * - line `<itemId>:rings`, category `welded-internal`, unless `supportRing: false`: `:ring`
 *   `annulus(od = ID, id = ID − 2 · w, t)` × count, w 60 / t 10 mm by default, in the shell's material.
 * ID is the host element's inside diameter (`hostElement`).
 */
function trayItems(
  it: Extract<InternalItem, { kind: 'trays' }>,
  i: number,
  { equipment, datasets }: Ctx,
): Out {
  const diagnostics: Diagnostic[] = [];
  const items: BuiltItem[] = [];
  const path = `internals.${i}`;
  const host = hostElement(
    equipment,
    it.elementId,
    { sourceId: it.id, path, what: `Trays (internal ${i + 1})`, code: 'internals.shell-missing' },
    diagnostics,
  );
  const span = it.topElevation - it.bottomElevation;
  if (it.count === undefined && span < 0) {
    diagnostics.push({
      severity: 'error',
      code: 'internals.range-invalid',
      message: `Trays (internal ${i + 1}): the top elevation is below the bottom elevation; no tray count.`,
      sourceId: it.id,
      path: `${path}.topElevation`,
    });
    return { items, diagnostics };
  }
  if (!host) return { items, diagnostics };
  const n = trayCount(it);
  const ID = host.id;
  const countNote =
    it.count === undefined ? `${n} trays = floor(${fmtDim(span)} / ${fmtDim(it.spacing)}) + 1` : `${n} trays`;

  const rate = presetNumber(datasets, 'trays', it.presetId ?? DEFAULT_TRAY_PRESET, 'kgPerM2');
  if (!rate.ok) diagnostics.push({ ...rate.diagnostic, sourceId: it.id, path: `${path}.presetId` });
  else {
    const id = `${it.id}:trays`;
    const line: LineItem = {
      id,
      source: 'internals',
      sourceId: it.id,
      label: `Trays (${it.trayType}) × ${n}`,
      category: 'tray',
      primitives: [
        {
          id: `${id}:deck`,
          kind: 'area',
          params: { areaM2: crossSectionM2(ID), kgPerM2: rate.value },
          qty: n,
          note: `${countNote}; deck π/4 × ${fmtDim(ID)}²`,
          ...spec(it.materialSpecId),
        },
      ],
      flags: itemFlags(it),
    };
    items.push({ line, provenance: { [`${id}:deck`]: [rate.provenance] }, elementId: host.element.id });
  }

  if (it.supportRing !== false) {
    const w = it.supportRing?.width ?? DEFAULT_TRAY_RING.widthMm;
    const t = it.supportRing?.thickness ?? DEFAULT_TRAY_RING.thicknessMm;
    const id = `${it.id}:rings`;
    const line: LineItem = {
      id,
      source: 'internals',
      sourceId: it.id,
      label: `Tray support rings × ${n}`,
      category: 'welded-internal',
      primitives: [
        {
          id: `${id}:ring`,
          kind: 'annulus',
          params: { od: ID, id: ID - 2 * w, t },
          qty: n,
          form: 'plate',
          note: `ring w ${fmtDim(w)} × t ${fmtDim(t)}`,
          ...spec(host.element.materialSpecId),
        },
      ],
      flags: {},
    };
    items.push({ line, elementId: host.element.id });
  }
  return { items, diagnostics };
}

/** A grid rate: the item's kg/m², else `preset(group, presetId).kgPerM2`; neither → `internals.rate-missing`. */
function gridRate(
  grid: { presetId?: string | undefined; kgPerM2?: number | undefined },
  group: string,
  datasets: DatasetResolver,
  where: { sourceId: string; path: string; what: string },
  diagnostics: Diagnostic[],
): { value: number; provenance?: Provenance } | undefined {
  if (grid.kgPerM2 !== undefined) return { value: grid.kgPerM2 };
  if (grid.presetId === undefined) {
    diagnostics.push({
      severity: 'warning',
      code: 'internals.rate-missing',
      message: `${where.what}: enter its weight in kg/m² or pick one from the list; it is left out.`,
      sourceId: where.sourceId,
      path: where.path,
    });
    return undefined;
  }
  const r = presetNumber(datasets, group, grid.presetId, 'kgPerM2');
  if (!r.ok) {
    diagnostics.push({ ...r.diagnostic, sourceId: where.sourceId, path: `${where.path}.presetId` });
    return undefined;
  }
  return { value: r.value, provenance: r.provenance };
}

/**
 * Packing bed (KERNEL §5), area A = π/4 · ID² of the host element:
 * - line `<itemId>:packing`, category `packing`: `:bed` `volume(A × bedHeight, kgPerM3)` with the item's
 *   kg/m³ or `preset('packing', presetId).kgPerM3`; `:hold-down` `area(A, kg/m²)`; `:distributor-<k>`
 *   `fixed(kg)` per distributor;
 * - line `<itemId>:support-grid`, category `welded-internal`: `:grid` `area(A, kg/m²)`.
 * Grid rates are the item's kg/m², else `preset('packing-support' | 'packing-holddown', presetId).kgPerM2`.
 */
function packingItems(
  it: Extract<InternalItem, { kind: 'packing' }>,
  i: number,
  { equipment, datasets }: Ctx,
): Out {
  const diagnostics: Diagnostic[] = [];
  const items: BuiltItem[] = [];
  const path = `internals.${i}`;
  const what = `Packing (internal ${i + 1})`;
  const host = hostElement(
    equipment,
    it.elementId,
    { sourceId: it.id, path, what, code: 'internals.shell-missing' },
    diagnostics,
  );
  if (!host) return { items, diagnostics };
  const ID = host.id;
  const A = crossSectionM2(ID);
  const id = `${it.id}:packing`;
  const primitives: Primitive[] = [];
  const provenance: Record<string, Provenance[]> = {};

  let density: { value: number; provenance?: Provenance } | undefined;
  if (it.kgPerM3 !== undefined) density = { value: it.kgPerM3 };
  else {
    const r = presetNumber(datasets, 'packing', it.presetId, 'kgPerM3');
    if (r.ok) density = { value: r.value, provenance: r.provenance };
    else diagnostics.push({ ...r.diagnostic, sourceId: it.id, path: `${path}.presetId` });
  }
  if (density) {
    primitives.push({
      id: `${id}:bed`,
      kind: 'volume',
      params: { volumeM3: A * (it.bedHeight / 1000), kgPerM3: density.value },
      qty: 1,
      note: `${it.presetId}: bed π/4 × ${fmtDim(ID)}² × ${fmtDim(it.bedHeight)}`,
    });
    if (density.provenance) provenance[`${id}:bed`] = [density.provenance];
  }
  if (it.holdDown) {
    const r = gridRate(
      it.holdDown,
      PACKING_HOLDDOWN_PRESET_GROUP,
      datasets,
      { sourceId: it.id, path: `${path}.holdDown`, what: `${what} hold-down` },
      diagnostics,
    );
    if (r) {
      primitives.push({
        id: `${id}:hold-down`,
        kind: 'area',
        params: { areaM2: A, kgPerM2: r.value },
        qty: 1,
        note: `hold-down π/4 × ${fmtDim(ID)}²`,
      });
      if (r.provenance) provenance[`${id}:hold-down`] = [r.provenance];
    }
  }
  (it.distributors ?? []).forEach((d, k) => {
    primitives.push({
      id: `${id}:distributor-${k + 1}`,
      kind: 'fixed',
      params: { kg: d.kg },
      qty: 1,
      note: d.label,
    });
  });
  if (primitives.length > 0) {
    const line: LineItem = {
      id,
      source: 'internals',
      sourceId: it.id,
      label: `Packing ${it.presetId}, bed ${fmtDim(it.bedHeight)} mm`,
      category: 'packing',
      primitives,
      flags: itemFlags(it),
    };
    items.push({ line, provenance, elementId: host.element.id });
  }

  if (it.supportGrid) {
    const r = gridRate(
      it.supportGrid,
      PACKING_SUPPORT_PRESET_GROUP,
      datasets,
      { sourceId: it.id, path: `${path}.supportGrid`, what: `${what} support grid` },
      diagnostics,
    );
    if (r) {
      const gid = `${it.id}:support-grid`;
      const line: LineItem = {
        id: gid,
        source: 'internals',
        sourceId: it.id,
        label: `Packing support grid`,
        category: 'welded-internal',
        primitives: [
          {
            id: `${gid}:grid`,
            kind: 'area',
            params: { areaM2: A, kgPerM2: r.value },
            qty: 1,
            note: `support grid π/4 × ${fmtDim(ID)}²`,
          },
        ],
        flags: {},
      };
      items.push({
        line,
        provenance: r.provenance ? { [`${gid}:grid`]: [r.provenance] } : {},
        elementId: host.element.id,
      });
    }
  }
  return { items, diagnostics };
}

/**
 * Demister pad (KERNEL §5): line `<itemId>:demister`, category `packing` (loose; `welded` → `welded-internal`),
 * `:pad` `area(A, kg/m²)` with A = item area, else π/4 · ID² of the host element, and kg/m² = the item's rate,
 * else `preset('demister', presetId).kgPerM3` × `DEFAULT_DEMISTER_PAD_MM` / 1000.
 */
function demisterItems(
  it: Extract<InternalItem, { kind: 'demister' }>,
  i: number,
  { equipment, datasets }: Ctx,
): Out {
  const diagnostics: Diagnostic[] = [];
  const items: BuiltItem[] = [];
  const path = `internals.${i}`;
  let area = it.area;
  let areaNote = area === undefined ? '' : `pad ${fmtSig(area)} m²`;
  let elementId = it.elementId;
  if (area === undefined) {
    const host = hostElement(
      equipment,
      it.elementId,
      { sourceId: it.id, path, what: `Demister (internal ${i + 1})`, code: 'internals.shell-missing' },
      diagnostics,
    );
    if (!host) return { items, diagnostics };
    area = crossSectionM2(host.id);
    areaNote = `pad π/4 × ${fmtDim(host.id)}²`;
    elementId = host.element.id;
  }
  const id = `${it.id}:demister`;
  let rate: number;
  let note = areaNote;
  const provenance: Record<string, Provenance[]> = {};
  if (it.kgPerM2 !== undefined) rate = it.kgPerM2;
  else {
    const r = presetNumber(datasets, 'demister', it.presetId, 'kgPerM3');
    if (!r.ok) {
      diagnostics.push({ ...r.diagnostic, sourceId: it.id, path: `${path}.presetId` });
      return { items, diagnostics };
    }
    rate = (r.value * DEFAULT_DEMISTER_PAD_MM) / 1000;
    note = `${areaNote}; ${fmtDim(DEFAULT_DEMISTER_PAD_MM)} mm × ${fmtDim(r.value)} kg/m³`;
    provenance[`${id}:pad`] = [r.provenance];
  }
  const line: LineItem = {
    id,
    source: 'internals',
    sourceId: it.id,
    label: `Demister ${it.presetId}`,
    category: it.welded ? 'welded-internal' : 'packing',
    primitives: [{ id: `${id}:pad`, kind: 'area', params: { areaM2: area, kgPerM2: rate }, qty: 1, note }],
    flags: itemFlags(it),
  };
  items.push({ line, provenance, elementId });
  return { items, diagnostics };
}

/**
 * Internals builder (KERNEL §5, §16.7): trays, packing and demisters as above; items of kind `part` are part
 * instances (line `<itemId>:part`) with the item's `shopFitted` / `installedDuringTest` flags. Item order is
 * kept; a builder diagnostic never stops the other items.
 */
export const internalsBuilder: Builder = (ctx) => {
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  ctx.equipment.internals.forEach((it, i) => {
    let out: Out;
    switch (it.kind) {
      case 'part':
        out = {
          items: [
            {
              part: {
                instance: it.part,
                id: `${it.id}:part`,
                source: 'internals',
                sourceId: it.id,
                path: `internals.${i}.part`,
                flags: itemFlags(it),
              },
              elementId: it.part.elementId,
            },
          ],
          diagnostics: [],
        };
        break;
      case 'trays':
        out = trayItems(it, i, ctx);
        break;
      case 'packing':
        out = packingItems(it, i, ctx);
        break;
      case 'demister':
        out = demisterItems(it, i, ctx);
        break;
    }
    items.push(...out.items);
    diagnostics.push(...out.diagnostics);
  });
  return { items, diagnostics };
};
