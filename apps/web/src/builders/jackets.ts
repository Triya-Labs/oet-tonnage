// Jackets table model (PRD §8.7, ADR-0086): one row per `VesselJacket` of a vessel body (KERNEL §16.12, ADR-0085).
// Rows ARE the model's jackets; a cleared optional cell removes the field. The table never weighs: the kernel's
// `<id>:jacket`, `:jacket:fluid` and `:jacket:test-water:*` lines are shown.
import {
  JACKET_KINDS,
  display,
  unitLabel,
  type Diagnostic,
  type Equipment,
  type EvaluatedLine,
  type JacketKind,
  type Quantity,
  type RoundingTable,
  type UnitSystem,
  type VesselJacket,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import {
  checkboxColumn,
  computedColumn,
  quantityColumn,
  selectColumn,
  textColumn,
  type CellValue,
  type Column,
  layOut,
} from '../components/table';
import { sectionDiagnostics } from './sectionTable';

/** Fraction of the top tangent line a new jacket reaches (as the reactor quick-start, ADR-0086). */
export const NEW_JACKET_HEIGHT_FRACTION = 0.8;

/**
 * A new conventional jacket: round the bottom head when the stack starts with a dished head, else from the datum;
 * top at 80 % of the top tangent line; gap 50, t 8 (product choices, ADR-0086).
 */
export function newJacket(id: string, o: { dishedBottom: boolean; topTangentMm: number }): VesselJacket {
  const top = Math.round(NEW_JACKET_HEIGHT_FRACTION * Math.max(0, o.topTangentMm));
  return {
    id,
    kind: 'conventional',
    ...(o.dishedBottom ? { bottomHead: true } : { bottom: 0 }),
    top,
    gap: 50,
    thickness: 8,
  };
}

/** Kernel lines of each jacket: steel, fluid, test water (shop + site summed for display, each bucket holds one). */
export interface JacketLines {
  steel?: EvaluatedLine;
  fluid?: EvaluatedLine;
  test?: EvaluatedLine;
}

export function jacketLines(lines: readonly EvaluatedLine[]): Map<string, JacketLines> {
  const out = new Map<string, JacketLines>();
  for (const l of lines) {
    if (!l.sourceId || !l.id.startsWith(`${l.sourceId}:jacket`)) continue;
    const entry = out.get(l.sourceId) ?? {};
    const tail = l.id.slice(l.sourceId.length);
    if (tail === ':jacket') entry.steel = l;
    else if (tail === ':jacket:fluid') entry.fluid = l;
    else if (tail.startsWith(':jacket:test-water') && !entry.test) entry.test = l;
    out.set(l.sourceId, entry);
  }
  return out;
}

/** Kernel diagnostics by jacket id and column (`body.jackets.<i>.<field>`). */
export function jacketDiagnostics(
  diagnostics: readonly Diagnostic[],
  rows: readonly VesselJacket[],
): Map<string, Map<string, string>> {
  return sectionDiagnostics(
    diagnostics,
    'body\\.jackets',
    rows.map((r) => r.id),
  );
}

export interface JacketColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  lines: ReadonlyMap<string, JacketLines>;
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export const JACKET_COLUMN_ORDER = [
  'kind',
  'label',
  'bottomHead',
  'bottom',
  'top',
  'gap',
  'thickness',
  'closureThickness',
  'kgPerM2',
  'fluidDensity',
  'testFill',
  'weight',
  'fluid',
  'testWater',
] as const;

const KIND_LABEL: Readonly<Record<JacketKind, Parameters<typeof t>[0]>> = {
  conventional: 'template.reactor.jacket.kind.conventional',
  dimple: 'template.reactor.jacket.kind.dimple',
  limpet: 'template.reactor.jacket.kind.limpet',
};

type OptionalNumber = 'bottom' | 'gap' | 'thickness' | 'closureThickness' | 'kgPerM2' | 'fluidDensity';

export function jacketColumns(o: JacketColumnsOptions): Column<VesselJacket>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: VesselJacket, field: string) => o.kernel.get(row.id)?.get(field);
  const fmt = (v: number, q: Quantity) => display(v, q, unitSystem, rounding ? { rounding } : {}).text;
  const conventional = (row: VesselJacket) => row.kind === 'conventional';
  const notUsed = (row: VesselJacket, value: CellValue, used: boolean) =>
    !used && value !== null && value !== '' ? t('template.reactor.jacket.error.notUsed') : undefined;
  const negative = (value: CellValue) =>
    typeof value === 'number' && value < 0 ? t('table.error.min', { min: 0 }) : undefined;

  /** An optional number: a cleared cell removes the field. */
  const optional = (
    field: OptionalNumber,
    quantity: Quantity,
    header: Parameters<typeof t>[0],
    help: Parameters<typeof t>[0],
    width: number,
    aliases: readonly string[],
    used: (row: VesselJacket) => boolean,
  ): Column<VesselJacket> => ({
    ...quantityColumn<VesselJacket>({
      id: field,
      field,
      header: t(header),
      description: t(help),
      width,
      quantity,
      unitSystem,
      ...(rounding && { rounding }),
      aliases,
      validate: (value, row) =>
        notUsed(row, value, used(row)) ??
        (field === 'bottom' ? undefined : negative(value)) ??
        kernel(row, field),
    }),
    used,
    set: (row, value) => {
      const { [field]: _drop, ...rest } = row;
      return typeof value === 'number' ? { ...rest, [field]: value } : rest;
    },
  });

  const columns: Column<VesselJacket>[] = [
    {
      ...selectColumn<VesselJacket>({
        id: 'kind',
        field: 'kind',
        header: t('template.reactor.jacket.col.kind'),
        description: t('template.reactor.jacket.col.kindHelp'),
        width: 128,
        required: true,
        options: JACKET_KINDS.map((k) => ({ value: k, label: t(KIND_LABEL[k]), aliases: [k] })),
        aliases: ['kind', 'type', 'jacket'],
      }),
      set: (row, value) =>
        value === 'conventional' || value === 'dimple' || value === 'limpet' ? { ...row, kind: value } : row,
    },
    {
      ...textColumn<VesselJacket>({
        id: 'label',
        field: 'label',
        header: t('template.reactor.jacket.col.label'),
        description: t('template.reactor.jacket.col.labelHelp'),
        width: 110,
        aliases: ['label', 'name', 'zone'],
      }),
      set: (row, value) => {
        const { label: _drop, ...rest } = row;
        return typeof value === 'string' && value.trim() !== '' ? { ...rest, label: value.trim() } : rest;
      },
    },
    {
      ...checkboxColumn<VesselJacket>({
        id: 'bottomHead',
        field: 'bottomHead',
        header: t('template.reactor.jacket.col.bottomHead'),
        description: t('template.reactor.jacket.col.bottomHeadHelp'),
        width: 90,
        aliases: ['bottom head', 'head', 'covers head'],
        validate: (_v, row) => kernel(row, 'bottomHead'),
      }),
      get: (row) => row.bottomHead === true,
      set: (row, value) => {
        const { bottomHead: _drop, ...rest } = row;
        return value === true ? { ...rest, bottomHead: true } : rest;
      },
    },
    optional(
      'bottom',
      'length',
      'template.reactor.jacket.col.bottom',
      'template.reactor.jacket.col.bottomHelp',
      90,
      ['bottom', 'from', 'start'],
      (row) => row.bottomHead !== true,
    ),
    {
      ...quantityColumn<VesselJacket>({
        id: 'top',
        field: 'top',
        header: t('template.reactor.jacket.col.top'),
        description: t('template.reactor.jacket.col.topHelp'),
        width: 90,
        quantity: 'length',
        unitSystem,
        ...(rounding && { rounding }),
        required: true,
        aliases: ['top', 'to', 'end', 'height'],
        validate: (_v, row) => kernel(row, 'top'),
      }),
      set: (row, value) => (typeof value === 'number' ? { ...row, top: value } : row),
    },
    optional(
      'gap',
      'thickness',
      'template.reactor.jacket.col.gap',
      'template.reactor.jacket.col.gapHelp',
      80,
      ['gap', 'annulus', 'channel'],
      () => true,
    ),
    optional(
      'thickness',
      'thickness',
      'template.reactor.jacket.col.thickness',
      'template.reactor.jacket.col.thicknessHelp',
      80,
      ['t', 'thickness', 'wall'],
      (row) => row.kind !== 'limpet',
    ),
    optional(
      'closureThickness',
      'thickness',
      'template.reactor.jacket.col.closure',
      'template.reactor.jacket.col.closureHelp',
      80,
      ['closure', 'ring'],
      conventional,
    ),
    optional(
      'kgPerM2',
      'arealMass',
      'template.reactor.jacket.col.kgPerM2',
      'template.reactor.jacket.col.kgPerM2Help',
      90,
      ['kg/m2', 'rate', 'mass per area'],
      (row) => !conventional(row),
    ),
    optional(
      'fluidDensity',
      'density',
      'template.reactor.jacket.col.fluid',
      'template.reactor.jacket.col.fluidHelp',
      90,
      ['fluid', 'density', 'medium'],
      () => true,
    ),
    {
      ...selectColumn<VesselJacket>({
        id: 'testFill',
        field: 'testFill',
        header: t('template.reactor.jacket.col.test'),
        description: t('template.reactor.jacket.col.testHelp'),
        width: 90,
        options: [
          { value: 'full', label: t('template.reactor.jacket.test.full'), aliases: ['full', 'yes'] },
          { value: 'none', label: t('template.reactor.jacket.test.none'), aliases: ['none', 'no', 'empty'] },
        ],
        aliases: ['test', 'hydrotest'],
      }),
      get: (row) => row.testFill ?? 'full',
      set: (row, value) => {
        const { testFill: _drop, ...rest } = row;
        return value === 'none' ? { ...rest, testFill: 'none' } : rest;
      },
    },
    computedColumn<VesselJacket>({
      id: 'weight',
      header: t('template.reactor.jacket.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('template.reactor.jacket.col.weightHelp'),
      width: 90,
      get: (row) => o.lines.get(row.id)?.steel?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'itemMass') : '—'),
      basis: (row) => o.lines.get(row.id)?.steel?.basis,
    }),
    computedColumn<VesselJacket>({
      id: 'fluid',
      header: t('template.reactor.jacket.col.fluidWeight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('template.reactor.jacket.col.fluidWeightHelp'),
      width: 90,
      get: (row) => o.lines.get(row.id)?.fluid?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'itemMass') : '—'),
      basis: (row) => o.lines.get(row.id)?.fluid?.basis,
    }),
    computedColumn<VesselJacket>({
      id: 'testWater',
      header: t('template.reactor.jacket.col.testWeight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('template.reactor.jacket.col.testWeightHelp'),
      width: 90,
      get: (row) => o.lines.get(row.id)?.test?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? fmt(v, 'itemMass') : '—'),
      basis: (row) => o.lines.get(row.id)?.test?.basis,
    }),
  ];
  return layOut(
    JACKET_COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!),
    { pinned: ['weight'] },
  );
}

/** Whether the Elements tab shows the jackets panel for this equipment. */
export function showsJackets(equipment: Equipment): boolean {
  return (
    equipment.body.kind === 'vessel' &&
    (equipment.type === 'reactor' || (equipment.body.jackets?.length ?? 0) > 0)
  );
}
