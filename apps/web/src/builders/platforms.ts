// Platforms tab model (PRD §8.8, ADR-0034): one row per platform in the shared EditableTable. Rows ARE the
// model's `PlatformItem`s: a cleared optional cell removes the key, the ladder object exists only while a
// height is entered, and `clips` (a library part) is shown but not edited here. Weights come from the
// kernel's `<id>:platform` and `<id>:clips` lines; the elevation places the platform in the sketch only.
import {
  display,
  unitLabel,
  type Diagnostic,
  type MaterialSpec,
  type PlatformItem,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import {
  computedColumn,
  quantityColumn,
  selectColumn,
  type CellValue,
  type Column,
  layOut,
} from '../components/table';
import { itemDiagnostics } from './itemDiagnostics';

/** Width of a new platform's grating, mm (product choice, ADR-0034). */
export const NEW_PLATFORM_WIDTH_MM = 900;
/** Span of a new platform, degrees. */
export const NEW_PLATFORM_SPAN_DEG = 360;

/** A new platform at the elevation of the last one, else 0, with the first grating preset. */
export function newPlatform(
  id: string,
  platforms: readonly PlatformItem[],
  presets: readonly string[],
): PlatformItem {
  const last = platforms[platforms.length - 1];
  return {
    id,
    elevation: last ? last.elevation : 0,
    spanDeg: last?.spanDeg ?? NEW_PLATFORM_SPAN_DEG,
    width: last?.width ?? NEW_PLATFORM_WIDTH_MM,
    presetId: last?.presetId ?? presets[0] ?? '',
  };
}

export const PLATFORM_FIELDS = [
  'elevation',
  'spanDeg',
  'width',
  'presetId',
  'clearance',
  'handrailKgPerM',
  'clips',
] as const;

/** Kernel diagnostics by platform id and column (`platforms.<i>.<field>`). */
export function platformDiagnostics(
  diagnostics: readonly Diagnostic[],
  platforms: readonly PlatformItem[],
): Map<string, Map<string, string>> {
  return itemDiagnostics(diagnostics, 'platforms', platforms, PLATFORM_FIELDS, 'elevation', {
    ladder: 'ladderHeight',
  });
}

export interface PlatformColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  /** `preset.platform` keys. */
  gratings: readonly string[];
  /** Evaluated lines by platform id (`:platform` + `:clips`). */
  lines: ReadonlyMap<string, { kg: number; labels: readonly string[] }>;
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Plate specs are not used by platforms; reserved so every tab takes the same options. */
  plateSpecs?: readonly MaterialSpec[];
}

type Row = PlatformItem;

export const COLUMN_ORDER = [
  'elevation',
  'spanDeg',
  'width',
  'presetId',
  'clearance',
  'handrailKgPerM',
  'ladderHeight',
  'ladderRate',
  'cageRate',
  'clips',
  'weight',
] as const;

/** A plain (unitless) number as typed: `90`, `90.5`, `1,5` is refused. */
function parsePlain(text: string): { ok: true; value: number | null } | { ok: false; message: string } {
  const s = text.trim().replace(/°$/, '').trim();
  if (s === '') return { ok: true, value: null };
  const n = Number(s);
  return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, message: t('platforms.error.span') };
}

export function platformColumns(o: PlatformColumnsOptions): Column<Row>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: Row, field: string) => o.kernel.get(row.id)?.get(field);
  const fmtMass = (v: number) => display(v, 'itemMass', unitSystem, rounding ? { rounding } : {}).text;

  const quantity = (
    id: string,
    spec: {
      header: StringKey;
      description: StringKey;
      width: number;
      quantity: 'length' | 'linearMass';
      read: (row: Row) => number | undefined;
      write: (row: Row, value: number | null) => Row;
      validate?: (value: CellValue, row: Row) => string | undefined;
      aliases?: readonly string[];
      above?: number;
      format?: (value: CellValue) => string | undefined;
    },
  ): Column<Row> => {
    const col = quantityColumn<Row>({
      id,
      field: 'id',
      header: t(spec.header),
      description: t(spec.description, unitVars(unitSystem)),
      width: spec.width,
      quantity: spec.quantity,
      unitSystem,
      ...(rounding && { rounding }),
      ...(spec.aliases && { aliases: spec.aliases }),
      ...(spec.above !== undefined && { above: spec.above }),
      validate: (value, row) => spec.validate?.(value, row) ?? kernel(row, id),
    });
    return {
      ...col,
      get: (row) => spec.read(row) ?? null,
      set: (row, value) => spec.write(row, typeof value === 'number' ? value : null),
      ...(spec.format && {
        format: (value, _row) =>
          spec.format!(value) ?? (col.format ? col.format(value, _row) : String(value)),
      }),
    };
  };

  const omit = <K extends keyof PlatformItem>(row: Row, key: K): Row => {
    const { [key]: _drop, ...rest } = row;
    return rest as Row;
  };

  const columns: Column<Row>[] = [
    quantity('elevation', {
      header: 'platforms.col.elevation',
      description: 'platforms.col.elevationDescription',
      width: 92,
      quantity: 'length',
      aliases: ['el', 'elev', 'level'],
      read: (r) => r.elevation,
      write: (r, v) => ({ ...r, elevation: v ?? 0 }),
    }),
    {
      id: 'spanDeg',
      header: t('platforms.col.span'),
      description: t('platforms.col.spanDescription'),
      unit: '°',
      kind: 'number',
      width: 72,
      aliases: ['span', 'angle', 'arc'],
      get: (r) => r.spanDeg,
      set: (r, v) => ({ ...r, spanDeg: typeof v === 'number' ? v : 0 }),
      parse: (text) => parsePlain(text),
      format: (v) => (typeof v === 'number' ? String(v) : '—'),
      validate: (v, r) =>
        typeof v === 'number' && v > 0 && v <= 360 ? kernel(r, 'spanDeg') : t('platforms.error.span'),
    },
    quantity('width', {
      header: 'platforms.col.width',
      description: 'platforms.col.widthDescription',
      width: 80,
      quantity: 'length',
      above: 0,
      aliases: ['w'],
      read: (r) => r.width,
      write: (r, v) => ({ ...r, width: v ?? 0 }),
    }),
    {
      ...selectColumn<Row>({
        id: 'presetId',
        field: 'id',
        header: t('platforms.col.preset'),
        description: t('platforms.col.presetDescription', unitVars(unitSystem)),
        width: 220,
        options: o.gratings.map((k) => ({ value: k, label: k })),
        required: true,
        aliases: ['grating', 'preset'],
        validate: (_v, r) => kernel(r, 'presetId'),
      }),
      get: (r) => r.presetId || null,
      set: (r, v) => ({ ...r, presetId: typeof v === 'string' ? v : '' }),
    },
    quantity('clearance', {
      header: 'platforms.col.clearance',
      description: 'platforms.col.clearanceDescription',
      width: 84,
      quantity: 'length',
      read: (r) => r.clearance,
      write: (r, v) => (v === null ? omit(r, 'clearance') : { ...r, clearance: v }),
    }),
    quantity('handrailKgPerM', {
      header: 'platforms.col.handrail',
      description: 'platforms.col.handrailDescription',
      width: 84,
      quantity: 'linearMass',
      read: (r) => r.handrailKgPerM,
      write: (r, v) => (v === null ? omit(r, 'handrailKgPerM') : { ...r, handrailKgPerM: v }),
      format: (v) => (v === null ? t('platforms.handrailDefault') : undefined),
    }),
    quantity('ladderHeight', {
      header: 'platforms.col.ladderHeight',
      description: 'platforms.col.ladderHeightDescription',
      width: 92,
      quantity: 'length',
      above: 0,
      read: (r) => r.ladder?.height,
      // A ladder exists while a height is entered; its rates start at 0 and are flagged until entered.
      write: (r, v) => {
        if (v === null) return omit(r, 'ladder');
        return { ...r, ladder: { kgPerM: 0, ...r.ladder, height: v } };
      },
    }),
    quantity('ladderRate', {
      header: 'platforms.col.ladderRate',
      description: 'platforms.col.ladderRateDescription',
      width: 84,
      quantity: 'linearMass',
      read: (r) => r.ladder?.kgPerM,
      write: (r, v) => (r.ladder ? { ...r, ladder: { ...r.ladder, kgPerM: v ?? 0 } } : r),
      validate: (v, r) =>
        v !== null && !r.ladder
          ? t('platforms.error.noLadder')
          : r.ladder && r.ladder.kgPerM !== undefined && !(r.ladder.kgPerM > 0)
            ? t('platforms.error.ladderRate')
            : undefined,
    }),
    quantity('cageRate', {
      header: 'platforms.col.cageRate',
      description: 'platforms.col.cageRateDescription',
      width: 84,
      quantity: 'linearMass',
      read: (r) => r.ladder?.cageKgPerM,
      write: (r, v) => {
        if (!r.ladder) return r;
        const { cageKgPerM: _drop, ...ladder } = r.ladder;
        return { ...r, ladder: v === null ? ladder : { ...ladder, cageKgPerM: v } };
      },
      validate: (v, r) => (v !== null && !r.ladder ? t('platforms.error.noLadder') : undefined),
    }),
    computedColumn<Row>({
      id: 'clips',
      header: t('platforms.col.clips'),
      description: t('platforms.col.clipsDescription'),
      width: 120,
      get: (r) => (r.clips ? String(r.clips.qty) : null),
      format: (v) => (typeof v === 'string' ? v : t('platforms.noClips')),
      basis: () => undefined,
    }),
    computedColumn<Row>({
      id: 'weight',
      header: t('platforms.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('platforms.col.weightDescription'),
      width: 84,
      get: (r) => o.lines.get(r.id)?.kg ?? null,
      format: (v) => (typeof v === 'number' ? fmtMass(v) : '—'),
      basis: (r) => o.lines.get(r.id)?.labels.join('; '),
    }),
  ];
  return layOut(
    COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!),
    { pinned: ['weight'], optional: ['ladderRate', 'clips'] },
  );
}
