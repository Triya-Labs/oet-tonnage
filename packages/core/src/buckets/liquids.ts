// Operating liquid, hydrotest water and internals displacement as line items (docs/KERNEL.md §8, PRD §6,
// §8.3, §9.6, ADR-0015). Volumes come from the caller through a compartment resolver (vessel geometry,
// exchanger sides); this module never computes geometry. Each liquid becomes a LineItem of `volume`
// primitives (gross volume +1, displaced volume −1) or one `fixed` primitive for a water weight override,
// so its mass, basis and negative-mass floor come from the same geometry code as every other line.
import { fmtDim, fmtSig } from '../geometry/format';
import type { Hydrotest, LiquidSpec } from '../model/equipment';
import type { Diagnostic, LineItem, LinePosition, Primitive } from '../model/lines';
import type { BucketOverride } from '../model/scalars';

/** An exchanger side. */
export type LiquidSide = 'shell' | 'tube';

/** Which inside space a liquid fills: the whole vessel, one element, and/or one exchanger side. */
export interface CompartmentQuery {
  side?: LiquidSide | undefined;
  elementId?: string | undefined;
}

/**
 * An inside space supplied by the caller (geometry/heads partial volumes, exchanger side volumes).
 * Levels are in the same datum as `LiquidSpec.levelMm` (vertical: from the bottom tangent line; horizontal:
 * from the bottom of the inside diameter), mm.
 */
export interface Compartment {
  /** Shown in diagnostics, e.g. `whole vessel`, `shell side`. */
  label?: string | undefined;
  /** Full inside volume, m³ (for exchanger shell sides, with the bundle already deducted). */
  fullVolumeM3: number;
  /** Lowest and highest liquid level, mm; `levelPct` p maps to `min + p · (max − min)`. */
  levelRangeMm: { min: number; max: number };
  /**
   * Level a full fill reaches, mm (a tank: the top of the shell, ADR-0075). When set, a full fill counts each
   * displacer by its submerged fraction at this level, like a fill to a level; omitted → every displacer whole.
   */
  fullLevelMm?: number | undefined;
  /**
   * Highest level a stated level may reach, mm, above `levelRangeMm.max` (a tank: the roof apex, so a test to just
   * above the roof-to-shell joint fills the roof space). Omitted → `levelRangeMm.max`. `levelPct` still maps over
   * `levelRangeMm`.
   */
  maxLevelMm?: number | undefined;
  /** Inside volume below `levelMm`, m³, for `min ≤ levelMm ≤ (maxLevelMm ?? max)`. */
  volumeAtLevelM3: (levelMm: number) => number;
  /**
   * Where the inside space below `levelMm` has its centroid, in body layout coordinates (KERNEL §16.14, ADR-0111);
   * the liquid line's position. Omitted or `undefined` → the line has no position (left out of the CG).
   */
  centroidMm?: ((levelMm: number) => LinePosition | undefined) | undefined;
}

/**
 * An evaluated item that can displace liquid (internals, coils…), built by `evaluate/` from a line.
 * `displacedM3` is the item's material volume (see `lineDisplacementM3`).
 */
export interface Displacer {
  lineId: string;
  /** Material volume, m³ (≥ 0). */
  displacedM3: number;
  /** The `installedDuringTest` flag of the line (KERNEL §8): only flagged items displace. */
  installedDuringTest: boolean;
  /** Whether the item is in the vessel at the shop test (line `shopFitted !== false`). */
  shopFitted: boolean;
  /** Element the item sits in; a per-element liquid only counts its own items. Omitted: any. */
  elementId?: string | undefined;
  /** Exchanger side; omitted counts as the shell side. */
  side?: LiquidSide | undefined;
  /**
   * Levels the item spans, mm, same datum as the liquid level. A level part-way up submerges that fraction
   * (linear); omitted → counted fully submerged at any level.
   */
  levelRangeMm?: { from: number; to: number } | undefined;
}

/** Everything the liquid lines need from the evaluation context. */
export interface LiquidContext {
  /** Owner of the lines; line ids are `<equipmentId>:liquid:<i>` and `<equipmentId>:test-water:<shop|site>[:side]`. */
  equipmentId: string;
  /** `undefined` when the compartment does not exist (e.g. a deleted element): an error diagnostic. */
  resolveCompartment: (query: CompartmentQuery) => Compartment | undefined;
  displacers?: readonly Displacer[] | undefined;
  /** kg/m³, from `resolveTestWaterDensity`. */
  testWaterDensityKgM3: number;
  /** Exchangers: `['shell', 'tube']`, one test water line per side. Omitted: one line for the whole vessel. */
  testSides?: readonly LiquidSide[] | undefined;
  /**
   * Exchangers: the side of an operating liquid entered with neither a side nor an element (`shell`), with info
   * `liquid.side-default`. Omitted: such a liquid fills the whole vessel.
   */
  defaultSide?: LiquidSide | undefined;
  /**
   * A silo (ADR-0084): the operating "liquid" is a stored bulk material, its density the bulk density. Same
   * volumes and buckets; the lines and diagnostics say "Stored material" instead of "Operating liquid".
   */
  storedMaterial?: boolean | undefined;
}

export interface LiquidLinesResult {
  lines: LineItem[];
  diagnostics: Diagnostic[];
  /**
   * Line id → position of the liquid (KERNEL §16.14): the centroid of the gross space below the level (displacement
   * is left where the liquid is). Present only when a compartment gives centroids.
   */
  positions?: Record<string, LinePosition>;
}

/** Records the centroid of `c` below `level` (full: `fullLevelMm`, else the top of the range) as `id`'s position. */
function place(
  out: LiquidLinesResult,
  id: string,
  c: Compartment | undefined,
  level: number | undefined,
): void {
  if (!c?.centroidMm) return;
  const p = c.centroidMm(level ?? c.fullLevelMm ?? c.levelRangeMm.max);
  if (!p) return;
  (out.positions ??= {})[id] = p;
}

/**
 * Test water density, kg/m³ (KERNEL §8): `hydrotest.densityOverride ?? equipment settingsOverride
 * testWaterDensity ?? project testWaterDensity`.
 */
export function resolveTestWaterDensity(
  hydrotest: Pick<Hydrotest, 'densityOverride'>,
  project: { testWaterDensity: number },
  equipment?: { testWaterDensity?: number | undefined } | undefined,
): number {
  return hydrotest.densityOverride ?? equipment?.testWaterDensity ?? project.testWaterDensity;
}

/**
 * Material volume of an evaluated line, m³, for displacement: the geometry `solidVolumeM3` when the line's
 * primitives are density kinds, else `finishedKg / densityKgM3` (rate kinds such as tray decks). `undefined`
 * when neither is available.
 */
export function lineDisplacementM3(
  line: { finishedKg: number; solidVolumeM3?: number | undefined },
  densityKgM3?: number | undefined,
): number | undefined {
  if (line.solidVolumeM3 !== undefined && Number.isFinite(line.solidVolumeM3)) return line.solidVolumeM3;
  if (densityKgM3 !== undefined && Number.isFinite(densityKgM3) && densityKgM3 > 0) {
    return line.finishedKg / densityKgM3;
  }
  return undefined;
}

type Mode = 'operating' | 'shop' | 'site';

/** Valid displacers; invalid ones are reported once and dropped. */
function validDisplacers(ds: readonly Displacer[], diagnostics: Diagnostic[]): Displacer[] {
  const out: Displacer[] = [];
  for (const d of ds) {
    const r = d.levelRangeMm;
    const ok =
      Number.isFinite(d.displacedM3) &&
      d.displacedM3 >= 0 &&
      (r === undefined || (Number.isFinite(r.from) && Number.isFinite(r.to)));
    if (ok) out.push(d);
    else
      diagnostics.push({
        severity: 'warning',
        code: 'displacement.invalid',
        message: `Displaced volume of ${d.lineId} is not a finite volume ≥ 0 with a finite level range; ignored.`,
        sourceId: d.lineId,
      });
  }
  return out;
}

/** Fraction of an item below `levelMm` (`undefined` level = full fill). */
function submerged(d: Displacer, levelMm: number | undefined): number {
  const r = d.levelRangeMm;
  if (levelMm === undefined || r === undefined) return 1;
  if (r.to <= r.from) return levelMm >= r.from ? 1 : 0;
  return Math.min(1, Math.max(0, (levelMm - r.from) / (r.to - r.from)));
}

/** Items that displace in this mode and compartment (KERNEL §8 selection). */
function selected(ds: readonly Displacer[], mode: Mode, q: CompartmentQuery): Displacer[] {
  return ds.filter(
    (d) =>
      d.installedDuringTest &&
      (mode !== 'shop' || d.shopFitted) &&
      (q.elementId === undefined || d.elementId === q.elementId) &&
      (q.side === undefined || (d.side ?? 'shell') === q.side),
  );
}

/** `+gross` and, when anything displaces, `−displaced` volume primitives at `density`. */
function volumePrimitives(
  lineId: string,
  grossM3: number,
  density: number,
  ds: readonly Displacer[],
  levelMm: number | undefined,
  where: string,
): Primitive[] {
  const prims: Primitive[] = [
    {
      id: `${lineId}:volume`,
      kind: 'volume',
      params: { volumeM3: grossM3, kgPerM3: density },
      qty: 1,
      note: `${where}: ${fmtSig(grossM3)} m³`,
    },
  ];
  let displaced = 0;
  const parts: string[] = [];
  for (const d of ds) {
    const v = d.displacedM3 * submerged(d, levelMm);
    if (v <= 0) continue;
    displaced += v;
    parts.push(`${d.lineId} ${fmtSig(v)} m³`);
  }
  if (displaced > 0) {
    prims.push({
      id: `${lineId}:displaced`,
      kind: 'volume',
      params: { volumeM3: displaced, kgPerM3: density },
      qty: -1,
      note: `displaced by ${parts.join(', ')}`,
    });
  }
  return prims;
}

function where(q: CompartmentQuery, c: Compartment): string {
  if (q.side !== undefined) return `${q.side} side`;
  if (q.elementId !== undefined) return `element ${q.elementId}`;
  return c.label ?? 'whole vessel';
}

function missingCompartment(ctx: LiquidContext, q: CompartmentQuery, path: string): Diagnostic {
  const what =
    q.elementId !== undefined
      ? `element ${q.elementId}${q.side ? ` (${q.side} side)` : ''}`
      : q.side !== undefined
        ? `the ${q.side} side`
        : 'the vessel';
  return {
    severity: 'error',
    code: 'liquid.compartment-missing',
    message: `No inside volume for ${what}; this liquid is not counted.`,
    sourceId: ctx.equipmentId,
    path,
  };
}

/**
 * Clamps a level into `min … (maxLevelMm ?? max)`, reporting when it was outside (warning) and when it lies above
 * the range's top, in the space over the full level (info `liquid.level-above-full`).
 */
function clampLevel(
  levelMm: number,
  c: Compartment,
  ctx: LiquidContext,
  path: string,
  diagnostics: Diagnostic[],
): number {
  const { min, max } = c.levelRangeMm;
  const top = Math.max(max, c.maxLevelMm ?? max);
  let level = levelMm;
  if (levelMm < min || levelMm > top) {
    level = Math.min(top, Math.max(min, levelMm));
    diagnostics.push({
      severity: 'warning',
      code: 'liquid.level-out-of-range',
      message: `Level ${fmtDim(levelMm)} mm is outside ${fmtDim(min)} … ${fmtDim(top)} mm; ${fmtDim(level)} mm used.`,
      sourceId: ctx.equipmentId,
      path,
    });
  }
  if (level > max) {
    diagnostics.push({
      severity: 'info',
      code: 'liquid.level-above-full',
      message: `Level ${fmtDim(level)} mm is above the full level ${fmtDim(max)} mm (${c.label ?? 'compartment'}); the space above it is filled up to the level.`,
      sourceId: ctx.equipmentId,
      path,
    });
  }
  return level;
}

/**
 * Operating liquid lines (KERNEL §8, PRD §8.3), one per spec in order, category `liquid`:
 * `volumeAtLevel(level) × density − Σ displaced volume × density`, where the displacing items are those
 * flagged `installedDuringTest` in the same compartment, each × its submerged fraction at the level.
 * `levelPct` p is the level `min + p · (max − min)` of the compartment range; no level means full (info
 * diagnostic); an exchanger liquid with neither side nor element goes to `ctx.defaultSide` (info); a level outside the range is clamped (warning); a missing compartment skips the spec (error).
 * Label `Operating liquid[ (<spec label>)], <where>, <density> kg/m³, <level>`; with `ctx.storedMaterial` (a silo,
 * ADR-0084) `Stored material[ (<spec label>)], …`, the density being the bulk density.
 * Volumes m³, levels mm, densities kg/m³.
 */
export function operatingLiquidLines(liquids: readonly LiquidSpec[], ctx: LiquidContext): LiquidLinesResult {
  const diagnostics: Diagnostic[] = [];
  const lines: LineItem[] = [];
  const out: LiquidLinesResult = { lines, diagnostics };
  if (liquids.length === 0) return out;
  const ds = validDisplacers(ctx.displacers ?? [], diagnostics);
  liquids.forEach((spec, i) => {
    const base = `liquids[${i}]`;
    const q: CompartmentQuery = {};
    if (spec.side !== undefined) q.side = spec.side;
    if (spec.elementId !== undefined) q.elementId = spec.elementId;
    if (q.side === undefined && q.elementId === undefined && ctx.defaultSide !== undefined) {
      q.side = ctx.defaultSide;
      diagnostics.push({
        severity: 'info',
        code: 'liquid.side-default',
        message: `No side given for this liquid; the ${ctx.defaultSide} side is used.`,
        sourceId: ctx.equipmentId,
        path: `${base}.side`,
      });
    }
    const c = ctx.resolveCompartment(q);
    if (!c) {
      const path =
        spec.elementId !== undefined ? `${base}.elementId` : spec.side !== undefined ? `${base}.side` : base;
      diagnostics.push(missingCompartment(ctx, q, path));
      return;
    }
    const { min, max } = c.levelRangeMm;
    let level: number | undefined;
    let gross: number;
    if (spec.levelMm !== undefined) {
      level = clampLevel(spec.levelMm, c, ctx, `${base}.levelMm`, diagnostics);
      gross = c.volumeAtLevelM3(level);
    } else if (spec.levelPct !== undefined) {
      level = clampLevel(min + spec.levelPct * (max - min), c, ctx, `${base}.levelPct`, diagnostics);
      gross = c.volumeAtLevelM3(level);
    } else {
      diagnostics.push({
        severity: 'info',
        code: 'liquid.level-missing',
        message: ctx.storedMaterial
          ? 'No fill level given; the compartment is taken as full of stored material.'
          : 'No liquid level given; the compartment is taken as full.',
        sourceId: ctx.equipmentId,
        path: base,
      });
      gross = c.fullVolumeM3;
    }
    const id = `${ctx.equipmentId}:liquid:${i}`;
    const at = where(q, c);
    const levelText = level === undefined ? 'full' : `level ${fmtDim(level)} mm`;
    lines.push({
      id,
      source: 'liquid',
      sourceId: ctx.equipmentId,
      label: `${ctx.storedMaterial ? 'Stored material' : 'Operating liquid'}${spec.label === undefined ? '' : ` (${spec.label})`}, ${at}, ${fmtDim(spec.density)} kg/m³, ${levelText}`,
      category: 'liquid',
      primitives: volumePrimitives(
        id,
        gross,
        spec.density,
        selected(ds, 'operating', q),
        level ?? c.fullLevelMm,
        at,
      ),
      flags: {},
    });
    place(out, id, c, level);
  });
  return out;
}

/** Test water lines land only in their own hydrotest bucket; the `test-water` rule row decides that one. */
const SHOP_ONLY: BucketOverride = { fabrication: false, empty: false, operating: false, siteHydro: false };
const SITE_ONLY: BucketOverride = { fabrication: false, empty: false, operating: false, shopHydro: false };

/**
 * Hydrotest water lines (KERNEL §8, PRD §6, §9.6), category `test-water`:
 * - shop (when `shopFill` is `full`): full inside volume − displacement of items flagged
 *   `installedDuringTest` and shop-fitted, × test water density; bucket override keeps it to `shopHydro`;
 * - site: full volume (or the volume at `hydrotest.levelMm` when `siteFill` is `level`) − displacement of
 *   every flagged item (× submerged fraction at that level); kept to `siteHydro`;
 * - exchangers (`ctx.testSides`): one line per side per test, so each hydrotest bucket carries both sides
 *   full (the conservative test weight) and the BOM shows each side;
 * - `waterWeightOverride` replaces the computed water of each test by one `fixed` line of that mass, kg.
 */
export function testWaterLines(hydrotest: Hydrotest, ctx: LiquidContext): LiquidLinesResult {
  const diagnostics: Diagnostic[] = [];
  const lines: LineItem[] = [];
  const out: LiquidLinesResult = { lines, diagnostics };
  const ds = validDisplacers(ctx.displacers ?? [], diagnostics);
  const density = ctx.testWaterDensityKgM3;
  const tests: { key: 'shop' | 'site'; title: string; override: BucketOverride; path: string }[] = [];
  if (hydrotest.shopFill === 'full')
    tests.push({
      key: 'shop',
      title: 'Shop hydrotest water',
      override: SHOP_ONLY,
      path: 'hydrotest.shopFill',
    });
  tests.push({ key: 'site', title: 'Site hydrotest water', override: SITE_ONLY, path: 'hydrotest.siteFill' });

  let siteLevel: number | undefined;
  const siteToLevel = hydrotest.siteFill === 'level';
  if (siteToLevel) {
    if (hydrotest.levelMm === undefined) {
      diagnostics.push({
        severity: 'warning',
        code: 'hydrotest.level-missing',
        message: 'Site hydrotest is to a level but no level is given; full is used.',
        sourceId: ctx.equipmentId,
        path: 'hydrotest.levelMm',
      });
    } else siteLevel = hydrotest.levelMm;
  }

  for (const t of tests) {
    const id = `${ctx.equipmentId}:test-water:${t.key}`;
    if (hydrotest.waterWeightOverride !== undefined) {
      lines.push({
        id,
        source: 'liquid',
        sourceId: ctx.equipmentId,
        label: `${t.title} (override)`,
        category: 'test-water',
        primitives: [
          {
            id: `${id}:override`,
            kind: 'fixed',
            params: { kg: hydrotest.waterWeightOverride },
            qty: 1,
            note: 'hydrotest water weight override',
          },
        ],
        flags: {},
        bucketOverride: { ...t.override },
      });
      place(out, id, ctx.resolveCompartment({}), undefined);
      continue;
    }
    const sides: (LiquidSide | undefined)[] =
      ctx.testSides && ctx.testSides.length > 0 ? [...ctx.testSides] : [undefined];
    for (const side of sides) {
      const q: CompartmentQuery = side === undefined ? {} : { side };
      const c = ctx.resolveCompartment(q);
      if (!c) {
        diagnostics.push(missingCompartment(ctx, q, t.path));
        continue;
      }
      let level: number | undefined;
      let gross = c.fullVolumeM3;
      if (t.key === 'site' && siteLevel !== undefined) {
        level = clampLevel(siteLevel, c, ctx, 'hydrotest.levelMm', diagnostics);
        gross = c.volumeAtLevelM3(level);
      }
      const lineId = side === undefined ? id : `${id}:${side}`;
      const at = where(q, c);
      const parts = [t.title];
      if (side !== undefined) parts.push(`${side} side`);
      parts.push(`${fmtDim(density)} kg/m³`);
      parts.push(level === undefined ? 'full' : `to ${fmtDim(level)} mm`);
      lines.push({
        id: lineId,
        source: 'liquid',
        sourceId: ctx.equipmentId,
        label: parts.join(', '),
        category: 'test-water',
        primitives: volumePrimitives(
          lineId,
          gross,
          density,
          selected(ds, t.key, q),
          level ?? c.fullLevelMm,
          at,
        ),
        flags: {},
        bucketOverride: { ...t.override },
      });
      place(out, lineId, c, level);
    }
  }
  return out;
}
