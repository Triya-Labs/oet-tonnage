// Liquids, hydrotest and displacement (PRD §6, §8.3, KERNEL §8, ADR-0035). Rows of the operating-liquid table
// are the model's `LiquidSpec`s plus a UI-only `id` (stripped on write; the model has none). Volumes, masses
// and valid level ranges come from the kernel (`EquipmentResult` lines, `bodyCompartment`); nothing here
// computes a weight or a volume.
import {
  display,
  unitLabel,
  type Compartment,
  type Diagnostic,
  type Element,
  type Equipment,
  type EquipmentResult,
  type EvaluatedLine,
  type LiquidSpec,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { localizeLabel } from '../app/lineLabel';
import { unitVars } from '../app/unitText';
import {
  computedColumn,
  quantityColumn,
  selectColumn,
  textColumn,
  type CellValue,
  type Column,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';

export type Hydrotest = Equipment['hydrotest'];
export type LiquidRow = LiquidSpec & { id: string };

export const WHOLE = 'whole';

const ids = new WeakMap<LiquidSpec, string>();
/** The UI row id of a spec object, minted on first sight (`mint`). */
export function specId(spec: LiquidSpec, mint: () => string): string {
  let id = ids.get(spec);
  if (id === undefined) {
    id = mint();
    ids.set(spec, id);
  }
  return id;
}
/** Records the id of a spec the table just wrote, so the row keeps its identity (focus, undo). */
export function adoptId(spec: LiquidSpec, id: string): void {
  ids.set(spec, id);
}
/** Water density the helper text refers to when nothing is overridden is the project's; not stored here. */
export const toRow = (spec: LiquidSpec, id: string): LiquidRow => ({ ...spec, id });
export function toSpec(row: LiquidRow): LiquidSpec {
  const { id: _id, ...spec } = row;
  return spec;
}

/** A new liquid: whole vessel, full, density from the last row or water-like 1000 kg/m³ (visible, editable). */
export function newLiquid(id: string, rows: readonly LiquidRow[]): LiquidRow {
  const like = rows[rows.length - 1];
  const row: LiquidRow = { id, density: like?.density ?? 1000 };
  if (like?.side) row.side = like.side;
  return row;
}

/** Kernel diagnostics by liquid row index and field (`liquids[i].<field>` paths, buckets/liquids.ts). */
export function liquidDiagnostics(diagnostics: readonly Diagnostic[]): Map<number, Map<string, string>> {
  const out = new Map<number, Map<string, string>>();
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    const m = /^liquids\[(\d+)\](?:\.(\w+))?$/.exec(d.path ?? '');
    if (!m) continue;
    const i = Number(m[1]);
    const field = m[2] ?? 'scope';
    const by = out.get(i) ?? new Map<string, string>();
    if (!by.has(field)) by.set(field, d.message);
    out.set(i, by);
  }
  return out;
}

/** Kernel diagnostics of the hydrotest by field. */
export function hydrotestDiagnostics(diagnostics: readonly Diagnostic[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    const m = /^hydrotest(?:\.(\w+))?$/.exec(d.path ?? '');
    if (m && !out.has(m[1] ?? 'shopFill')) out.set(m[1] ?? 'shopFill', d.message);
  }
  return out;
}

/** Operating liquid lines by row index (`<equipmentId>:liquid:<i>`). */
export function liquidLines(result: EquipmentResult | null, equipmentId: string): Map<number, EvaluatedLine> {
  const out = new Map<number, EvaluatedLine>();
  const prefix = `${equipmentId}:liquid:`;
  for (const l of result?.lines ?? []) {
    if (l.id.startsWith(prefix)) out.set(Number(l.id.slice(prefix.length)), l);
  }
  return out;
}

export interface TestWater {
  shop: EvaluatedLine[];
  site: EvaluatedLine[];
}
/** Test water lines (one per side for exchangers) of the shop and the site test. */
export function testWaterLines(result: EquipmentResult | null, equipmentId: string): TestWater {
  const out: TestWater = { shop: [], site: [] };
  for (const l of result?.lines ?? []) {
    if (l.id.startsWith(`${equipmentId}:test-water:shop`)) out.shop.push(l);
    else if (l.id.startsWith(`${equipmentId}:test-water:site`)) out.site.push(l);
  }
  return out;
}

export const sumKg = (lines: readonly EvaluatedLine[]): number => lines.reduce((s, l) => s + l.finishedKg, 0);
export const sumVolume = (lines: readonly EvaluatedLine[]): number | undefined =>
  lines.some((l) => l.volumeM3 !== undefined) ? lines.reduce((s, l) => s + (l.volumeM3 ?? 0), 0) : undefined;

/** One item that displaces test or operating liquid when flagged installed-during-test (KERNEL §8.1). */
export interface DisplacerRow {
  id: string;
  label: string;
  source: string;
  shopFitted: boolean;
  /**
   * Displaced volume, m³: the kernel's `displacedM3` (exchanger tubes: outside volume, KERNEL §6.6), else (older
   * results) the material volume of the line's primitives; undefined when the line has neither.
   */
  volumeM3: number | undefined;
  basis: string;
}

export function displacerRows(result: EquipmentResult | null): DisplacerRow[] {
  const solid = new Map<string, number>();
  for (const p of result?.primitives ?? []) {
    if (p.solidVolumeM3 !== undefined) solid.set(p.lineId, (solid.get(p.lineId) ?? 0) + p.solidVolumeM3);
  }
  return (result?.lines ?? [])
    .filter((l) => l.flags.installedDuringTest === true)
    .map((l) => ({
      id: l.id,
      label: l.label,
      source: l.source,
      shopFitted: l.flags.shopFitted !== false,
      volumeM3: l.displacedM3 ?? solid.get(l.id),
      basis: l.basis,
    }));
}

export function scopeOptions(elements: readonly Element[]): SelectOption[] {
  return [
    { value: WHOLE, label: t('liquids.scopeWhole'), aliases: ['whole', 'vessel', 'all'] },
    ...elements.map((e, i) => ({
      value: e.id,
      label: tf('liquids.scopeElement', { n: i + 1, type: t(`element.${e.type}` as StringKey) }),
    })),
  ];
}

/**
 * The valid-level hint of a compartment: `Valid level 0 to 12 000 mm …`; a compartment that accepts levels above
 * its range (`maxLevelMm`, a tank's roof space, ADR-0075) adds where they end, and one with a `fullLevelMm` says
 * what a full fill reaches. Levels come from the kernel; nothing is computed here.
 */
export function levelRangeText(
  c: Compartment | undefined,
  unitSystem: UnitSystem,
  rounding?: RoundingTable,
): string {
  if (!c) return t('liquids.noCompartment');
  const opts = rounding ? { rounding } : {};
  const len = (mm: number) => display(mm, 'length', unitSystem, opts).text;
  const unit = unitLabel('length', unitSystem);
  const range = tf('liquids.levelRange', {
    min: len(c.levelRangeMm.min),
    max: len(c.levelRangeMm.max),
    unit,
  });
  const roof =
    c.maxLevelMm !== undefined && c.maxLevelMm > c.levelRangeMm.max
      ? ` ${tf('liquids.levelRoof', { max: len(c.maxLevelMm), unit })}`
      : '';
  const full =
    c.fullLevelMm !== undefined ? ` ${tf('liquids.levelFull', { level: len(c.fullLevelMm), unit })}` : '';
  return range + roof + full;
}

export interface LiquidColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  scopes: readonly SelectOption[];
  exchanger: boolean;
  /** A silo (ADR-0084): the rows are its stored material; density and mass headers say so. */
  stored?: boolean;
  /** Kernel compartment per scope value (`WHOLE` or element id), for range hints and the % column. */
  compartment: (scope: string, side?: 'shell' | 'tube') => Compartment | undefined;
  /** Evaluated liquid line and kernel diagnostics by row id (the panel maps row index → id). */
  lines: ReadonlyMap<string, EvaluatedLine>;
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

const without = <K extends keyof LiquidRow>(row: LiquidRow, ...keys: K[]): LiquidRow => {
  const next = { ...row };
  for (const k of keys) delete next[k];
  return next;
};

export function liquidColumns(o: LiquidColumnsOptions): Column<LiquidRow>[] {
  const { unitSystem, rounding } = o;
  const opts = rounding ? { rounding } : {};
  const kernel = (row: LiquidRow, _rows: readonly LiquidRow[], field: string) =>
    o.kernel.get(row.id)?.get(field);
  const scopeOf = (row: LiquidRow) => row.elementId ?? WHOLE;
  const rangeText = (row: LiquidRow): string =>
    levelRangeText(o.compartment(scopeOf(row), row.side), unitSystem, rounding);

  const level = quantityColumn<LiquidRow>({
    id: 'levelMm',
    field: 'levelMm',
    header: t('liquids.col.level'),
    description: t('liquids.col.levelDescription', unitVars(unitSystem)),
    width: 96,
    quantity: 'length',
    unitSystem,
    ...(rounding && { rounding }),
    aliases: ['level', 'lvl', 'height'],
    validate: (_v, row, rows) => kernel(row, rows, 'levelMm'),
  });
  const levelCol: Column<LiquidRow> = {
    ...level,
    set: (row, value: CellValue) =>
      typeof value === 'number' ? without({ ...row, levelMm: value }, 'levelPct') : without(row, 'levelMm'),
    basis: (row) => rangeText(row),
  };

  const pctCol: Column<LiquidRow> = {
    id: 'levelPct',
    header: t('liquids.col.levelPct'),
    unit: '%',
    description: t('liquids.col.levelPctDescription'),
    kind: 'number',
    width: 80,
    aliases: ['%', 'fill', 'fill %', 'level %'],
    get: (row) => (row.levelPct === undefined ? null : row.levelPct * 100),
    format: (v) => (typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : '—'),
    parse: (text) => {
      const s = text.trim().replace(/%$/, '').trim();
      if (s === '') return { ok: true, value: null };
      const n = Number(s);
      return Number.isFinite(n)
        ? { ok: true, value: n }
        : { ok: false, message: tf('liquids.error.number', { text: s }) };
    },
    validate: (v, row, rows) =>
      typeof v === 'number' && (v < 0 || v > 100) ? t('liquids.error.pct') : kernel(row, rows, 'levelPct'),
    set: (row, value) =>
      typeof value === 'number'
        ? without({ ...row, levelPct: Math.min(Math.max(value, 0), 100) / 100 }, 'levelMm')
        : without(row, 'levelPct'),
  };

  const density = quantityColumn<LiquidRow>({
    id: 'density',
    field: 'density',
    header: t(o.stored ? 'template.silo.liquids.density' : 'liquids.col.density'),
    description: t(o.stored ? 'template.silo.liquids.densityDescription' : 'liquids.col.densityDescription'),
    width: 96,
    quantity: 'density',
    unitSystem,
    ...(rounding && { rounding }),
    aliases: ['density', 'rho', 'sg'],
    validate: (v) => (typeof v !== 'number' || !(v > 0) ? t('liquids.error.density') : undefined),
  });

  const columns: Column<LiquidRow>[] = [
    {
      ...selectColumn<LiquidRow>({
        id: 'scope',
        field: 'elementId',
        header: t('liquids.col.scope'),
        description: t('liquids.col.scopeDescription'),
        width: 190,
        options: o.scopes,
        aliases: ['element', 'compartment'],
        validate: (_v, row, rows) => kernel(row, rows, 'scope') ?? kernel(row, rows, 'elementId'),
      }),
      get: (row) => row.elementId ?? WHOLE,
      set: (row, value) =>
        typeof value === 'string' && value !== WHOLE
          ? { ...row, elementId: value }
          : without(row, 'elementId'),
    },
  ];
  if (o.exchanger) {
    columns.push({
      ...selectColumn<LiquidRow>({
        id: 'side',
        field: 'side',
        header: t('liquids.col.side'),
        width: 84,
        options: [
          { value: 'shell', label: t('liquids.side.shell') },
          { value: 'tube', label: t('liquids.side.tube') },
        ],
        validate: (_v, row, rows) => kernel(row, rows, 'side'),
      }),
      set: (row, value) =>
        value === 'shell' || value === 'tube' ? { ...row, side: value } : without(row, 'side'),
    });
  }
  columns.push(levelCol, pctCol, {
    ...density,
    set: (row, value) => ({ ...row, density: typeof value === 'number' ? value : 0 }),
  });
  columns.push(
    computedColumn<LiquidRow>({
      id: 'volume',
      header: t('liquids.col.volume'),
      unit: unitLabel('volume', unitSystem),
      width: 88,
      get: (row) => o.lines.get(row.id)?.volumeM3 ?? null,
      format: (v) => (typeof v === 'number' ? display(v, 'volume', unitSystem, opts).text : '—'),
      basis: (row) => o.lines.get(row.id)?.basis,
    }),
    computedColumn<LiquidRow>({
      id: 'mass',
      header: t(o.stored ? 'template.silo.liquids.mass' : 'liquids.col.mass'),
      unit: unitLabel('itemMass', unitSystem),
      width: 96,
      get: (row) => o.lines.get(row.id)?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? display(v, 'itemMass', unitSystem, opts).text : '—'),
      basis: (row) => o.lines.get(row.id)?.basis,
    }),
  );
  // What is stored (LiquidSpec.label, ADR-0084), printed in the BOM line; blank removes it. Last, so the cells of
  // the existing columns keep their positions.
  columns.push({
    ...textColumn<LiquidRow>({
      id: 'label',
      field: 'label',
      header: t('liquids.col.label'),
      description: t('liquids.col.labelDescription'),
      width: 120,
      aliases: ['name', 'material', 'fluid', 'service'],
    }),
    set: (row, value) =>
      typeof value === 'string' && value.trim() !== ''
        ? { ...row, label: value.trim() }
        : without(row, 'label'),
  });
  return columns;
}

// ── hydrotest (one-row table) ──────────────────────────────────────────────────────────────────

export interface HydrotestRow extends Hydrotest {
  id: 'hydrotest';
}
export const HYDROTEST_ID = 'hydrotest';
export const toHydrotestRow = (h: Hydrotest): HydrotestRow => ({ ...h, id: HYDROTEST_ID });
export function toHydrotest(row: HydrotestRow): Hydrotest {
  const { id: _id, ...h } = row;
  return h;
}

export interface HydrotestColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  /** Project / equipment test water density in force, kg/m³, for the density hint. */
  densityInForce: number;
  shop: TestWater['shop'];
  site: TestWater['site'];
  /** Valid site level range text from the kernel compartment. */
  rangeText: string;
  kernel: ReadonlyMap<string, string>;
}

const optional = (
  row: HydrotestRow,
  field: 'levelMm' | 'densityOverride' | 'waterWeightOverride',
  value: CellValue,
): HydrotestRow => {
  if (typeof value === 'number') return { ...row, [field]: value };
  const { [field]: _drop, ...rest } = row;
  return rest as HydrotestRow;
};

export function hydrotestColumns(o: HydrotestColumnsOptions): Column<HydrotestRow>[] {
  const { unitSystem, rounding } = o;
  const opts = rounding ? { rounding } : {};
  const q = (
    id: 'levelMm' | 'densityOverride' | 'waterWeightOverride',
    quantity: 'length' | 'density' | 'itemMass',
    header: StringKey,
    description: StringKey,
    extra: Partial<Column<HydrotestRow>> = {},
  ): Column<HydrotestRow> => ({
    ...quantityColumn<HydrotestRow>({
      id,
      field: id,
      header: t(header),
      description: t(description),
      width: 110,
      quantity,
      unitSystem,
      ...(rounding && { rounding }),
      validate: (_v, row) =>
        id === 'levelMm' && row.siteFill !== 'level' && row.levelMm !== undefined
          ? t('liquids.error.levelUnused')
          : o.kernel.get(id),
    }),
    set: (row, value) => optional(row, id, value),
    ...extra,
  });
  const water = (
    id: string,
    header: StringKey,
    lines: readonly EvaluatedLine[],
    pick: 'kg' | 'm3',
  ): Column<HydrotestRow> =>
    computedColumn<HydrotestRow>({
      id,
      header: t(header),
      unit: unitLabel(pick === 'kg' ? 'itemMass' : 'volume', unitSystem),
      width: 104,
      get: () => (lines.length === 0 ? null : pick === 'kg' ? sumKg(lines) : (sumVolume(lines) ?? null)),
      format: (v) =>
        typeof v === 'number'
          ? display(v, pick === 'kg' ? 'itemMass' : 'volume', unitSystem, opts).text
          : '—',
      basis: () => lines.map((l) => l.basis).join('\n') || undefined,
    });
  return [
    {
      ...selectColumn<HydrotestRow>({
        id: 'shopFill',
        field: 'shopFill',
        header: t('liquids.col.shopFill'),
        description: t('liquids.col.shopFillDescription'),
        width: 120,
        required: true,
        options: [
          { value: 'full', label: t('liquids.fill.full') },
          { value: 'none', label: t('liquids.fill.none'), aliases: ['no', 'off'] },
        ],
      }),
      set: (row, v) => (v === 'full' || v === 'none' ? { ...row, shopFill: v } : row),
    },
    {
      ...selectColumn<HydrotestRow>({
        id: 'siteFill',
        field: 'siteFill',
        header: t('liquids.col.siteFill'),
        description: t('liquids.col.siteFillDescription'),
        width: 120,
        required: true,
        options: [
          { value: 'full', label: t('liquids.fill.full') },
          { value: 'level', label: t('liquids.fill.level'), aliases: ['to level'] },
        ],
      }),
      set: (row, v) => {
        if (v === 'full') return optional({ ...row, siteFill: 'full' }, 'levelMm', null);
        return v === 'level' ? { ...row, siteFill: 'level' } : row;
      },
    },
    q('levelMm', 'length', 'liquids.col.siteLevel', 'liquids.col.siteLevelDescription', {
      basis: () => o.rangeText,
    }),
    q('densityOverride', 'density', 'liquids.col.waterDensity', 'liquids.col.waterDensityDescription'),
    q('waterWeightOverride', 'itemMass', 'liquids.col.waterOverride', 'liquids.col.waterOverrideDescription'),
    water('shopKg', 'liquids.col.shopWater', o.shop, 'kg'),
    water('siteKg', 'liquids.col.siteWater', o.site, 'kg'),
    water('siteM3', 'liquids.col.siteVolume', o.site, 'm3'),
  ];
}

// ── displacement (read-only table) ─────────────────────────────────────────────────────────────

export function displacerColumns(o: {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
}): Column<DisplacerRow>[] {
  const opts = o.rounding ? { rounding: o.rounding } : {};
  return [
    {
      id: 'label',
      header: t('liquids.col.item'),
      kind: 'text',
      width: 320,
      get: (r) => localizeLabel(r.label, o.unitSystem, o.rounding),
    },
    { id: 'source', header: t('liquids.col.section'), kind: 'text', width: 110, get: (r) => r.source },
    {
      id: 'shop',
      header: t('liquids.col.shopFitted'),
      kind: 'text',
      width: 100,
      get: (r) => (r.shopFitted ? t('table.yes') : t('table.no')),
    },
    computedColumn<DisplacerRow>({
      id: 'volume',
      header: t('liquids.col.displaced'),
      unit: unitLabel('volume', o.unitSystem),
      width: 110,
      get: (r) => r.volumeM3 ?? null,
      format: (v) => (typeof v === 'number' ? display(v, 'volume', o.unitSystem, opts).text : '—'),
      basis: (r) => r.basis,
    }),
  ];
}
