// Internals tab model (PRD §8.5, ADR-0034): trays, packing and demisters in one EditableTable. Rows ARE the
// model's `InternalItem`s: a cleared optional cell removes the key, a field the row's kind does not use is a
// cell error, and changing the kind drops fields the new kind does not have. Weights are the kernel's lines
// (`<itemId>:trays`, `:rings`, `:packing`, …); nothing here computes a weight. `part` items (an internal dome,
// a vortex breaker, a packing support: built-in, library or project parts) are created here too (ADR-0054):
// Part and Inputs cells as on the Attachments tab, the count is the instance qty.
import {
  display,
  unitLabel,
  type Diagnostic,
  type Element,
  type IndexedDataset,
  type InternalItem,
  type MaterialSpec,
  type Part,
  type RoundingTable,
  type SupportItem,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import {
  checkboxColumn,
  computedColumn,
  integerColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';
import { itemDiagnostics } from './itemDiagnostics';
import { formatInputs, parseInputs, partOf, unknownInputs, withPart } from './supports';

export type InternalKind = InternalItem['kind'];
export const INTERNAL_KINDS = ['trays', 'packing', 'demister'] as const;
export const TRAY_TYPES = ['sieve', 'valve', 'bubble-cap', 'dual-flow', 'chimney'] as const;
export type TrayType = (typeof TRAY_TYPES)[number];

/** Row fields (beyond the flags) and the kinds that use them. */
export const INTERNAL_FIELDS = [
  'trayType',
  'presetId',
  'part',
  'inputs',
  'elementId',
  'bottomElevation',
  'topElevation',
  'spacing',
  'count',
  'bedHeight',
  'area',
  'kgPerM3',
  'kgPerM2',
  'elevation',
  'welded',
  'supportRing',
  'gridKgPerM2',
  'holdDownKgPerM2',
  'materialSpecId',
] as const;
export type InternalField = (typeof INTERNAL_FIELDS)[number];

export const FIELD_USE: Readonly<Record<InternalField, readonly InternalKind[]>> = {
  trayType: ['trays'],
  presetId: ['trays', 'packing', 'demister'],
  part: ['part'],
  inputs: ['part'],
  elementId: ['trays', 'packing', 'demister', 'part'],
  bottomElevation: ['trays', 'packing'],
  topElevation: ['trays'],
  spacing: ['trays'],
  count: ['trays', 'part'],
  bedHeight: ['packing'],
  area: ['demister'],
  kgPerM3: ['packing'],
  kgPerM2: ['demister'],
  elevation: ['demister', 'part'],
  welded: ['demister'],
  supportRing: ['trays'],
  gridKgPerM2: ['packing'],
  holdDownKgPerM2: ['packing'],
  materialSpecId: ['trays'],
};
export const uses = (kind: InternalKind, field: InternalField): boolean => FIELD_USE[field].includes(kind);

/** Preset group (`preset.<group>`) of each kind. */
export const PRESET_GROUP: Readonly<Record<'trays' | 'packing' | 'demister', string>> = {
  trays: 'preset.trays',
  packing: 'preset.packing',
  demister: 'preset.demister',
};

/** Spacing of a new tray row, mm (product choice, ADR-0034; visible and editable in the row). */
export const NEW_TRAY_SPACING_MM = 600;
/** Bed height of a new packing row, mm. */
export const NEW_BED_HEIGHT_MM = 3000;

export type PresetLists = Readonly<Record<'trays' | 'packing' | 'demister', readonly string[]>>;

/** Preset keys of the loaded `preset.*` datasets, in file order. */
export function presetKeys(
  datasets: { datasets: ReadonlyMap<string, IndexedDataset> } | undefined,
  group: string,
): string[] {
  const d = datasets?.datasets.get(group);
  return d ? [...d.rows.values()].map((r) => r.key) : [];
}

const FLAGS = ['shopFitted', 'installedDuringTest'] as const;

/** Tag that offers a built-in or library part on this tab (the built-in dome, vortex breaker and rings carry it). */
export const INTERNAL_TAG = 'internal';

/**
 * Parts offered in the Part column: built-in, pack and library parts tagged `internal`, and every project-scoped
 * part (a part authored for this project may be an internal). Newest version of each id last.
 */
export function internalParts(parts: readonly Part[]): Part[] {
  return parts.filter((p) => p.scope === 'project' || p.tags.includes(INTERNAL_TAG));
}

/** The row as a support-like item, to reuse the Supports tab's part helpers. */
const asItem = (row: InternalItem): SupportItem | undefined =>
  row.kind === 'part' ? { id: row.id, part: row.part } : undefined;

/**
 * Keeps `id`, flags and element; everything else comes from the new kind's defaults. A `part` row needs a part
 * to point to (`part`, normally the first offered internal part); without one the row is unchanged.
 */
export function withKind(
  item: InternalItem,
  kind: InternalKind,
  presets: PresetLists,
  part?: Part,
): InternalItem {
  if (item.kind === kind) return item;
  const keep: { shopFitted?: boolean; installedDuringTest?: boolean } = {};
  for (const f of FLAGS) if (item[f] !== undefined) keep[f] = item[f];
  const base = { id: item.id, ...keep };
  const elementId = item.kind === 'part' ? item.part.elementId : item.elementId;
  const el = elementId === undefined ? {} : { elementId };
  if (kind === 'part') {
    if (!part) return item;
    return { ...base, kind, part: { partId: part.id, partVersion: part.version, qty: 1, ...el } };
  }
  const preset = presets[kind][0];
  switch (kind) {
    case 'trays':
      return {
        ...base,
        kind,
        trayType: 'sieve',
        ...el,
        bottomElevation:
          'bottomElevation' in item && item.bottomElevation !== undefined ? item.bottomElevation : 0,
        topElevation: 0,
        spacing: NEW_TRAY_SPACING_MM,
      };
    case 'packing':
      return {
        ...base,
        kind,
        presetId: preset ?? '',
        ...el,
        bedHeight: NEW_BED_HEIGHT_MM,
        ...('bottomElevation' in item && item.bottomElevation !== undefined
          ? { bottomElevation: item.bottomElevation }
          : {}),
      };
    case 'demister':
      return { ...base, kind, presetId: preset ?? '', ...el };
  }
}

/** A new tray row: one tray at the first tangent line (top = bottom), so the row is weighable; edit from there. */
export function newInternal(id: string): InternalItem {
  return {
    id,
    kind: 'trays',
    trayType: 'sieve',
    bottomElevation: 0,
    topElevation: 0,
    spacing: NEW_TRAY_SPACING_MM,
  };
}

/** Kernel diagnostics by item id and column (`internals.<i>.<field>`). */
export function internalDiagnostics(
  diagnostics: readonly Diagnostic[],
  items: readonly InternalItem[],
): Map<string, Map<string, string>> {
  return itemDiagnostics(diagnostics, 'internals', items, INTERNAL_FIELDS, 'kind', {
    supportGrid: 'gridKgPerM2',
    holdDown: 'holdDownKgPerM2',
  });
}

export interface InternalColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  /** Elements of the body (for the element column). */
  elements: readonly Element[];
  presets: PresetLists;
  plateSpecs: readonly MaterialSpec[];
  /** Every part of every scope (`partChoices`); the Part column offers `internalParts` of them. */
  parts?: readonly Part[];
  /** Evaluated lines by source item id. */
  lines: ReadonlyMap<string, { kg: number; labels: readonly string[] }>;
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

type Row = InternalItem;
const get = (row: Row, field: string): CellValue => {
  const v = (row as Record<string, unknown>)[field];
  return typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? v : null;
};
const kindName = (kind: InternalKind) => t(`internals.kind.${kind}` as StringKey);

/** `set` for a numeric field: cleared → key removed, or 0 when the row's kind needs it (the cell then shows its error). */
function setNumber(field: InternalField, requiredFor: readonly InternalKind[]) {
  return (row: Row, value: CellValue): Row => {
    if (typeof value === 'number') return { ...row, [field]: value } as Row;
    if (requiredFor.includes(row.kind)) return { ...row, [field]: 0 } as Row;
    const { [field]: _drop, ...rest } = row as Record<string, unknown>;
    return rest as Row;
  };
}

export const COLUMN_ORDER = [
  'kind',
  'trayType',
  'presetId',
  'part',
  'inputs',
  'elementId',
  'bottomElevation',
  'topElevation',
  'spacing',
  'count',
  'bedHeight',
  'elevation',
  'area',
  'kgPerM3',
  'kgPerM2',
  'gridKgPerM2',
  'holdDownKgPerM2',
  'supportRing',
  'welded',
  'shopFitted',
  'installedDuringTest',
  'weight',
  'materialSpecId',
] as const;

export function internalColumns(o: InternalColumnsOptions): Column<Row>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: Row, field: string) => o.kernel.get(row.id)?.get(field);
  const notUsed = (row: Row, field: InternalField, header: StringKey): string | undefined =>
    uses(row.kind, field)
      ? undefined
      : tf('internals.error.notUsed', {
          kind: kindName(row.kind).toLowerCase(),
          field: t(header).toLowerCase(),
        });

  const num = (
    id: InternalField,
    spec: {
      header: StringKey;
      description?: StringKey;
      width: number;
      quantity: 'length' | 'density' | 'arealMass' | 'area';
      /** Kinds that cannot leave the cell empty. */
      requiredFor?: readonly InternalKind[];
      /** Value must be > 0 when present (and used). */
      positive?: boolean;
      aliases?: readonly string[];
      /** SI value stored in `field` of the row, or a custom path for nested rates. */
      read?: (row: Row) => number | undefined;
      write?: (row: Row, value: number | null) => Row;
    },
  ): Column<Row> => {
    const col = quantityColumn<Row>({
      id,
      field: 'id',
      header: t(spec.header),
      ...(spec.description && { description: t(spec.description, unitVars(unitSystem)) }),
      width: spec.width,
      quantity: spec.quantity,
      unitSystem,
      ...(rounding && { rounding }),
      ...(spec.aliases && { aliases: spec.aliases }),
      validate: (value, row) => {
        const unused = value !== null ? notUsed(row, id, spec.header) : undefined;
        if (unused) return unused;
        if (uses(row.kind, id)) {
          if (spec.requiredFor?.includes(row.kind) && value === null) return t('table.error.required');
          if (spec.positive && typeof value === 'number' && !(value > 0))
            return t('quickstart.error.positive');
        }
        return kernel(row, id);
      },
    });
    const read = spec.read ?? ((row: Row) => (get(row, id) as number | null) ?? undefined);
    return {
      ...col,
      get: (row) => read(row) ?? null,
      set: spec.write
        ? (row, value) => spec.write!(row, typeof value === 'number' ? value : null)
        : setNumber(id, spec.requiredFor ?? []),
    };
  };

  const nested = (key: 'supportGrid' | 'holdDown') => ({
    read: (row: Row) => (row.kind === 'packing' ? row[key]?.kgPerM2 : undefined),
    write: (row: Row, value: number | null): Row => {
      if (row.kind !== 'packing') return row;
      const { [key]: current, ...rest } = row;
      if (value === null) {
        // Keep a preset reference if the item has one; otherwise drop the whole sub-item.
        return current?.presetId === undefined
          ? (rest as Row)
          : { ...rest, [key]: { presetId: current.presetId } };
      }
      return { ...rest, [key]: { ...current, kgPerM2: value } } as Row;
    },
  });

  const presetOptions = (group: 'trays' | 'packing' | 'demister'): SelectOption[] =>
    o.presets[group].map((k) => ({ value: k, label: k }));
  const allPresets: SelectOption[] = [
    ...presetOptions('trays'),
    ...presetOptions('packing'),
    ...presetOptions('demister'),
  ];
  const elementOptions: SelectOption[] = o.elements.map((e, i) => ({
    value: e.id,
    label: `${i + 1} ${t(`element.${e.type}` as StringKey)}`,
    aliases: [String(i + 1), e.id],
  }));
  const specOptions: SelectOption[] = o.plateSpecs.map((s) => ({
    value: s.id,
    label: s.name,
    aliases: [...s.aliases],
  }));
  const offered = internalParts(o.parts ?? []);
  // One option per part id (the newest version, listed last); a part row pins the version it was given.
  const latest = new Map(offered.map((p) => [p.id, p]));
  const partOptions: SelectOption[] = [...latest.values()].map((p) => ({
    value: p.id,
    label: p.name,
    aliases: [p.id, p.id.replace(/^builtin\./, '')],
  }));
  const labelOf = (id: string) => (o.parts ?? []).filter((p) => p.id === id).at(-1)?.name ?? id;
  const fmtMass = (v: number) => display(v, 'itemMass', unitSystem, rounding ? { rounding } : {}).text;

  const flagColumn = (flag: 'shopFitted' | 'installedDuringTest'): Column<Row> => {
    const col = checkboxColumn<Row>({
      id: flag,
      field: 'id',
      header: t(`internals.col.${flag}` as StringKey),
      description: t(`internals.col.${flag}Description` as StringKey),
      width: flag === 'shopFitted' ? 72 : 96,
    });
    return {
      ...col,
      // Absent shopFitted = shop-fitted (KERNEL §5); absent installedDuringTest = no.
      get: (row) => (flag === 'shopFitted' ? row.shopFitted !== false : row.installedDuringTest === true),
      set: (row, value) => {
        const on = value === true;
        const { [flag]: _drop, ...rest } = row;
        if (flag === 'shopFitted') return (on ? rest : { ...rest, shopFitted: false }) as Row;
        return (on ? { ...rest, installedDuringTest: true } : rest) as Row;
      },
    };
  };

  const columns: Column<Row>[] = [
    {
      ...selectColumn<Row>({
        id: 'kind',
        field: 'kind',
        header: t('internals.col.kind'),
        width: 108,
        options: [
          ...INTERNAL_KINDS.map((k) => ({ value: k, label: kindName(k), aliases: [k] })),
          { value: 'part', label: kindName('part'), aliases: ['part', 'library part', 'custom'] },
        ],
        required: true,
        aliases: ['type', 'internal', 'item'],
        validate: (_v, row) => kernel(row, 'kind'),
      }),
      set: (row, value) =>
        typeof value === 'string' && [...INTERNAL_KINDS, 'part'].includes(value)
          ? withKind(row, value as InternalKind, o.presets, offered[0])
          : row,
    },
    {
      ...selectColumn<Row>({
        id: 'trayType',
        field: 'kind',
        header: t('internals.col.trayType'),
        description: t('internals.col.trayTypeDescription'),
        width: 104,
        options: TRAY_TYPES.map((v) => ({ value: v, label: v })),
        validate: (value, row) =>
          value !== null ? notUsed(row, 'trayType', 'internals.col.trayType') : undefined,
      }),
      get: (row) => (row.kind === 'trays' ? row.trayType : null),
      set: (row, value) =>
        row.kind === 'trays' && typeof value === 'string' ? { ...row, trayType: value as TrayType } : row,
    },
    {
      ...selectColumn<Row>({
        id: 'presetId',
        field: 'kind',
        header: t('internals.col.preset'),
        description: t('internals.col.presetDescription', unitVars(unitSystem)),
        width: 190,
        options: allPresets,
        validate: (value, row) => {
          if (row.kind === 'part')
            return value !== null ? notUsed(row, 'presetId', 'internals.col.preset') : undefined;
          if (typeof value === 'string' && !o.presets[row.kind].includes(value)) {
            return tf('internals.error.preset', { kind: kindName(row.kind).toLowerCase() });
          }
          if (value === null && row.kind !== 'trays') return t('table.error.required');
          return kernel(row, 'presetId');
        },
      }),
      get: (row) => (row.kind === 'part' ? null : (row.presetId ?? null)),
      format: (value, row) =>
        typeof value === 'string' ? value : row.kind === 'trays' ? t('internals.presetDefault') : '—',
      set: (row, value) => {
        if (row.kind === 'part') return row;
        if (typeof value === 'string' && value !== '') return { ...row, presetId: value } as Row;
        if (row.kind === 'trays') {
          const { presetId: _drop, ...rest } = row;
          return rest;
        }
        return { ...row, presetId: '' } as Row;
      },
    },
    {
      ...selectColumn<Row>({
        id: 'part',
        field: 'kind',
        header: t('internals.col.part'),
        description: t('internals.col.partDescription'),
        width: 180,
        options: partOptions,
        aliases: ['part', 'library part'],
        validate: (value, row) => {
          if (row.kind !== 'part')
            return value !== null ? notUsed(row, 'part', 'internals.col.part') : undefined;
          return partOf(asItem(row)!, o.parts ?? [])
            ? kernel(row, 'part')
            : tf('internals.error.partMissing', { id: row.part.partId || '—' });
        },
      }),
      get: (row) => (row.kind === 'part' ? row.part.partId : null),
      format: (value) => (typeof value === 'string' ? labelOf(value) : '—'),
      set: (row, value) => {
        if (row.kind !== 'part' || typeof value !== 'string' || value === '') return row;
        const part = (o.parts ?? []).filter((p) => p.id === value).at(-1);
        return part ? { ...row, part: withPart(asItem(row)!, part).part } : row;
      },
    },
    {
      id: 'inputs',
      kind: 'text',
      header: t('internals.col.inputs'),
      description: t('internals.col.inputsDescription'),
      width: 170,
      aliases: ['inputs', 'dimensions', 'parameters', 'params'],
      get: (row) =>
        row.kind === 'part'
          ? formatInputs(row.part.inputValues, partOf(asItem(row)!, o.parts ?? [])) || null
          : null,
      format: (value) => (typeof value === 'string' ? value : ''),
      parse: (text, row) => {
        const part = row.kind === 'part' ? partOf(asItem(row)!, o.parts ?? []) : undefined;
        const parsed = parseInputs(text, part);
        if (!parsed.ok) return { ok: false, message: parsed.message };
        return { ok: true, value: formatInputs(parsed.values, part) || null };
      },
      set: (row, value) => {
        if (row.kind !== 'part') return row;
        const parsed =
          typeof value === 'string'
            ? parseInputs(value, partOf(asItem(row)!, o.parts ?? []))
            : { ok: true as const, values: {} };
        if (!parsed.ok) return row;
        const { inputValues: _drop, ...rest } = row.part;
        return {
          ...row,
          part: Object.keys(parsed.values).length > 0 ? { ...rest, inputValues: parsed.values } : rest,
        };
      },
      validate: (value, row) => {
        if (row.kind !== 'part')
          return value !== null && value !== '' ? notUsed(row, 'inputs', 'internals.col.inputs') : undefined;
        const part = partOf(asItem(row)!, o.parts ?? []);
        const extra = unknownInputs(asItem(row)!, part);
        if (extra.length > 0) {
          return tf('supports.error.inputUnknown', {
            name: extra[0]!,
            part: part?.name ?? '',
            names: part?.inputs.map((i) => i.label ?? i.name).join(', ') ?? '',
          });
        }
        return kernel(row, 'inputs');
      },
    },
    {
      ...selectColumn<Row>({
        id: 'elementId',
        field: 'kind',
        header: t('internals.col.element'),
        description: t('internals.col.elementDescription'),
        width: 120,
        options: elementOptions,
        validate: (value, row) => {
          if (value !== null) {
            const unused = notUsed(row, 'elementId', 'internals.col.element');
            if (unused) return unused;
          }
          return kernel(row, 'elementId');
        },
      }),
      get: (row) => (row.kind === 'part' ? (row.part.elementId ?? null) : (row.elementId ?? null)),
      format: (value) =>
        typeof value === 'string'
          ? (elementOptions.find((e) => e.value === value)?.label ?? value)
          : t('internals.elementDefault'),
      set: (row, value) => {
        if (row.kind === 'part') {
          const { elementId: _drop, ...rest } = row.part;
          return {
            ...row,
            part: typeof value === 'string' && value !== '' ? { ...rest, elementId: value } : rest,
          };
        }
        if (typeof value === 'string' && value !== '') return { ...row, elementId: value } as Row;
        const { elementId: _drop, ...rest } = row;
        return rest as Row;
      },
    },
    num('bottomElevation', {
      header: 'internals.col.bottom',
      description: 'internals.col.bottomDescription',
      width: 88,
      quantity: 'length',
      requiredFor: ['trays'],
      aliases: ['bottom', 'from'],
    }),
    num('topElevation', {
      header: 'internals.col.top',
      description: 'internals.col.topDescription',
      width: 88,
      quantity: 'length',
      requiredFor: ['trays'],
      aliases: ['top', 'to'],
    }),
    num('spacing', {
      header: 'internals.col.spacing',
      description: 'internals.col.spacingDescription',
      width: 80,
      quantity: 'length',
      aliases: ['pitch', 'tray spacing'],
      requiredFor: ['trays'],
      positive: true,
    }),
    {
      ...integerColumn<Row>({
        id: 'count',
        field: 'id',
        header: t('internals.col.count'),
        description: t('internals.col.countDescription'),
        width: 76,
        min: 1,
        aliases: ['qty', 'no. of trays', 'trays'],
        validate: (value, row) => {
          if (value !== null) {
            const unused = notUsed(row, 'count', 'internals.col.count');
            if (unused) return unused;
          }
          return kernel(row, 'count');
        },
      }),
      get: (row) => (row.kind === 'trays' ? (row.count ?? null) : row.kind === 'part' ? row.part.qty : null),
      format: (value, row) =>
        typeof value === 'number' ? String(value) : row.kind === 'trays' ? t('internals.countAuto') : '—',
      // A part row always has a qty (≥ 1): clearing it keeps 1.
      set: (row, value) =>
        row.kind === 'part'
          ? { ...row, part: { ...row.part, qty: typeof value === 'number' && value >= 1 ? value : 1 } }
          : setNumber('count', [])(row, value),
    },
    num('bedHeight', {
      header: 'internals.col.bedHeight',
      description: 'internals.col.bedHeightDescription',
      width: 88,
      quantity: 'length',
      aliases: ['bed', 'height'],
      requiredFor: ['packing'],
      positive: true,
    }),
    num('elevation', {
      header: 'internals.col.elevation',
      description: 'internals.col.elevationDescription',
      width: 88,
      quantity: 'length',
      aliases: ['el', 'elev'],
      // A part row keeps its EL on the instance; other kinds as any optional number.
      read: (row) =>
        row.kind === 'part' ? row.part.elevation : ((get(row, 'elevation') as number | null) ?? undefined),
      write: (row, value) => {
        if (row.kind !== 'part') return setNumber('elevation', [])(row, value);
        const { elevation: _drop, ...rest } = row.part;
        return { ...row, part: value === null ? rest : { ...rest, elevation: value } };
      },
    }),
    num('area', {
      header: 'internals.col.area',
      description: 'internals.col.areaDescription',
      width: 76,
      quantity: 'area',
      positive: true,
    }),
    num('kgPerM3', {
      header: 'internals.col.kgPerM3',
      description: 'internals.col.kgPerM3Description',
      width: 92,
      quantity: 'density',
    }),
    num('kgPerM2', {
      header: 'internals.col.kgPerM2',
      description: 'internals.col.kgPerM2Description',
      width: 92,
      quantity: 'arealMass',
    }),
    num('gridKgPerM2', {
      header: 'internals.col.grid',
      description: 'internals.col.gridDescription',
      width: 92,
      quantity: 'arealMass',
      ...nested('supportGrid'),
    }),
    num('holdDownKgPerM2', {
      header: 'internals.col.holdDown',
      description: 'internals.col.holdDownDescription',
      width: 92,
      quantity: 'arealMass',
      ...nested('holdDown'),
    }),
    {
      ...checkboxColumn<Row>({
        id: 'supportRing',
        field: 'id',
        header: t('internals.col.ring'),
        description: t('internals.col.ringDescription'),
        width: 72,
      }),
      get: (row) => (row.kind === 'trays' ? row.supportRing !== false : null),
      set: (row, value) => {
        if (row.kind !== 'trays') return row;
        if (value === true) {
          const { supportRing: _drop, ...rest } = row;
          return rest;
        }
        return { ...row, supportRing: false };
      },
    },
    {
      ...checkboxColumn<Row>({
        id: 'welded',
        field: 'id',
        header: t('internals.col.welded'),
        description: t('internals.col.weldedDescription'),
        width: 72,
      }),
      get: (row) => (row.kind === 'demister' ? row.welded === true : null),
      set: (row, value) => {
        if (row.kind !== 'demister') return row;
        const { welded: _drop, ...rest } = row;
        return value === true ? { ...rest, welded: true } : rest;
      },
    },
    flagColumn('shopFitted'),
    flagColumn('installedDuringTest'),
    computedColumn<Row>({
      id: 'weight',
      header: t('internals.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('internals.col.weightDescription'),
      width: 84,
      get: (row) => o.lines.get(row.id)?.kg ?? null,
      format: (v) => (typeof v === 'number' ? fmtMass(v) : '—'),
      basis: (row) => o.lines.get(row.id)?.labels.join('; '),
    }),
    {
      ...selectColumn<Row>({
        id: 'materialSpecId',
        field: 'kind',
        header: t('internals.col.material'),
        description: t('internals.col.materialDescription'),
        width: 176,
        options: specOptions,
        aliases: ['moc', 'spec'],
        validate: (value, row) =>
          value !== null ? notUsed(row, 'materialSpecId', 'internals.col.material') : undefined,
      }),
      get: (row) => (row.kind === 'trays' ? (row.materialSpecId ?? null) : null),
      format: (value) =>
        typeof value === 'string'
          ? (specOptions.find((s) => s.value === value)?.label ?? value)
          : t('internals.materialDefault'),
      set: (row, value) => {
        if (row.kind !== 'trays') return row;
        if (typeof value === 'string' && value !== '') return { ...row, materialSpecId: value };
        const { materialSpecId: _drop, ...rest } = row;
        return rest;
      },
    },
  ];
  return COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!);
}
