// Nozzles tab model (PRD §8.4, ADR-0033): new rows, NPS parsing, the EditableTable columns and the kernel's
// computed cells. Rows ARE the model's `NozzleRow`s (conventions of ADR-0032): a cleared optional cell removes
// its key, a cleared required number becomes 0 so the cell shows its error, and a value in a column the row
// does not use is a cell error. Weights come from the kernel's nozzle lines (neck + flange + pad + blind +
// davit − cut-out, and the bolting line); nothing here computes a weight.
import {
  display,
  projectionFor,
  unitLabel,
  type Diagnostic,
  type Element,
  type EvaluatedLine,
  type MaterialForm,
  type MaterialSpec,
  type NozzleRow,
  type ProjectionRow,
  type RoundingTable,
  type TankBody,
  type UnitSystem,
  tankNozzleHost,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import {
  checkboxColumn,
  computedColumn,
  integerColumn,
  matchOption,
  quantityColumn,
  selectColumn,
  textColumn,
  type CellValue,
  type Column,
  type ParseResult,
  type SelectOption,
  layOut,
} from '../components/table';
import { tf } from '../components/table/text';
import { headerLength, readLength } from '../list/read';
import { readFlangeText } from './flangeText';
import { readPlace } from './nozzlePaste';
import { classCell, npsCell, npsPaste, sizeMissing } from './pipeSize';

export const FLANGE_TYPES = ['WN', 'WN-B', 'SO', 'LWN', 'LJ', 'none'] as const;
export type FlangeType = (typeof FLANGE_TYPES)[number];

/** Pressure classes offered as suggestions; any positive whole number is accepted (the kernel reports a missing flange row). */
export const COMMON_CLASSES = [150, 300, 600, 900, 1500, 2500] as const;

/** Standard flange facing/blind helper text keys by flange type. */
const flangeTypeName = (type: FlangeType) => t(`nozzles.flange.${type}`);

export const FLANGE_TYPE_OPTIONS: readonly SelectOption[] = FLANGE_TYPES.map((value) => ({
  value,
  label: value === 'none' ? t('nozzles.flange.none') : value,
  aliases: [flangeTypeName(value), ...(value === 'none' ? ['-', 'no flange', 'plain'] : [])],
}));

export const FACING_OPTIONS: readonly SelectOption[] = (['RF', 'RTJ', 'FF'] as const).map((value) => ({
  value,
  label: value,
  aliases: [t(`nozzles.facing.${value}`)],
}));

/** NPS as printed in a cell: 6, 0.75, 1.5 (the stored number, no unit conversion). */
export const formatNps = (nps: number): string => (!(nps > 0) ? '—' : String(Math.round(nps * 1e4) / 1e4));

/** A decimal number column without units (NPS, orientation degrees). Cleared → null. */
function plainNumberColumn(
  common: {
    id: string;
    field: 'nps' | 'orientationDeg';
    header: string;
    description?: string;
    width: number;
    aliases?: readonly string[];
  },
  parse: (text: string) => ParseResult,
  validate?: Column<NozzleRow>['validate'],
): Column<NozzleRow> {
  return {
    id: common.id,
    header: common.header,
    ...(common.description !== undefined && { description: common.description }),
    width: common.width,
    ...(common.aliases !== undefined && { aliases: common.aliases }),
    kind: 'number',
    get: (row) => row[common.field] ?? null,
    set: (row, value) => ({ ...row, [common.field]: value }),
    format: (value) => (typeof value === 'number' ? formatNps(value) : '—'),
    parse,
    ...(validate !== undefined && { validate }),
  };
}

/** New nozzle row: qty 1, NPS 2, class of the previous row (else 150), WN, schedule 40, no blind/davit. */
export function newNozzle(id: string, rows: readonly NozzleRow[], marks = nextMark(rows)): NozzleRow {
  const like = rows[rows.length - 1];
  return {
    id,
    mark: marks,
    qty: 1,
    nps: 2,
    cls: like?.cls ?? 150,
    flangeType: 'WN',
    schedule: like?.schedule ?? '40',
    blind: false,
    davit: false,
  };
}

/** `N1`, `N2`, … : the next mark not yet in use (a letter prefix is kept, e.g. `M` → `M2`). */
export function nextMark(rows: readonly NozzleRow[]): string {
  const marks = new Set(rows.map((r) => r.mark.toLowerCase()));
  const last = rows[rows.length - 1]?.mark ?? '';
  const prefix = /^([A-Za-z]+)\d*[A-Za-z]?$/.exec(last)?.[1] ?? 'N';
  for (let n = rows.length + 1; n < rows.length + 10_000; n++) {
    if (!marks.has(`${prefix}${n}`.toLowerCase())) return `${prefix}${n}`;
  }
  return `${prefix}1`;
}

/** The row with `blind` etc. ignored: a pad object whose keys are all gone is the same as the rule. */
function tidyPad(pad: NozzleRow['pad']): NozzleRow['pad'] {
  if (pad === false || pad === undefined) return pad;
  const out: { od?: number; thickness?: number } = {};
  if (pad.od !== undefined) out.od = pad.od;
  if (pad.thickness !== undefined) out.thickness = pad.thickness;
  return Object.keys(out).length === 0 ? undefined : out;
}

function withPad(row: NozzleRow, pad: NozzleRow['pad']): NozzleRow {
  const { pad: _drop, ...rest } = row;
  const next = tidyPad(pad);
  return next === undefined ? rest : { ...rest, pad: next };
}

type MaterialSlot = keyof NonNullable<NozzleRow['materialOverride']>;

function withMaterial(row: NozzleRow, slot: MaterialSlot, id: string | undefined): NozzleRow {
  const { materialOverride, ...rest } = row;
  const next = { ...materialOverride };
  if (id === undefined) delete next[slot];
  else next[slot] = id;
  return Object.keys(next).length === 0 ? rest : { ...rest, materialOverride: next };
}

/** Kernel diagnostics by nozzle id and column (`nozzles.<i>.<field>` paths, KERNEL §3). */
export function nozzleDiagnostics(
  diagnostics: readonly Diagnostic[],
  rows: readonly NozzleRow[],
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const column: Record<string, string> = {
    elementId: 'element',
    nps: 'nps',
    cls: 'cls',
    schedule: 'schedule',
    flangeType: 'flangeType',
    blind: 'blind',
    davit: 'davit',
    projection: 'projection',
    pad: 'pad',
  };
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    const m = /^nozzles\.(\d+)(?:\.(\w+))?/.exec(d.path ?? '');
    if (!m) continue;
    const row = rows[Number(m[1])];
    if (!row) continue;
    const id = (m[2] !== undefined ? column[m[2]] : undefined) ?? 'mark';
    const byColumn = out.get(row.id) ?? new Map<string, string>();
    if (!byColumn.has(id)) byColumn.set(id, d.message);
    out.set(row.id, byColumn);
  }
  return out;
}

/** The kernel's lines for each nozzle row (`<id>:nozzle` and `<id>:bolting`). */
export function nozzleLines(lines: readonly EvaluatedLine[]): Map<string, EvaluatedLine[]> {
  const out = new Map<string, EvaluatedLine[]>();
  for (const l of lines) {
    if (l.source !== 'nozzles' || !l.sourceId) continue;
    const list = out.get(l.sourceId) ?? [];
    list.push(l);
    out.set(l.sourceId, list);
  }
  return out;
}

/** Total finished weight of one nozzle row: sum of its lines, kg. `null` when the kernel has no line for it. */
export function nozzleWeight(lines: readonly EvaluatedLine[] | undefined): number | null {
  if (!lines || lines.length === 0) return null;
  return lines.reduce((sum, l) => sum + l.finishedKg, 0);
}

export interface NozzleColumnsOptions {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
  /** Whether the vessel stands: its heads are then the top and the bottom one. Default true. */
  vertical?: boolean | undefined;
  /** The body's elements, for the "element" column (vessel and exchanger bodies; empty otherwise). */
  elements: readonly Element[];
  /** Effective projection table (project, then the equipment override). */
  projectionTable: readonly ProjectionRow[];
  /** Specs offered per form for the material overrides. */
  specs: readonly MaterialSpec[];
  /** From `nozzleLines`. */
  lines: ReadonlyMap<string, readonly EvaluatedLine[]>;
  /** From `nozzleDiagnostics`. */
  kernel: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /**
   * A tank body (ADR-0076): the nozzle's host is read from its elevation, so the "On element" column becomes a
   * read-only "On" column naming the plate (shell course, roof or bottom) the kernel will use.
   */
  tank?: Pick<TankBody, 'diameter' | 'courses' | 'roof' | 'bottom'> | undefined;
}

/** The plate a tank nozzle sits on, for the "On" column: `Course 2, t 8`, `Roof, t 5`, `Bottom, t 6`. */
export function tankHostText(
  body: NonNullable<NozzleColumnsOptions['tank']>,
  elevation: number | undefined,
  fmt: (mm: number) => string,
): string {
  const host = tankNozzleHost(body, elevation);
  const at = { t: fmt(host.thicknessMm), n: String((host.courseIndex ?? 0) + 1) };
  const text =
    host.surface === 'roof'
      ? tf('nozzles.host.roof', at)
      : host.surface === 'bottom'
        ? tf('nozzles.host.bottom', at)
        : tf('nozzles.host.shell', at);
  return elevation === undefined ? `${text} ${t('nozzles.host.guess')}` : text;
}

export const NOZZLE_COLUMN_ORDER = [
  'mark',
  'service',
  'qty',
  'nps',
  'cls',
  'flangeType',
  'facing',
  'schedule',
  'projection',
  'insideProjection',
  'blind',
  'pad',
  'padOd',
  'padThickness',
  'davit',
  'element',
  'elevation',
  'orientation',
  'weight',
  'neckMaterial',
  'flangeMaterial',
  'boltingMaterial',
  'padMaterial',
] as const;

const MATERIAL_SLOTS: readonly {
  slot: MaterialSlot;
  form: MaterialForm;
  key: 'neck' | 'flange' | 'bolting' | 'pad';
}[] = [
  { slot: 'neck', form: 'pipe', key: 'neck' },
  { slot: 'flange', form: 'forging', key: 'flange' },
  { slot: 'bolting', form: 'bolting', key: 'bolting' },
  { slot: 'pad', form: 'plate', key: 'pad' },
];

function tankHostColumn(
  body: NonNullable<NozzleColumnsOptions['tank']>,
  unitSystem: UnitSystem,
  rounding: RoundingTable | undefined,
  kernel: NozzleColumnsOptions['kernel'],
): Column<NozzleRow> {
  const fmt = (mm: number) => display(mm, 'length', unitSystem, rounding ? { rounding } : {}).text;
  return computedColumn<NozzleRow>({
    id: 'element',
    header: t('nozzles.col.host'),
    description: t('nozzles.col.hostTank'),
    width: 150,
    get: (row) => tankHostText(body, row.elevation, fmt),
    basis: (row) => kernel.get(row.id)?.get('element') ?? t('nozzles.col.hostTank'),
  });
}

export function nozzleColumns(o: NozzleColumnsOptions): Column<NozzleRow>[] {
  const { unitSystem, rounding } = o;
  const kernel = (row: NozzleRow, id: string) => o.kernel.get(row.id)?.get(id);
  const fmtMass = (kg: number) => display(kg, 'itemMass', unitSystem, rounding ? { rounding } : {}).text;

  const lengthColumn = (
    field: 'projection' | 'insideProjection' | 'elevation',
    spec: {
      id?: string;
      header: string;
      description: string;
      width: number;
      aliases?: readonly string[];
      headerPattern: RegExp;
    },
  ): Column<NozzleRow> => {
    const col = quantityColumn<NozzleRow>({
      id: spec.id ?? field,
      field,
      header: spec.header,
      description: spec.description,
      width: spec.width,
      quantity: 'length',
      unitSystem,
      ...(rounding && { rounding }),
      ...(spec.aliases && { aliases: spec.aliases }),
      validate: (value, row) => {
        if (typeof value === 'number' && field !== 'elevation' && value < 0)
          return t('nozzles.error.negative');
        if (value !== null && field === 'insideProjection' && row.flangeType === 'LWN') {
          return t('nozzles.error.lwnProjection');
        }
        return kernel(row, spec.id ?? field);
      },
    });
    return {
      ...col,
      headerPattern: spec.headerPattern,
      readPasted: (_texts, header) => {
        const unit = headerLength(header);
        return (text) => readLength(text.replace(/\s*\(?(min|max|approx)\.?\)?\s*$/i, ''), unitSystem, unit);
      },
      // Optional lengths: cleared → the key is removed (the projection table then applies).
      set: (row, value: CellValue) => {
        if (typeof value === 'number') return { ...row, [field]: value };
        const { [field]: _drop, ...rest } = row;
        return rest as NozzleRow;
      },
    };
  };

  const padOption = (rule: boolean): SelectOption => ({
    value: rule ? 'rule' : 'none',
    label: rule ? t('nozzles.pad.rule') : t('nozzles.pad.none'),
    aliases: rule ? ['yes', 'y', 'default', 'auto'] : ['no', 'n', 'off', 'false'],
  });
  const padOptions = [padOption(true), padOption(false)];

  const padLength = (field: 'od' | 'thickness'): Column<NozzleRow> => {
    const id = field === 'od' ? 'padOd' : 'padThickness';
    const col = quantityColumn<NozzleRow>({
      id,
      field: 'qty', // placeholder; get/set replaced below
      header: t(field === 'od' ? 'nozzles.col.padOd' : 'nozzles.col.padThickness'),
      description: t(field === 'od' ? 'nozzles.col.padOdDescription' : 'nozzles.col.padThicknessDescription'),
      width: 80,
      quantity: field === 'od' ? 'length' : 'thickness',
      unitSystem,
      ...(rounding && { rounding }),
      aliases: field === 'od' ? ['pad od', 'pad dia'] : ['pad t', 'pad thk'],
      validate: (value, row) => {
        if (value !== null && row.pad === false) return t('nozzles.error.padOff');
        if (typeof value === 'number' && !(value > 0)) return t('quickstart.error.positive');
        return kernel(row, 'pad');
      },
    });
    return {
      ...col,
      get: (row) => (row.pad === false || row.pad === undefined ? null : (row.pad[field] ?? null)),
      set: (row, value) => {
        const current = row.pad === false || row.pad === undefined ? {} : row.pad;
        const { [field]: _drop, ...rest } = current;
        return withPad(row, typeof value === 'number' ? { ...rest, [field]: value } : rest);
      },
    };
  };

  const elementOptions: SelectOption[] = o.elements.map((e, i) => ({
    value: e.id,
    label: `${i + 1} · ${t(`element.${e.type}`)}`,
    aliases: [String(i + 1), t(`element.${e.type}`)],
  }));

  const specOptions = (form: MaterialForm): SelectOption[] =>
    o.specs
      .filter((s) => s.form === form)
      .map((s) => ({ value: s.id, label: s.name, aliases: [...s.aliases] }));

  const materialColumn = (m: (typeof MATERIAL_SLOTS)[number]): Column<NozzleRow> => {
    const options = specOptions(m.form);
    return {
      ...selectColumn<NozzleRow>({
        id: `${m.key}Material`,
        field: 'mark', // placeholder; get/set replaced below
        header: t(`nozzles.col.${m.key}Material`),
        description: tf('nozzles.col.materialDescription', { form: m.form }),
        width: 150,
        options,
        aliases: [`${m.key} material`, `${m.key} moc`],
      }),
      get: (row) => row.materialOverride?.[m.slot] ?? null,
      format: (value) =>
        typeof value === 'string'
          ? (options.find((s) => s.value === value)?.label ?? value)
          : t('nozzles.materialDefault'),
      set: (row, value) =>
        withMaterial(row, m.slot, typeof value === 'string' && value !== '' ? value : undefined),
    };
  };

  const marks = (row: NozzleRow, rows: readonly NozzleRow[]) =>
    rows.some((r) => r !== row && r.mark.trim().toLowerCase() === row.mark.trim().toLowerCase());

  const columns: Column<NozzleRow>[] = [
    {
      ...textColumn<NozzleRow>({
        id: 'mark',
        field: 'mark',
        header: t('nozzles.col.mark'),
        description: t('nozzles.col.markDescription'),
        width: 64,
        required: true,
        aliases: ['mark', 'tag', 'nozzle', 'no', 'no.', 'item', 'designation', 'symbol'],
        validate: (_v, row, rows) =>
          marks(row, rows) ? t('nozzles.error.duplicateMark') : kernel(row, 'mark'),
      }),
      headerPattern:
        /^(nozzle|noz|nozzles|connection|conn|opening) (no|nos|number|mark|tag|id|ref|item|symbol)$/,
      parse: (text) => ({ ok: true, value: text.trim() === '' ? null : text.trim() }),
      set: (row, value) => ({ ...row, mark: typeof value === 'string' ? value : '' }),
    },
    {
      ...textColumn<NozzleRow>({
        id: 'service',
        field: 'service',
        header: t('nozzles.col.service'),
        description: t('nozzles.col.serviceDescription'),
        width: 120,
        aliases: ['service', 'nozzle service', 'description', 'duty', 'purpose', 'function', 'use'],
      }),
      byHeadingOnly: true,
      headerPattern: /^(nozzle |connection )?(service|description|duty|purpose|function)( description)?$/,
      set: (row, value) => {
        const { service: _drop, ...rest } = row;
        const text = typeof value === 'string' ? value.trim() : '';
        return text === '' ? rest : { ...rest, service: text };
      },
    },
    {
      ...integerColumn<NozzleRow>({
        id: 'qty',
        field: 'qty',
        header: t('nozzles.col.qty'),
        description: t('nozzles.col.qtyDescription'),
        width: 52,
        min: 1,
        required: true,
        aliases: ['qty', 'quantity', 'no off', 'nos'],
      }),
      headerPattern:
        /^(qty|quantity|no|nos|number) (of|off|reqd|req d|required|nos|nozzles|each)( nozzles)?$/,
      // Required whole number: cleared → 0 (error shown), never null.
      set: (row, value) => ({ ...row, qty: typeof value === 'number' ? value : 0 }),
    },
    {
      ...plainNumberColumn(
        {
          id: 'nps',
          field: 'nps',
          header: t('nozzles.col.nps'),
          description: t('nozzles.col.npsDescription'),
          width: 60,
          aliases: ['nps', 'size', 'dn', 'nominal size', 'nb'],
        },
        npsCell(),
        (value, row) => (typeof value === 'number' && value > 0 ? kernel(row, 'nps') : sizeMissing()),
      ),
      // A size left open is 0: the kernel reports the nozzle and does not weigh it (ADR-0118).
      set: (row, value) => ({ ...row, nps: typeof value === 'number' ? value : 0 }),
      headerPattern:
        /^(nozzle |nominal |pipe |flange |nom )?(size|bore|dia|diameter|nps|nb|dn)( (nps|nb|dn|nominal|inches))?$/,
      readPasted: npsPaste,
      unread: (row) => ({ ...row, nps: 0 }),
      openOnPaste: true,
    },
    {
      ...integerColumn<NozzleRow>({
        id: 'cls',
        field: 'cls',
        header: t('nozzles.col.cls'),
        description: t('nozzles.col.clsDescription'),
        width: 60,
        min: 1,
        required: true,
        aliases: ['class', 'cls', 'rating', 'pressure class', '#'],
        validate: (_v, row) => kernel(row, 'cls'),
      }),
      headerPattern:
        /^((flange|flg|ansi|asme|pressure|nozzle) )?(rating|class|rtg|lb|cl)( (class|rating|lbs?|ansi|asme))?$/,
      // `150# WNRF`: the class; the type and facing are taken by the paste (`finishNozzle`).
      parse: classCell,
      set: (row, value) => ({ ...row, cls: typeof value === 'number' ? value : 0 }),
      unread: (row) => ({ ...row, cls: 0 }),
    },
    {
      ...selectColumn<NozzleRow>({
        id: 'flangeType',
        field: 'flangeType',
        header: t('nozzles.col.flangeType'),
        description: t('nozzles.col.flangeTypeDescription'),
        width: 70,
        options: FLANGE_TYPE_OPTIONS,
        required: true,
        aliases: ['flange', 'type', 'flange type'],
        validate: (_v, row) => kernel(row, 'flangeType'),
      }),
      headerPattern:
        /^(type of (flange|connection|end)|(flange|flg|nozzle|end|connection|conn|face) (type|conn|connection)|(flange )?(type (and )?(facing|face)|(facing|face) (and )?type)|flg|(end )?connection)$/,
      parse: (text) => {
        const option = matchOption(FLANGE_TYPE_OPTIONS, text);
        if (option || text.trim() === '') return { ok: true, value: option?.value ?? null };
        const read = readFlangeText(text);
        // `RF` alone names the facing; the type stays the usual one.
        return read
          ? { ok: true, value: read.type ?? 'WN' }
          : { ok: false, message: tf('nozzles.error.flange', { text: text.trim() }) };
      },
    },
    {
      ...selectColumn<NozzleRow>({
        id: 'facing',
        field: 'facing',
        header: t('nozzles.col.facing'),
        description: t('nozzles.col.facingDescription'),
        width: 66,
        options: FACING_OPTIONS,
        aliases: ['facing', 'face', 'flange facing', 'flange face'],
      }),
      byHeadingOnly: true,
      headerPattern: /^(flange|flg|gasket|nozzle) (facing|face|finish)$/,
      parse: (text) => {
        const read = readFlangeText(text);
        return read
          ? { ok: true, value: read.facing ?? null }
          : { ok: false, message: tf('nozzles.error.facing', { text: text.trim() }) };
      },
      set: (row, value) => {
        const { facing: _drop, ...rest } = row;
        return typeof value === 'string'
          ? { ...rest, facing: value as NonNullable<NozzleRow['facing']> }
          : rest;
      },
    },
    {
      ...textColumn<NozzleRow>({
        id: 'schedule',
        field: 'schedule',
        header: t('nozzles.col.schedule'),
        description: t('nozzles.col.scheduleDescription'),
        width: 66,
        required: true,
        aliases: ['sch', 'schedule', 'sch.', 'thickness'],
        validate: (_v, row) => kernel(row, 'schedule'),
      }),
      headerPattern:
        /^((nozzle|neck|pipe|nozzle neck) )?(sch|sched|schedule|thk|thickness)( (no|sch|schedule|thk|thickness))?$/,
      parse: (text) => ({
        ok: true,
        value:
          text.trim() === ''
            ? null
            : text
                .trim()
                .replace(/^sch\.?\s*/i, '')
                .toUpperCase(),
      }),
      set: (row, value) => ({ ...row, schedule: typeof value === 'string' ? value : '' }),
    },
    lengthColumn('projection', {
      header: t('nozzles.col.projection'),
      description: t('nozzles.col.projectionDescription'),
      width: 84,
      aliases: ['proj', 'projection', 'outside projection'],
      headerPattern: /^(?!.*(inside|internal|inner|inward)).*(\bproj|stand ?out|stand ?off)/,
    }),
    lengthColumn('insideProjection', {
      header: t('nozzles.col.insideProjection'),
      description: t('nozzles.col.insideProjectionDescription'),
      width: 84,
      aliases: ['inside proj', 'inside projection', 'internal projection', 'set-in'],
      headerPattern: /(inside|internal|inner|inward) proj/,
    }),
    {
      headerPattern: /^(with )?blind( (flange|flg|cover))?( y n| yes no| reqd| required)?$/,
      ...checkboxColumn<NozzleRow>({
        id: 'blind',
        field: 'blind',
        header: t('nozzles.col.blind'),
        description: t('nozzles.col.blindDescription'),
        width: 52,
        aliases: ['blind', 'bf', 'blind flange', 'bolting'],
        validate: (_v, row) => kernel(row, 'blind'),
      }),
      set: (row, value) => ({ ...row, blind: value === true }),
    },
    {
      ...selectColumn<NozzleRow>({
        id: 'pad',
        field: 'mark', // placeholder; get/set replaced below
        header: t('nozzles.col.pad'),
        description: t('nozzles.col.padDescription'),
        width: 76,
        options: padOptions,
        aliases: ['pad', 'repad', 'reinforcing pad', 'rf pad'],
      }),
      get: (row) => (row.pad === false ? 'none' : 'rule'),
      set: (row, value) => {
        if (value === 'none') return withPad(row, false);
        // Back to the rule: a pad with explicit dimensions keeps them (the cells are visible); `false` goes.
        return withPad(row, row.pad === false ? undefined : row.pad);
      },
    },
    padLength('od'),
    padLength('thickness'),
    {
      ...checkboxColumn<NozzleRow>({
        id: 'davit',
        field: 'davit',
        header: t('nozzles.col.davit'),
        description: t('nozzles.col.davitDescription'),
        width: 52,
        aliases: ['davit', 'manway davit'],
        validate: (_v, row) => kernel(row, 'davit'),
      }),
      set: (row, value) => ({ ...row, davit: value === true }),
    },
    ...(o.tank ? [tankHostColumn(o.tank, o.unitSystem, o.rounding, o.kernel)] : []),
    ...(o.tank
      ? []
      : ([
          {
            ...selectColumn<NozzleRow>({
              id: 'element',
              field: 'elementId',
              header: t('nozzles.col.element'),
              description: t('nozzles.col.elementDescription'),
              width: 130,
              options: elementOptions,
              aliases: ['element', 'on', 'location', 'course'],
              validate: (_v, row) => kernel(row, 'element'),
            }),
            headerPattern: /^(nozzle )?(location|located on|mounted on|mounting|fitted on)$/,
            readPasted: () => (text) => {
              const option = matchOption(elementOptions, text);
              const place = option?.value ?? readPlace(text, o.elements, o.vertical !== false);
              return place === undefined
                ? { ok: false, message: tf('nozzles.error.place', { text: text.trim() }) }
                : { ok: true, value: place };
            },
            format: (value) =>
              typeof value === 'string'
                ? (elementOptions.find((e) => e.value === value)?.label ?? t('nozzles.elementUnknown'))
                : t('nozzles.elementFirstShell'),
            set: (row, value) => {
              if (typeof value === 'string' && value !== '') return { ...row, elementId: value };
              const { elementId: _drop, ...rest } = row;
              return rest as NozzleRow;
            },
          },
        ] as Column<NozzleRow>[])),
    lengthColumn('elevation', {
      header: t('nozzles.col.elevation'),
      description: o.tank ? t('nozzles.col.elevationTank') : t('nozzles.col.elevationDescription'),
      width: 84,
      aliases: ['elev', 'elevation', 'el', 'height', 'position'],
      headerPattern: /^(el|elev|elevation|height|location|distance|dist) (above|from|ref|wrt)\b/,
    }),
    {
      ...plainNumberColumn(
        {
          id: 'orientation',
          field: 'orientationDeg',
          header: t('nozzles.col.orientation'),
          description: t('nozzles.col.orientationDescription'),
          width: 70,
          aliases: ['orientation', 'orient', 'angle', 'deg', 'azimuth'],
        },
        (text) => {
          if (text.trim() === '') return { ok: true, value: null };
          const v = Number(
            text
              .trim()
              .replace(/[°º]|deg$/gi, '')
              .replace(',', '.'),
          );
          return Number.isFinite(v) && /\d/.test(text)
            ? { ok: true, value: v }
            : { ok: false, message: tf('nozzles.error.degrees', { text: text.trim() }) };
        },
        (value) =>
          typeof value === 'number' && (value < 0 || value > 360)
            ? t('nozzles.error.degreesRange')
            : undefined,
      ),
      set: (row, value) => {
        if (typeof value === 'number') return { ...row, orientationDeg: value };
        const { orientationDeg: _drop, ...rest } = row;
        return rest as NozzleRow;
      },
    },
    computedColumn<NozzleRow>({
      id: 'weight',
      header: t('nozzles.col.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('nozzles.col.weightDescription'),
      width: 84,
      get: (row) => nozzleWeight(o.lines.get(row.id)),
      format: (v) => (typeof v === 'number' ? fmtMass(v) : '—'),
      basis: (row) =>
        o.lines
          .get(row.id)
          ?.map((l) => l.basis)
          .join('\n'),
    }),
    ...MATERIAL_SLOTS.map(materialColumn),
  ];
  // Check the declared order is complete (a column added above but not listed would silently disappear).
  return layOut(
    NOZZLE_COLUMN_ORDER.map((id) => columns.find((c) => c.id === id)!),
    {
      pinned: ['weight', 'neckMaterial'],
      optional: [
        'facing',
        'insideProjection',
        'padOd',
        'padThickness',
        'orientation',
        // The usual material of the project, until one is picked. The neck stands for the nozzle.
        'flangeMaterial',
        'boltingMaterial',
        'padMaterial',
      ],
    },
  );
}

/** Projection (mm) a nozzle uses: its own, else the table row for its NPS. */
export function effectiveProjection(row: NozzleRow, table: readonly ProjectionRow[]): number | undefined {
  return row.projection ?? projectionFor(table as ProjectionRow[], row.nps);
}
