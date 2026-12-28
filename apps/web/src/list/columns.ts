// Columns of the equipment list (M9 step 6, ADR-0140): two views of the same rows, and the columns a pasted list can
// fill. A cell that holds two numbers (shell / tube pressure) is one JSON text inside the table; `format` writes it.
import {
  MPA_PER,
  guessLengthUnit,
  headerLength,
  headerMass,
  kindOf,
  readKind,
  readLength,
  readMass,
  readPressure,
  readQty,
  readSize,
  readTemperature,
  temaOf,
} from './read';
import {
  compareStated,
  display,
  unitLabel,
  type Bucket,
  type Equipment,
  type EquipmentResult,
  type Quantity,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { EMPTY_TEXT, type CellValue, type Column, type ParseResult } from '../components/table/columns';
import { tf } from '../components/table/text';
import type { PressureUnit } from '../store/ui';
import { formatSummaryMass } from '../workbench/format';
import { WEIGHT_KINDS } from '../workbench/weights';
import {
  canEdit,
  corrosionInUse,
  isExchanger,
  isUnsized,
  kindLabelKey,
  readMaterial,
  valueOf,
  type ListContext,
  type ListRow,
  type Values,
} from './model';

// Headings of a datasheet register, in the order the table is searched: a side or a kind of weight that has no column
// here (operating pressure, hydrotest weight) must not fall into one that has.
const TANGENT = '(t\\s?l?|tan|tangent)';
const HEADS = {
  length: new RegExp(
    `^((shell |tube |overall )?(length|height|len|ht)\\b.*|${TANGENT}( line)?( to)? ${TANGENT}\\b.*)$`,
  ),
  diameter: /^(shell |vessel |tank |column |inside |inner |internal )*(id|i d|dia|diameter)( .*)?$/,
  pressure: /^(?!.*\b(tube|ts|operating|op|external|test|working)\b).*\b(press|pressure|pr)\b/,
  temperature: /^(?!.*\b(tube|ts|operating|op|min|minimum|mdmt|working)\b).*\b(temp|temperature)\b/,
  tubePressure: /^(?!.*\b(operating|op|external|test)\b)(?=.*\b(tube|ts)\b).*\b(press|pressure|pr)\b/,
  tubeTemperature: /^(?!.*\b(operating|op|min|mdmt)\b)(?=.*\b(tube|ts)\b).*\b(temp|temperature)\b/,
  datasheet:
    /^(?!.*\b(operating|empty|erection|test|hydro|hydrotest|full|vendor|bid|quoted|bundle)\b).*\b(weight|wt)\b/,
  bid: /^(?!.*\b(operating|empty|test|hydrotest)\b)(?=.*\b(vendor|bid|quoted|offered)\b).*\b(weight|wt)\b/,
};

export type ListView = 'sizes' | 'weights';

export interface ColumnContext extends ListContext {
  pressureUnit: PressureUnit;
  resultOf: (e: Equipment) => EquipmentResult | null;
  /** What is still to check, most urgent first. */
  checksOf: (e: Equipment) => readonly string[];
  open: (row: ListRow) => void;
}

type C = Column<ListRow>;

const cell = (value: unknown): CellValue => (value === undefined ? null : JSON.stringify(value));
const wrap = <T>(
  r: { ok: true; value: T } | { ok: false; message: string },
  empty: (v: T) => boolean,
): ParseResult => (r.ok ? { ok: true, value: empty(r.value) ? null : cell(r.value) } : r);
/** As fine as a datasheet gives it; the value that was typed is kept in full. */
const PRESSURE_DIGITS: Record<PressureUnit, number> = { bar: 2, kgcm2: 2, mpa: 3, psi: 0 };
const plain = (n: number, digits: number) => String(Number(n.toFixed(digits)));

/** Both views, and every column a pasted block can fill. */
export function listColumns(ctx: ColumnContext): { sizes: C[]; weights: C[]; paste: C[] } {
  const { doc } = ctx;
  const units = doc.unitSystem;
  const rounding = doc.settings.rounding;
  const show = (value: CellValue, quantity: Quantity) =>
    typeof value === 'number' ? display(value, quantity, units, { rounding }).text : EMPTY_TEXT;
  const get =
    <K extends keyof Values>(key: K) =>
    (row: ListRow) =>
      valueOf(row, key, doc) as CellValue;
  const set =
    (key: keyof Values) =>
    (row: ListRow, value: CellValue): ListRow => ({ ...row, edits: { ...row.edits, [key]: value } });
  const editable = (key: keyof Values) => (row: ListRow) => canEdit(row, key, doc);
  const column = (key: keyof Values, header: StringKey, rest: Partial<C> & Pick<C, 'kind'>): C => ({
    id: key,
    header: t(header),
    get: get(key),
    set: set(key),
    editable: editable(key),
    ...rest,
  });

  const tag = column('tag', 'list.col.tag', {
    kind: 'text',
    width: 100,
    aliases: [
      'tag no',
      'tag number',
      'equipment tag',
      'equipment tag no',
      'equipment no',
      'item',
      'item no',
      'item tag',
      'equipment',
    ],
    validate: (value, _row, rows) =>
      value === null || value === ''
        ? t('equipment.tagRequired')
        : rows.filter((r) => valueOf(r, 'tag', doc) === value).length > 1
          ? t('list.error.tagTwice')
          : undefined,
    action: {
      label: t('list.openItem'),
      icon: 'open',
      available: (row) => row.equipment !== undefined,
      run: ctx.open,
    },
  });
  const service = column('service', 'list.col.service', {
    kind: 'text',
    width: 110,
    aliases: ['description', 'equipment description', 'service description', 'name', 'equipment name'],
  });

  const kindName = (value: CellValue, row?: ListRow): string => {
    if (typeof value !== 'string') return EMPTY_TEXT;
    const tema = temaOf(value);
    if (tema) return tf('list.kind.exchangerTema', { tema });
    const type = kindOf(value);
    const shown = row?.equipment && row.edits.kind === undefined ? kindLabelKey(row.equipment) : type;
    return t(`list.kind.${shown}`);
  };
  const kind = column('kind', 'list.col.kind', {
    kind: 'select',
    width: 98,
    aliases: ['equipment type', 'type of equipment', 'orientation', 'category', 'tema type', 'tema'],
    options: [
      { value: 'vessel-vertical', label: t('list.kind.vessel-vertical'), aliases: [t('list.kind.column')] },
      { value: 'vessel-horizontal', label: t('list.kind.vessel-horizontal') },
      { value: 'reactor', label: t('list.kind.reactor') },
      { value: 'exchanger', label: t('list.kind.exchanger'), aliases: ['BEU', 'AES', 'BEM'] },
      { value: 'tank', label: t('list.kind.tank') },
      { value: 'custom', label: t('list.kind.custom') },
    ],
    format: kindName,
    parse: readKind,
  });

  const material = column('material', 'list.col.material', {
    kind: 'select',
    width: 108,
    aliases: [
      'moc',
      'material of construction',
      'shell material',
      'shell moc',
      'plate material',
      'metallurgy',
    ],
    options: ctx.specs.filter((s) => s.form === 'plate').map((s) => ({ value: s.id, label: s.name })),
    parse: (text) => {
      if (text.trim() === '') return { ok: true, value: null };
      const spec = readMaterial(text.trim(), ctx);
      return spec === undefined
        ? { ok: false, message: tf('list.error.material', { text: text.trim() }) }
        : { ok: true, value: spec };
    },
  });

  const length = (key: 'diameter' | 'length', header: StringKey, rest: Partial<C>): C =>
    column(key, header, {
      kind: 'number',
      unit: unitLabel('length', units),
      format: (value) => show(value, 'length'),
      parse: (text) => readLength(text, units),
      readPasted: (texts, head) => {
        const unit = headerLength(head) ?? guessLengthUnit(texts, units);
        return (text) => readLength(text, units, unit);
      },
      ...rest,
    });
  const diameter = length('diameter', 'list.col.diameter', {
    headerPattern: HEADS.diameter,
    width: 60,
    aliases: [
      'inside diameter',
      'inner diameter',
      'diameter',
      'dia',
      'shell id',
      'vessel id',
      'id dia',
      'i d',
      'column id',
    ],
  });
  const tangent = length('length', 'list.col.length', {
    headerPattern: HEADS.length,
    width: 70,
    description: t('list.col.lengthHelp'),
    aliases: [
      'tl tl',
      'tl to tl',
      't t',
      't l t l',
      'tan tan',
      'tan to tan',
      'length',
      'height',
      'length height',
      'l',
      'h',
      'tangent length',
      'tangent to tangent',
      'tube length',
      'shell height',
      'length tl to tl',
      'height tl tl',
    ],
  });
  const size: C = {
    id: 'size',
    header: t('list.col.size'),
    kind: 'text',
    aliases: [
      'size',
      'dimension',
      'dimensions',
      'id x tl tl',
      'id x l',
      'id x t t',
      'size id x tl tl',
      'dia x length',
      'dia x height',
      'size mm x mm',
    ],
    get: () => null,
    set: (row, value) => {
      if (typeof value !== 'string') return row;
      const { d, l } = JSON.parse(value) as { d: number; l: number };
      return { ...row, edits: { ...row.edits, diameter: d, length: l } };
    },
    parse: (text) => wrap(readSize(text, units), (v) => v === null),
    readPasted: (_texts, head) => (text) =>
      wrap(readSize(text, units, headerLength(head)), (v) => v === null),
  };

  // ── design conditions ─────────────────────────────────────────────────────────────────────────
  const mpa = (p: number) => plain(p / MPA_PER[ctx.pressureUnit], PRESSURE_DIGITS[ctx.pressureUnit]);
  const knownExchanger = (row: ListRow) =>
    row.equipment || row.edits.kind ? isExchanger(row, doc) : undefined;
  const pressure: C = column('pressure', 'list.col.pressure', {
    headerPattern: HEADS.pressure,
    kind: 'text',
    align: 'end',
    width: 82,
    unit: t(`list.pressure.${ctx.pressureUnit}`),
    description: t('list.col.pressureHelp'),
    aliases: [
      'design pressure',
      'dp',
      'des press',
      'design press',
      'pressure',
      'design pr',
      'design pressure int ext',
      'internal design pressure',
      'shell side design pressure',
      'design pressure shell side',
      'design pressure ss',
      'design pressure shell',
    ],
    get: (row) => {
      const p = valueOf(row, 'pressure', doc);
      const tube = valueOf(row, 'tubePressure', doc);
      const vacuum = valueOf(row, 'vacuum', doc);
      if (p === null && !vacuum) return null;
      return cell({ ...(p !== null && { p }), ...(tube !== null && { tube }), ...(vacuum && { vacuum }) });
    },
    set: (row, value) => {
      const v =
        typeof value === 'string'
          ? (JSON.parse(value) as { p?: number; tube?: number; vacuum?: boolean })
          : {};
      return {
        ...row,
        edits: {
          ...row.edits,
          pressure: v.p ?? null,
          // A column of its own may have given the tube side already.
          tubePressure: v.tube ?? (row.equipment ? null : (row.edits.tubePressure ?? null)),
          vacuum: v.vacuum ?? false,
        },
      };
    },
    format: (value) => {
      if (typeof value !== 'string') return EMPTY_TEXT;
      const v = JSON.parse(value) as { p?: number; tube?: number; vacuum?: boolean };
      const inside = v.p === undefined ? [] : [v.p === 0 ? 'ATM' : mpa(v.p)];
      return [...inside, ...(v.tube !== undefined ? [mpa(v.tube)] : []), ...(v.vacuum ? ['FV'] : [])].join(
        ' / ',
      );
    },
    parse: (text, row) =>
      wrap(
        readPressure(text, ctx.pressureUnit, { exchanger: knownExchanger(row) }),
        (v) => Object.keys(v).length === 0,
      ),
    readPasted: (_texts, head) => (text, row) =>
      wrap(
        readPressure(text, ctx.pressureUnit, { header: head, exchanger: knownExchanger(row) }),
        (v) => Object.keys(v).length === 0,
      ),
  });
  const temperature: C = column('temperature', 'list.col.temperature', {
    headerPattern: HEADS.temperature,
    kind: 'text',
    align: 'end',
    width: 92,
    unit: units === 'imperial' ? '°F' : '°C',
    description: t('list.col.temperatureHelp'),
    aliases: [
      'design temperature',
      'dt',
      'des temp',
      'temperature',
      'temp',
      'design temperature max',
      'design temp max min',
      'max design temperature',
      'shell side design temperature',
      'design temperature shell side',
      'design temp ss',
      'design temperature shell',
    ],
    get: (row) => {
      const v = valueOf(row, 'temperature', doc);
      const tube = valueOf(row, 'tubeTemperature', doc);
      return v === null ? null : cell({ t: v, ...(tube !== null && { tube }) });
    },
    set: (row, value) => {
      const v = typeof value === 'string' ? (JSON.parse(value) as { t?: number; tube?: number }) : {};
      return {
        ...row,
        edits: {
          ...row.edits,
          temperature: v.t ?? null,
          tubeTemperature: v.tube ?? (row.equipment ? null : (row.edits.tubeTemperature ?? null)),
        },
      };
    },
    format: (value) => {
      if (typeof value !== 'string') return EMPTY_TEXT;
      const v = JSON.parse(value) as { t: number; tube?: number };
      const text = (c: number) => plain(units === 'imperial' ? (c * 9) / 5 + 32 : c, 0);
      return v.tube === undefined ? text(v.t) : `${text(v.t)} / ${text(v.tube)}`;
    },
    parse: (text, row) =>
      wrap(readTemperature(text, units, { exchanger: knownExchanger(row) }), (v) => v.t === undefined),
    readPasted: (_texts, head) => (text, row) =>
      wrap(
        readTemperature(text, units, { header: head, exchanger: knownExchanger(row) }),
        (v) => v.t === undefined,
      ),
  });
  const tubePressure: C = {
    ...column('tubePressure', 'list.col.tubePressure', { kind: 'number' }),
    headerPattern: HEADS.tubePressure,
    aliases: [
      'design pressure tube side',
      'design pressure ts',
      'design pressure tube',
      'tube side design pressure',
    ],
    readPasted: (_texts, head) => (text) => {
      const r = readPressure(text, ctx.pressureUnit, { header: head, exchanger: false });
      return r.ok ? { ok: true, value: r.value.p ?? null } : r;
    },
  };
  const tubeTemperature: C = {
    ...column('tubeTemperature', 'list.col.tubeTemperature', { kind: 'number' }),
    headerPattern: HEADS.tubeTemperature,
    aliases: [
      'design temperature tube side',
      'design temp ts',
      'design temperature tube',
      'tube side design temperature',
    ],
    readPasted: (_texts, head) => (text) => {
      const r = readTemperature(text, units, { header: head });
      return r.ok ? { ok: true, value: r.value.t ?? null } : r;
    },
  };

  const thicknessCell: Partial<C> & Pick<C, 'kind'> = {
    kind: 'number',
    unit: unitLabel('thickness', units),
    parse: (text) => readLength(text, units),
    readPasted: (_texts, head) => (text) => readLength(text, units, headerLength(head)),
    validate: (value) =>
      typeof value === 'number' && value < 0 ? t('quickstart.error.notNegative') : undefined,
  };
  const corrosion = column('corrosion', 'list.col.corrosion', {
    ...thicknessCell,
    width: 60,
    description: tf('list.col.corrosionHelp', {
      ca: `${show(3, 'thickness')} ${unitLabel('thickness', units)}`,
    }),
    aliases: ['corrosion allowance', 'ca', 'c a', 'corr allowance', 'corrosion allow'],
    format: (value, row) =>
      typeof value === 'number'
        ? show(value, 'thickness')
        : row.equipment && canEdit(row, 'corrosion', doc)
          ? show(corrosionInUse(row.equipment, ctx), 'thickness')
          : EMPTY_TEXT,
    own: (row) => (valueOf(row, 'corrosion', doc) !== null ? {} : undefined),
  });

  const filled = (row: ListRow, part: 'shell' | 'head') => {
    const { body } = row.equipment ?? {};
    if (!body || body.kind === 'custom') return undefined;
    if (body.kind === 'tank') return body.courses[0]?.autoThickness;
    return body.elements.find((x) => (part === 'shell' ? x.type === 'shell' : x.type.startsWith('head-')))
      ?.autoThickness;
  };
  const thickness = (key: 'shell' | 'head', header: StringKey, rest: Partial<C>): C =>
    column(key, header, {
      ...thicknessCell,
      width: 66,
      description: t('list.col.thicknessHelp'),
      // The calculator behind a filled value; a typed one needs no explanation.
      basis: (row) => filled(row, key) || undefined,
      mark: (row) => (filled(row, key) ? { sign: '*', label: t('list.preliminary') } : undefined),
      own: (row) =>
        valueOf(row, key, doc) !== null && filled(row, key) === undefined && canEdit(row, key, doc)
          ? {}
          : undefined,
      ...rest,
    });
  const range = (row: ListRow, part: 'shell' | 'head'): string => {
    const { body } = row.equipment ?? {};
    const all =
      body?.kind === 'tank'
        ? part === 'shell'
          ? body.courses.map((c) => c.thickness)
          : []
        : body?.kind === 'vessel' || body?.kind === 'exchanger'
          ? body.elements
              .filter((x) => (part === 'shell' ? x.type === 'shell' : x.type.startsWith('head-')))
              .map((x) => x.thickness)
          : [];
    const known = all.filter((x) => x > 0);
    if (known.length === 0) return EMPTY_TEXT;
    const [lo, hi] = [Math.min(...known), Math.max(...known)];
    return lo === hi ? show(lo, 'thickness') : `${show(lo, 'thickness')}–${show(hi, 'thickness')}`;
  };
  const shell = thickness('shell', 'list.col.thickness', {
    aliases: ['thickness', 'thk', 'shell thickness', 'shell thk', 'wall thickness', 'nominal thickness'],
    format: (value, row) => ('shell' in row.edits ? show(value, 'thickness') : range(row, 'shell')),
  });
  const head = thickness('head', 'list.col.head', {
    width: 84,
    aliases: ['head thickness', 'head thk', 'dish end thickness', 'dished end thk', 'd end thk'],
    format: (value, row) => ('head' in row.edits ? show(value, 'thickness') : range(row, 'head')),
  });

  // ── weights ───────────────────────────────────────────────────────────────────────────────────
  const ours = (row: ListRow, bucket: Bucket): number | undefined =>
    row.equipment && !isUnsized(row.equipment)
      ? ctx.resultOf(row.equipment)?.weights[bucket]?.total
      : undefined;
  const summary = (kg: number | undefined) => formatSummaryMass(kg, units, rounding);
  const fabricated: C = {
    id: 'fabricated',
    header: t('list.col.fabricated'),
    unit: summary(0).unit,
    description: t('list.totalNote'),
    kind: 'computed',
    width: 88,
    get: (row) => ours(row, 'fabrication') ?? null,
    format: (value) => summary(typeof value === 'number' ? value : undefined).text,
  };
  const checks: C = {
    id: 'checks',
    header: t('list.col.checks'),
    kind: 'computed',
    align: 'start',
    width: 160,
    get: (row) => (row.equipment ? ctx.checksOf(row.equipment).length : null),
    format: (_value, row) => {
      const list = row.equipment ? ctx.checksOf(row.equipment) : [];
      if (list.length === 0) return t('list.check.none');
      return list.length === 1 ? list[0]! : tf('list.check.more', { first: list[0]!, n: list.length - 1 });
    },
    basis: (row) => (row.equipment ? ctx.checksOf(row.equipment).join(' · ') || undefined : undefined),
  };

  const massUnit = unitLabel('totalMass', units);
  const buckets: C[] = WEIGHT_KINDS.map(({ id, label }) => ({
    id: `ours-${id}`,
    header: t(label),
    unit: massUnit,
    kind: 'computed',
    width: 92,
    get: (row) => ours(row, id) ?? null,
    format: (value) => show(value, 'totalMass'),
  }));
  const basisOf = (row: ListRow): Bucket => valueOf(row, 'basis', doc) ?? 'fabrication';
  const stated = (key: 'datasheet' | 'bid', header: StringKey, help: StringKey, aliases: string[]): C[] => [
    column(key, header, {
      kind: 'number',
      unit: massUnit,
      width: 92,
      description: t(help),
      headerPattern: HEADS[key],
      aliases,
      format: (value) => show(value, 'totalMass'),
      parse: (text) => readMass(text, units),
      readPasted: (_texts, h) => (text) => readMass(text, units, headerMass(h)),
      validate: (value) =>
        typeof value === 'number' && !(value > 0) ? t('quickstart.error.positive') : undefined,
    }),
    {
      id: `${key}-difference`,
      header: t('list.col.difference'),
      unit: '%',
      kind: 'computed',
      width: 62,
      get: (row) => {
        const kg = valueOf(row, key, doc);
        const c = kg === null ? undefined : compareStated(kg, ours(row, basisOf(row)) ?? 0);
        return c ? Math.round(c.difference * 100) : null;
      },
      format: (value) =>
        typeof value !== 'number'
          ? EMPTY_TEXT
          : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`,
      basis: (row) => {
        const kg = valueOf(row, key, doc);
        if (kg === null) return undefined;
        const mine = ours(row, basisOf(row));
        if (!mine) return t('list.difference.none');
        const withUnit = (x: number) => `${show(x, 'totalMass')} ${massUnit}`;
        const bucket = WEIGHT_KINDS.find((w) => w.id === basisOf(row))!;
        return tf('list.difference.basis', {
          stated: withUnit(kg),
          ours: withUnit(mine),
          kind: t(bucket.label),
        });
      },
    },
  ];
  const basis = column('basis', 'list.col.basis', {
    kind: 'select',
    width: 112,
    description: t('list.col.basisHelp'),
    options: WEIGHT_KINDS.map((w) => ({ value: w.id, label: t(w.label) })),
    set: (row, value) => ({
      ...row,
      edits: { ...row.edits, basis: (value as Bucket | null) ?? 'fabrication' },
    }),
  });
  const qty = column('qty', 'list.col.qty', {
    kind: 'number',
    width: 50,
    aliases: ['quantity', 'no of items', 'nos', 'no off', 'number', 'no of units'],
    parse: readQty,
    set: (row, value) => ({ ...row, edits: { ...row.edits, qty: (value as number | null) ?? 1 } }),
  });
  const groups = [...doc.subCategories].sort((a, b) => a.order - b.order);
  const group = column('group', 'list.col.group', {
    kind: 'select',
    width: 104,
    aliases: ['sub category', 'subcategory', 'equipment group'],
    options: groups.map((g) => ({ value: g.id, label: g.name })),
    parse: (text) => {
      const want = text.trim().toLowerCase();
      if (want === '') return { ok: true, value: null };
      const hit = groups.find((g) => g.name.toLowerCase() === want || g.name.toLowerCase() === `${want}s`);
      return hit
        ? { ok: true, value: hit.id }
        : { ok: false, message: tf('list.error.group', { text: text.trim() }) };
    },
  });
  const pds = column('pds', 'list.col.pds', {
    kind: 'text',
    width: 104,
    aliases: ['datasheet', 'data sheet no', 'pds no', 'pds', 'pds number', 'process datasheet no', 'mds no'],
  });
  const datasheet = stated('datasheet', 'list.col.datasheet', 'list.col.datasheetHelp', [
    'weight',
    'fabricated weight',
    'fabrication weight',
    'fab weight',
    'fab wt',
    'estimated weight',
    'est weight',
    'pds weight',
    'wt',
    'datasheet wt',
    'weight as per datasheet',
  ]);
  const bid = stated('bid', 'list.col.bid', 'list.col.bidHelp', [
    'vendor weight',
    'vendor wt',
    'quoted weight',
    'bid wt',
    'offered weight',
  ]);

  const sizes = [
    tag,
    service,
    kind,
    material,
    diameter,
    tangent,
    pressure,
    temperature,
    corrosion,
    shell,
    head,
    fabricated,
    checks,
  ];
  const weights = [tag, service, qty, ...buckets, basis, ...datasheet, ...bid, group, pds];
  const paste = [
    tag,
    service,
    kind,
    material,
    diameter,
    tangent,
    size,
    pressure,
    temperature,
    tubePressure,
    tubeTemperature,
    corrosion,
    shell,
    head,
    qty,
    datasheet[0]!,
    bid[0]!,
    group,
    pds,
  ];
  return { sizes, weights, paste };
}
