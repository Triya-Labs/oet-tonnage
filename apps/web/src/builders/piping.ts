// Piping/coils tab model (PRD §8.7, ADR-0040): which fields each kind of item uses, how a row changes when its
// kind changes, new rows, and the EditableTable columns. Rows ARE the model's `PipingItem`s: a cleared optional
// cell removes the key (never null) and a cleared required number is refused with "Required", so the stored
// project always validates. Computed cells (developed length, weights) read the kernel's result; nothing here
// computes a weight.
import {
  FITTING_KINDS,
  FITTING_KINDS_WITH_DATA,
  createDatasetResolver,
  display,
  unitLabel,
  type Diagnostic,
  type Element,
  type EquipmentResult,
  type EvaluatedLine,
  type FittingKind,
  type MaterialSpec,
  type PipingItem,
  type Quantity,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import type { DatasetIndex } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import {
  computedColumn,
  integerColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  type SelectOption,
  layOut,
} from '../components/table';
import { tf } from '../components/table/text';
import { npsCell, npsPaste } from './pipeSize';
import {
  decimalColumn,
  formatNps,
  refuseEmpty,
  sectionDiagnostics,
  setOptionalNumber,
  without,
} from './sectionTable';

export type PipingKind = PipingItem['kind'];
export const PIPING_KINDS: readonly PipingKind[] = ['coil', 'limpet', 'run'];

/** Optional / kind-specific fields and the kinds that use them (DATA-MODEL §4). */
export const PIPING_FIELDS = [
  'label',
  'meanDiameter',
  'pitch',
  'turns',
  'height',
  'elementId',
  'elevation',
  'fluidDensity',
  'length',
  'flange',
  'side',
  'annulusOf',
  'closures',
] as const;
export type PipingField = (typeof PIPING_FIELDS)[number];

const COILS: readonly PipingKind[] = ['coil', 'limpet'];
export const FIELD_USE: Readonly<Record<PipingField, readonly PipingKind[]>> = {
  label: ['run'],
  meanDiameter: COILS,
  pitch: COILS,
  turns: COILS,
  height: COILS,
  elementId: COILS,
  elevation: COILS,
  fluidDensity: COILS,
  length: ['run'],
  flange: ['run'],
  side: ['run'],
  annulusOf: ['run'],
  closures: ['run'],
};
export const usesField = (kind: PipingKind, field: PipingField): boolean => FIELD_USE[field].includes(kind);

/** Pipe size and schedule of a new row when the table has none to copy (a product choice, editable in the row). */
export const NEW_ROW_NPS = 2;
export const NEW_ROW_SCHEDULE = '40';
/** Length of a new pipe run, mm. */
export const NEW_RUN_LENGTH_MM = 1000;
/** Mean diameter of a new coil as a fraction of the first shell's inside diameter, and its turns. */
export const NEW_COIL_DIAMETER_FRACTION = 0.8;
export const NEW_COIL_TURNS = 10;

const get = (row: PipingItem, field: string): unknown => (row as unknown as Record<string, unknown>)[field];
const numberOf = (row: PipingItem, field: string): number | null => {
  const v = get(row, field);
  return typeof v === 'number' ? v : null;
};

/** The first shell's inside diameter, mm (the default coil is sized from it). */
function firstShellId(elements: readonly Element[]): number | undefined {
  const s = elements.find((e) => e.type === 'shell');
  if (!s) return undefined;
  return s.diameterBasis === 'ID' ? s.diameter : s.diameter - 2 * s.thickness;
}

/**
 * The item with a new kind. Fields the new kind does not use are removed; a coil gets a mean diameter and turns
 * so it stays weighable; a run gets a length. Coil ↔ limpet keeps every field.
 */
export function withKind(row: PipingItem, kind: PipingKind, elements: readonly Element[] = []): PipingItem {
  if (row.kind === kind) return row;
  const next = { ...row, kind } as Record<string, unknown>;
  for (const f of PIPING_FIELDS) if (!usesField(kind, f)) delete next[f];
  if (kind === 'run') {
    next['length'] ??= NEW_RUN_LENGTH_MM;
  } else {
    delete next['fittings'];
    if (next['meanDiameter'] === undefined) {
      const id = firstShellId(elements);
      next['meanDiameter'] =
        id === undefined ? 1000 : Math.max(10, Math.round((id * NEW_COIL_DIAMETER_FRACTION) / 10) * 10);
    }
    if (next['turns'] === undefined && next['height'] === undefined) next['turns'] = NEW_COIL_TURNS;
  }
  return next as unknown as PipingItem;
}

/** A new row like the last one's pipe size, a run unless the table is empty or the last row is a coil. */
export function newPipingRow(
  id: string,
  rows: readonly PipingItem[],
  elements: readonly Element[],
): PipingItem {
  const like = rows[rows.length - 1];
  const base: PipingItem = {
    id,
    kind: 'run',
    location: like?.location ?? 'internal',
    shopFitted: like?.shopFitted ?? true,
    nps: like?.nps ?? NEW_ROW_NPS,
    schedule: like?.schedule ?? NEW_ROW_SCHEDULE,
    length: NEW_RUN_LENGTH_MM,
  };
  return like && like.kind !== 'run' ? withKind(base, like.kind, elements) : base;
}

/** Schedule labels in the pipe dataset, in dataset order without repeats; a short common list without it. */
export function scheduleOptions(index: DatasetIndex | undefined): SelectOption[] {
  const fallback = ['10', '20', '30', '40', '60', '80', '100', '120', '140', '160', 'STD', 'XS', 'XXS'];
  let labels: string[] = [];
  if (index) {
    const seen = new Set<string>();
    for (const r of createDatasetResolver(index).rows('pipe.b36')) {
      const s = r.values['schedule'];
      if (typeof s === 'string' || typeof s === 'number') seen.add(String(s));
    }
    labels = [...seen];
    const rank = (s: string) => (/^\d+$/.test(s) ? Number(s) : /^\d+S$/.test(s) ? 1000 + parseInt(s) : 2000);
    labels.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }
  return (labels.length > 0 ? labels : fallback).map((s) => ({
    value: s,
    label: s,
    aliases: [`sch ${s}`, `sch${s}`],
  }));
}

/** Kernel diagnostics of the piping section by row id and field. */
export const pipingDiagnostics = (diagnostics: readonly Diagnostic[], rows: readonly PipingItem[]) =>
  sectionDiagnostics(
    diagnostics,
    'piping',
    rows.map((r) => r.id),
  );

/** What the kernel computed for each row: developed length (m) and the item, fluid and element lines. */
export interface PipingResults {
  lengthM: ReadonlyMap<string, number>;
  lines: ReadonlyMap<string, EvaluatedLine>;
  fluid: ReadonlyMap<string, EvaluatedLine>;
}

export function pipingResults(result: EquipmentResult | null): PipingResults {
  const lengthM = new Map<string, number>();
  const lines = new Map<string, EvaluatedLine>();
  const fluid = new Map<string, EvaluatedLine>();
  const rowOf = new Map<string, string>();
  for (const l of result?.lines ?? []) {
    if (l.source !== 'piping' || !l.sourceId) continue;
    if (l.category === 'liquid') fluid.set(l.sourceId, l);
    else {
      lines.set(l.sourceId, l);
      rowOf.set(l.id, l.sourceId);
    }
  }
  for (const p of result?.primitives ?? []) {
    const row = rowOf.get(p.lineId);
    if (row === undefined || p.lengthM === undefined) continue;
    lengthM.set(row, (lengthM.get(row) ?? 0) + p.lengthM);
  }
  return { lengthM, lines, fluid };
}

export interface PipingColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  scheduleOptions: readonly SelectOption[];
  /** Pipe specs offered in the material column. */
  pipeSpecs: readonly MaterialSpec[];
  formDefaultName: string | undefined;
  /** Elements of the body (the element column). */
  elements: readonly Element[];
  results: PipingResults;
  /** From `pipingDiagnostics`. */
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** The table's rows (the annulus column offers the other runs). */
  rows?: readonly PipingItem[];
}

/** Flange types a run's flanges can take (the catalogue's B16.5 types, ADR-0087). */
export const RUN_FLANGE_TYPES = ['WN', 'SO', 'LJ', 'TH', 'SW'] as const;
/** Class of a run's flanges when a flange count is entered without one (a product choice, editable). */
export const NEW_FLANGE_CLASS = 150;

type Run = Extract<PipingItem, { kind: 'run' }>;
const asRun = (row: PipingItem): Run | undefined => (row.kind === 'run' ? row : undefined);

const kindName = (kind: PipingKind) => t(`piping.kind.${kind}` as StringKey);
const fittingName = (k: FittingKind) => t(`piping.fitting.${k}` as StringKey);

/** Column order of the Piping table. */
export const COLUMN_ORDER = [
  'kind',
  'description',
  'location',
  'shop',
  'nps',
  'schedule',
  'meanDiameter',
  'pitch',
  'turns',
  'height',
  'length',
  ...FITTING_KINDS.map((k) => `fit.${k}`),
  'flangeClass',
  'flangeType',
  'closures',
  'closureThickness',
  'side',
  'annulusOf',
  'elementId',
  'elevation',
  'fluidDensity',
  'coilLength',
  'weight',
  'fluidWeight',
  'material',
] as const;

export function pipingColumns(o: PipingColumnsOptions): Column<PipingItem>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: PipingItem, field: string) => o.kernel.get(row.id)?.get(field);
  const notUsed = (row: PipingItem, field: PipingField, header: StringKey) =>
    tf('section.notUsed', { kind: kindName(row.kind).toLowerCase(), field: t(header).toLowerCase() });
  const fmt = (v: number, q: Quantity) => display(v, q, unitSystem, rounding ? { rounding } : {}).text;

  /** A length-like optional field of one or more kinds. */
  const optionalQuantity = (
    field: PipingField,
    header: StringKey,
    help: StringKey,
    width: number,
    quantity: Quantity,
    aliases?: readonly string[],
  ): Column<PipingItem> => {
    const col = quantityColumn<PipingItem>({
      id: field,
      field: 'nps' as never,
      header: t(header),
      description: t(help, unitVars(unitSystem)),
      width,
      quantity,
      unitSystem,
      ...(rounding && { rounding }),
      ...(aliases && { aliases }),
      validate: (value, row) => {
        if (value !== null && !usesField(row.kind, field)) return notUsed(row, field, header);
        if (field === 'meanDiameter' && usesField(row.kind, field) && value === null)
          return t('table.error.required');
        return kernel(row, field);
      },
    });
    const unitless = field === 'meanDiameter';
    return {
      ...col,
      get: (row) => numberOf(row, field),
      set: unitless
        ? (row, value) => (typeof value === 'number' ? ({ ...row, [field]: value } as PipingItem) : row)
        : setOptionalNumber<PipingItem>(field),
    };
  };

  const specOptions: SelectOption[] = o.pipeSpecs.map((s) => ({
    value: s.id,
    label: s.name,
    aliases: [...s.aliases],
  }));
  const runOptions: SelectOption[] = (o.rows ?? []).flatMap((r, i) =>
    r.kind === 'run'
      ? [
          {
            value: r.id,
            label: r.label ?? tf('piping.annulus.row', { n: i + 1 }),
            aliases: [r.id, String(i + 1)],
          },
        ]
      : [],
  );
  const elementOptions: SelectOption[] = o.elements.map((e, i) => ({
    value: e.id,
    label: `${t(`element.${e.type}` as StringKey)} ${i + 1}`,
    aliases: [e.id],
  }));

  const columns: Column<PipingItem>[] = [
    {
      ...selectColumn<PipingItem>({
        id: 'kind',
        field: 'kind',
        header: t('piping.col.kind'),
        width: 120,
        required: true,
        options: PIPING_KINDS.map((k) => ({
          value: k,
          label: kindName(k),
          aliases: [
            k,
            ...(k === 'limpet' ? ['half pipe', 'half-pipe'] : []),
            ...(k === 'run' ? ['pipe', 'line'] : []),
          ],
        })),
        aliases: ['type', 'item'],
      }),
      set: (row, value) =>
        typeof value === 'string' && (PIPING_KINDS as readonly string[]).includes(value)
          ? withKind(row, value as PipingKind, o.elements)
          : row,
    },
    {
      id: 'description',
      kind: 'text',
      header: t('piping.col.description'),
      description: t('piping.col.descriptionHelp'),
      width: 150,
      aliases: ['label', 'name', 'line'],
      get: (row) => (row.kind === 'run' ? (row.label ?? null) : null),
      set: (row, value) => {
        if (row.kind !== 'run') return row;
        return typeof value === 'string' && value.trim() !== ''
          ? { ...row, label: value.trim() }
          : without(row, 'label');
      },
      validate: (value, row) =>
        value !== null && value !== '' && row.kind !== 'run'
          ? notUsed(row, 'label', 'piping.col.description')
          : undefined,
    },
    {
      ...selectColumn<PipingItem>({
        id: 'location',
        field: 'location',
        header: t('piping.col.location'),
        description: t('piping.col.locationHelp'),
        width: 92,
        required: true,
        options: (['internal', 'external'] as const).map((l) => ({
          value: l,
          label: t(`piping.location.${l}` as StringKey),
          aliases: [l, l === 'internal' ? 'inside' : 'outside'],
        })),
      }),
      set: (row, value) => (value === 'internal' || value === 'external' ? { ...row, location: value } : row),
    },
    {
      id: 'shop',
      kind: 'checkbox',
      header: t('piping.col.shop'),
      description: t('piping.col.shopHelp'),
      width: 52,
      aliases: ['shop fitted', 'shop-fitted'],
      get: (row) => row.shopFitted,
      set: (row, value) => (typeof value === 'boolean' ? { ...row, shopFitted: value } : row),
    },
    refuseEmpty<PipingItem>({
      id: 'nps',
      kind: 'number',
      header: t('piping.col.nps'),
      description: t('piping.col.npsHelp'),
      width: 64,
      aliases: ['size', 'dn', 'pipe size'],
      get: (row) => row.nps,
      set: (row, value) => (typeof value === 'number' && value > 0 ? { ...row, nps: value } : row),
      format: (v) => (typeof v === 'number' ? formatNps(v) : '—'),
      parse: npsCell(),
      readPasted: npsPaste,
      validate: (_v, row) => kernel(row, 'nps'),
    }),
    {
      ...selectColumn<PipingItem>({
        id: 'schedule',
        field: 'schedule',
        header: t('piping.col.schedule'),
        width: 76,
        required: true,
        options: o.scheduleOptions,
        aliases: ['sch', 'schedule'],
        validate: (_v, row) => kernel(row, 'schedule'),
      }),
      set: (row, value) => (typeof value === 'string' && value !== '' ? { ...row, schedule: value } : row),
    },
    optionalQuantity('meanDiameter', 'piping.col.meanDiameter', 'piping.col.meanDiameterHelp', 84, 'length', [
      'dm',
      'mean diameter',
      'coil diameter',
    ]),
    optionalQuantity('pitch', 'piping.col.pitch', 'piping.col.pitchHelp', 72, 'length'),
    decimalColumn<PipingItem>({
      id: 'turns',
      header: t('piping.col.turns'),
      description: t('piping.col.turnsHelp'),
      width: 64,
      aliases: ['n'],
      above: 0,
      get: (row) => numberOf(row, 'turns'),
      set: setOptionalNumber<PipingItem>('turns'),
      validate: (value, row) => {
        if (value !== null && !usesField(row.kind, 'turns')) return notUsed(row, 'turns', 'piping.col.turns');
        if (usesField(row.kind, 'turns') && value === null && numberOf(row, 'height') === null)
          return t('piping.error.turnsOrHeight');
        return kernel(row, 'turns');
      },
    }),
    optionalQuantity('height', 'piping.col.height', 'piping.col.heightHelp', 76, 'length', [
      'covered height',
    ]),
    {
      ...optionalQuantity('length', 'piping.col.length', 'piping.col.lengthHelp', 80, 'length', [
        'l',
        'run length',
      ]),
      validate: (value, row) => {
        if (value !== null && row.kind !== 'run') return notUsed(row, 'length', 'piping.col.length');
        if (row.kind === 'run' && value === null) return t('table.error.required');
        return undefined;
      },
      set: (row, value) =>
        row.kind === 'run' && typeof value === 'number' ? { ...row, length: value } : row,
    },
    ...FITTING_KINDS.map((k): Column<PipingItem> => {
      const base = integerColumn<PipingItem>({
        id: `fit.${k}`,
        field: 'nps' as never,
        header: t(`piping.fitting.short.${k}` as StringKey),
        description: tf('piping.fitting.help', { name: fittingName(k) }),
        width: 52,
        aliases: [fittingName(k), k],
      });
      return {
        ...base,
        get: (row) => (row.kind === 'run' ? (row.fittings?.[k] ?? null) : null),
        set: (row, value) => {
          if (row.kind !== 'run') return row;
          const { [k]: _drop, ...others } = row.fittings ?? {};
          const fittings = typeof value === 'number' && value > 0 ? { ...others, [k]: value } : others;
          return Object.keys(fittings).length > 0 ? { ...row, fittings } : without(row, 'fittings');
        },
        validate: (value, row) => {
          if (typeof value === 'number' && value > 0) {
            if (row.kind !== 'run') return notUsed(row, 'length', `piping.fitting.short.${k}` as StringKey);
            if (k === 'flange' || k === 'flangePair') {
              if (!row.flange) return tf('piping.fitting.noFlange', { name: fittingName(k).toLowerCase() });
            } else if (!FITTING_KINDS_WITH_DATA.includes(k))
              return tf('piping.fitting.noData', { name: fittingName(k).toLowerCase() });
          }
          return kernel(row, `fittings.${k}`);
        },
      };
    }),
    {
      ...integerColumn<PipingItem>({
        id: 'flangeClass',
        field: 'nps' as never,
        header: t('piping.col.flangeClass'),
        description: t('piping.col.flangeClassHelp'),
        width: 64,
        min: 1,
        aliases: ['class', 'rating', 'flange class'],
      }),
      get: (row) => asRun(row)?.flange?.cls ?? null,
      set: (row, value) => {
        const r = asRun(row);
        if (!r) return row;
        if (typeof value !== 'number' || !(value > 0)) return without(r, 'flange');
        return { ...r, flange: { cls: value, type: r.flange?.type ?? 'WN' } };
      },
      validate: (value, row) =>
        value !== null && row.kind !== 'run'
          ? notUsed(row, 'flange', 'piping.col.flangeClass')
          : kernel(row, 'flange'),
    },
    {
      ...selectColumn<PipingItem>({
        id: 'flangeType',
        field: 'nps' as never,
        header: t('piping.col.flangeType'),
        description: t('piping.col.flangeTypeHelp'),
        width: 64,
        options: RUN_FLANGE_TYPES.map((x) => ({ value: x, label: x, aliases: [x.toLowerCase()] })),
        aliases: ['flange type'],
      }),
      get: (row) => asRun(row)?.flange?.type ?? null,
      set: (row, value) => {
        const r = asRun(row);
        if (!r) return row;
        if (typeof value !== 'string' || !(RUN_FLANGE_TYPES as readonly string[]).includes(value))
          return without(r, 'flange');
        return {
          ...r,
          flange: {
            cls: r.flange?.cls ?? NEW_FLANGE_CLASS,
            type: value as (typeof RUN_FLANGE_TYPES)[number],
          },
        };
      },
      validate: (value, row) =>
        value !== null && row.kind !== 'run' ? notUsed(row, 'flange', 'piping.col.flangeType') : undefined,
    },
    {
      ...integerColumn<PipingItem>({
        id: 'closures',
        field: 'nps' as never,
        header: t('piping.col.closures'),
        description: t('piping.col.closuresHelp'),
        width: 80,
        aliases: ['end closures', 'end plates'],
      }),
      get: (row) => asRun(row)?.closures?.count ?? null,
      set: (row, value) => {
        const r = asRun(row);
        if (!r) return row;
        if (typeof value !== 'number' || !(value > 0)) return without(r, 'closures');
        return { ...r, closures: { ...r.closures, count: value, thickness: r.closures?.thickness ?? 10 } };
      },
      validate: (value, row) =>
        typeof value === 'number' && value > 0 && row.kind !== 'run'
          ? notUsed(row, 'closures', 'piping.col.closures')
          : undefined,
    },
    {
      ...quantityColumn<PipingItem>({
        id: 'closureThickness',
        field: 'nps' as never,
        header: t('piping.col.closureThickness'),
        description: t('piping.col.closureThicknessHelp'),
        width: 72,
        quantity: 'thickness',
        unitSystem,
        ...(rounding && { rounding }),
        aliases: ['closure t'],
        validate: (value, row) => {
          const r = asRun(row);
          if (value !== null && !r?.closures) return t('piping.error.closureCount');
          if (typeof value === 'number' && !(value > 0))
            return tf('table.error.above', { min: 0, unit: '' }).trim();
          return undefined;
        },
      }),
      get: (row) => asRun(row)?.closures?.thickness ?? null,
      set: (row, value) => {
        const r = asRun(row);
        if (!r?.closures || typeof value !== 'number' || !(value > 0)) return row;
        return { ...r, closures: { ...r.closures, thickness: value } };
      },
    },
    {
      ...selectColumn<PipingItem>({
        id: 'side',
        field: 'nps' as never,
        header: t('piping.col.side'),
        description: t('piping.col.sideHelp'),
        width: 76,
        options: (['tube', 'shell'] as const).map((x) => ({
          value: x,
          label: t(`liquids.side.${x}`),
          aliases: [x, x === 'tube' ? 'inner' : 'annulus'],
        })),
        aliases: ['fluid side'],
      }),
      get: (row) => asRun(row)?.side ?? null,
      set: (row, value) => {
        const r = asRun(row);
        if (!r) return row;
        return value === 'shell' || value === 'tube' ? { ...r, side: value } : without(r, 'side');
      },
      validate: (value, row) =>
        value !== null && row.kind !== 'run' ? notUsed(row, 'side', 'piping.col.side') : undefined,
    },
    {
      ...selectColumn<PipingItem>({
        id: 'annulusOf',
        field: 'nps' as never,
        header: t('piping.col.annulusOf'),
        description: t('piping.col.annulusOfHelp'),
        width: 150,
        options: runOptions,
        aliases: ['annulus', 'inner pipe', 'around'],
        validate: (value, row) =>
          value !== null && row.kind !== 'run'
            ? notUsed(row, 'annulusOf', 'piping.col.annulusOf')
            : value === row.id
              ? t('piping.error.annulusSelf')
              : kernel(row, 'annulusOf'),
      }),
      get: (row) => asRun(row)?.annulusOf ?? null,
      set: (row, value) => {
        const r = asRun(row);
        if (!r) return row;
        return typeof value === 'string' && value !== ''
          ? { ...r, annulusOf: value }
          : without(r, 'annulusOf');
      },
      format: (value) =>
        typeof value === 'string'
          ? (runOptions.find((x) => x.value === value)?.label ?? t('piping.annulus.unknown'))
          : '—',
    },
    {
      ...selectColumn<PipingItem>({
        id: 'elementId',
        field: 'elementId' as never,
        header: t('piping.col.element'),
        description: t('piping.col.elementHelp'),
        width: 120,
        options: elementOptions,
        aliases: ['host'],
        validate: (value, row) =>
          value !== null && !usesField(row.kind, 'elementId')
            ? notUsed(row, 'elementId', 'piping.col.element')
            : kernel(row, 'elementId'),
      }),
      get: (row) => (typeof get(row, 'elementId') === 'string' ? (get(row, 'elementId') as string) : null),
      set: (row, value) =>
        typeof value === 'string' && value !== ''
          ? ({ ...row, elementId: value } as PipingItem)
          : without(row, 'elementId'),
      format: (value) =>
        typeof value === 'string'
          ? (elementOptions.find((x) => x.value === value)?.label ?? t('section.element.unknown'))
          : '—',
    },
    optionalQuantity('elevation', 'piping.col.elevation', 'piping.col.elevationHelp', 84, 'length', ['el']),
    optionalQuantity('fluidDensity', 'piping.col.fluid', 'piping.col.fluidHelp', 76, 'density', [
      'fluid density',
    ]),
    computedColumn<PipingItem>({
      id: 'coilLength',
      header: t('piping.col.coilLength'),
      unit: 'm',
      description: t('piping.col.coilLengthHelp'),
      width: 76,
      get: (row) => o.results.lengthM.get(row.id) ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v * 1000, 'length') : '—'),
      basis: (row) => o.results.lines.get(row.id)?.basis,
    }),
    computedColumn<PipingItem>({
      id: 'weight',
      header: t('piping.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('piping.col.weightHelp'),
      width: 84,
      get: (row) => o.results.lines.get(row.id)?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'itemMass') : '—'),
      basis: (row) => o.results.lines.get(row.id)?.basis,
    }),
    computedColumn<PipingItem>({
      id: 'fluidWeight',
      header: t('piping.col.fluidWeight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('piping.col.fluidWeightHelp'),
      width: 76,
      get: (row) => o.results.fluid.get(row.id)?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'itemMass') : '—'),
      basis: (row) => o.results.fluid.get(row.id)?.basis,
    }),
    {
      ...selectColumn<PipingItem>({
        id: 'material',
        field: 'materialSpecId',
        header: t('piping.col.material'),
        description: t('piping.col.materialHelp'),
        width: 176,
        options: specOptions,
        aliases: ['moc', 'spec'],
      }),
      format: (value) =>
        typeof value === 'string'
          ? (specOptions.find((s) => s.value === value)?.label ?? value)
          : o.formDefaultName
            ? tf('piping.formDefaultNamed', { name: o.formDefaultName })
            : t('piping.formDefault'),
      set: (row, value) =>
        typeof value === 'string' && value !== ''
          ? { ...row, materialSpecId: value }
          : without(row, 'materialSpecId'),
    },
  ];
  const uses = (field: PipingField) => (row: PipingItem) => usesField(row.kind, field);
  return layOut(
    COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!),
    {
      pinned: ['weight', 'material'],
      used: {
        ...Object.fromEntries((Object.keys(FIELD_USE) as PipingField[]).map((f) => [f, uses(f)])),
        description: uses('label'),
        coilLength: uses('turns'),
        ...Object.fromEntries(FITTING_KINDS.map((k) => [`fit.${k}`, uses('length')])),
      },
      optional: [
        'flangeClass',
        'flangeType',
        'closures',
        'closureThickness',
        'side',
        'annulusOf',
        'fluidWeight',
      ],
    },
  );
}

export type { CellValue };
