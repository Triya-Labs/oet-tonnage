// Exchanger tab model (PRD §9, KERNEL §6, ADR-0058): TEMA letters, tubes, tubesheets, baffles and bundle
// hardware as EditableTable rows, and the "apply TEMA defaults" recipe. The tubes, baffles and hardware are
// single objects in the model, so each table's rows are a view of them with a stable id; every cell edit is
// written back into the body (a cleared optional cell removes the key, a cleared required number becomes 0 and
// shows its error, as on the Elements tab). The tube layout and counts are the kernel's (`exchangerTubeCount`);
// nothing here computes a weight.
import {
  hasCut,
  BUNDLE_PARTS,
  TEMA_FRONT,
  TEMA_NAMES,
  TEMA_REAR,
  TEMA_SHELL,
  createDatasetResolver,
  display,
  exchangerTubeCount,
  parse as parseQuantity,
  parseTema,
  temaConfig,
  temaDefaultBundleParts,
  temaDefaultStack,
  temaDefaultTubesheets,
  type Diagnostic,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type ExchangerBody,
  type ExchangerTubeCount,
  type MaterialSpec,
  type OverrideLayer,
  type ProjectDoc,
  type RoundingTable,
  type TemaLetters,
  type UnitSystem,
  unitLabel,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import {
  checkboxColumn,
  computedColumn,
  integerColumn,
  quantityColumn,
  selectColumn,
  type Column,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';

export type Tubes = ExchangerBody['tubes'];
export type Tubesheet = ExchangerBody['tubesheets'][number];
export type Baffles = ExchangerBody['baffles'];

/** The exchanger body of an equipment, else null. */
export const exchangerBody = (e: Equipment): ExchangerBody | null =>
  e.body.kind === 'exchanger' ? e.body : null;

// ── product choices (ADR-0058, review issue) ─────────────────────────────────────────────────────

/** Thickness of tubesheets that "Apply TEMA defaults" or the quick-start creates when none is entered, mm. */
export const DEFAULT_TUBESHEET_THICKNESS_MM = 50;
/** Seeds for the hardware rows when "Fitted" is ticked and for a new exchanger. Lengths mm. */
export const HARDWARE_SEEDS = Object.freeze({
  tieRodCount: 4,
  tieRodDiameterMm: 10,
  partitionThicknessMm: 10,
  impingementMaxMm: 300,
  impingementThicknessMm: 6,
  longitudinalBaffleThicknessMm: 6,
  baffleThicknessMm: 6,
  baffleCutPct: 0.25,
  baffleSpacingFactor: 0.5,
});

// ── TEMA letters ─────────────────────────────────────────────────────────────────────────────────

export type TemaPosition = 'front' | 'shell' | 'rear';

export const TEMA_LETTERS: Readonly<Record<TemaPosition, readonly string[]>> = {
  front: TEMA_FRONT,
  shell: TEMA_SHELL,
  rear: TEMA_REAR,
};

/** `{ value: 'B', label: 'B — Bonnet (integral cover)' }` for each letter of a position. */
export function temaOptions(pos: TemaPosition): SelectOption[] {
  const names = TEMA_NAMES[pos] as Readonly<Record<string, string>>;
  return TEMA_LETTERS[pos].map((letter) => ({ value: letter, label: `${letter} — ${names[letter] ?? ''}` }));
}

/** The first shell of the stack as an inside diameter (OD basis: d − 2t), thickness and length; null when none. */
export function firstShell(
  elements: readonly Element[],
): { id: number; thickness: number; length: number } | null {
  const shell = elements.find((e) => e.type === 'shell');
  if (!shell) return null;
  const id = shell.diameterBasis === 'OD' ? shell.diameter - 2 * shell.thickness : shell.diameter;
  return { id, thickness: shell.thickness, length: shell.length ?? 0 };
}

/**
 * The shell side as "Apply TEMA defaults" and the kettle template size it: the first shell's ID and thickness,
 * the length from the first to the last `shell` element (a kettle's port shell + cone + kettle shell; one shell
 * otherwise), and the last shell's ID when it is larger (a kettle's). null when there is no shell.
 */
export function shellSide(
  elements: readonly Element[],
): { id: number; thickness: number; length: number; kettleId?: number } | null {
  const first = firstShell(elements);
  if (!first) return null;
  const from = elements.findIndex((e) => e.type === 'shell');
  let to = from;
  elements.forEach((e, i) => {
    if (e.type === 'shell') to = i;
  });
  const length = elements.slice(from, to + 1).reduce((a, e) => a + (e.length ?? 0), 0);
  const last = firstShell([elements[to]!])!;
  return last.id > first.id ? { ...first, length, kettleId: last.id } : { ...first, length };
}

/**
 * What "Apply TEMA defaults" would do, as text for the confirm step and the hint beside it: the type's
 * designation and what changes. `null` when the letters are not TEMA letters.
 */
export function temaSummary(tema: TemaLetters): string[] | null {
  const config = temaConfig(tema);
  if (!config) return null;
  const lines: string[] = [t(`exchanger.bundle.${config.bundle}` as StringKey)];
  lines.push(tf('exchanger.summary.tubesheets', { types: config.tubesheets.join(' + ') }));
  if (config.floatingHeadCover) lines.push(t('exchanger.summary.floatingHead'));
  if (config.backingRing) lines.push(t('exchanger.summary.backingRing'));
  if (config.expansionJointApplicable) lines.push(t('exchanger.summary.expansionJoint'));
  if (config.longitudinalBaffle) lines.push(t('exchanger.summary.longitudinalBaffle'));
  if (config.kettle) lines.push(t('exchanger.summary.kettle'));
  return lines;
}

export interface TemaApplyResult {
  ok: true;
  body: ExchangerBody;
  /** Non-fatal notes from the stack builder (`tema.stack-length`). */
  diagnostics: Diagnostic[];
}

/**
 * The body with the default stack, tubesheets and U-tube flag of its TEMA letters (PRD §9.1, ADR-0055):
 * elements are replaced (`shellSide` seeds them: the first shell's ID and thickness, the shell-side length, and a
 * kettle's larger ID when the type is still K), tubesheets take the thickness of
 * the first existing one (else `DEFAULT_TUBESHEET_THICKNESS_MM`), `tubes.uTube` follows the rear head, and a
 * longitudinal baffle is seeded for F/G/H when none is entered. With `partVersion`, the floating head cover and
 * backing ring become those the type implies (S: both, T: the cover, others: none; ADR-0057). Other hardware
 * already entered is kept. Fails when
 * the letters are not TEMA letters or the body has no shell to take the size from.
 */
export function applyTemaDefaults(
  body: ExchangerBody,
  newId: () => string,
  partVersion?: PartVersion,
): TemaApplyResult | { ok: false; message: string } {
  const p = parseTema(body.tema);
  const config = temaConfig(body.tema);
  if (!config || !p.rear) return { ok: false, message: t('exchanger.apply.letters') };
  const shell = shellSide(body.elements);
  if (!shell || !(shell.id > 0) || !(shell.thickness > 0) || !(shell.length > 0)) {
    return { ok: false, message: t('exchanger.apply.noShell') };
  }
  const stack = temaDefaultStack(
    {
      tema: body.tema,
      shellId: shell.id,
      shellThickness: shell.thickness,
      shellLength: shell.length,
      ...(config.kettle && shell.kettleId !== undefined ? { kettleId: shell.kettleId } : {}),
    },
    newId,
  );
  const sheet = body.tubesheets[0]?.thickness ?? DEFAULT_TUBESHEET_THICKNESS_MM;
  const next: ExchangerBody = {
    ...body,
    elements: stack.elements,
    tubesheets: temaDefaultTubesheets(body.tema, sheet).map((s, i) => ({
      ...s,
      ...(body.tubesheets[i]?.materialSpecId ? { materialSpecId: body.tubesheets[i]!.materialSpecId! } : {}),
    })),
    tubes: { ...body.tubes, uTube: p.rear === 'U' },
  };
  if (config.longitudinalBaffle && !next.longitudinalBaffle) {
    next.longitudinalBaffle = seedHardware(next, 'longitudinalBaffle').longitudinalBaffle!;
  }
  if (partVersion) {
    delete next.floatingHead;
    delete next.backingRing;
    Object.assign(next, temaDefaultBundleParts(body.tema, partVersion));
  }
  return { ok: true, body: next, diagnostics: stack.diagnostics };
}

// ── shared column helpers ────────────────────────────────────────────────────────────────────────

interface Common {
  unitSystem: UnitSystem;
  rounding?: RoundingTable | undefined;
}

const roundingOpt = (o: Common) => (o.rounding ? { rounding: o.rounding } : {});

/**
 * Display rounding for tube dimensions: 0.01 mm (1/64 in) for lengths and thicknesses, so 19.05 mm and 25.4 mm
 * read as entered instead of 19 and 25. Applies to the tube OD, wall and pitch only; the project's table (PRD §20)
 * governs everything else.
 */
export const fineRounding = (rounding: RoundingTable | undefined): RoundingTable => ({
  ...rounding,
  length: { metric: 0.01, imperial: 1 / 64 },
  thickness: { metric: 0.01, imperial: 1 / 64 },
});

/** A required length/thickness: cleared → 0 (the cell then shows its error). */
function requiredLength<R extends { id: string }>(
  o: Common,
  spec: {
    id: string;
    header: StringKey;
    description?: StringKey;
    width: number;
    quantity: 'length' | 'thickness';
    get: (row: R) => number | null;
    set: (row: R, value: number) => R;
    aliases?: readonly string[];
    kernel?: (row: R, field: string) => string | undefined;
  },
): Column<R> {
  const col = quantityColumn<R>({
    id: spec.id,
    field: 'id' as never, // placeholder; get/set replaced below
    header: t(spec.header),
    ...(spec.description && { description: t(spec.description, unitVars(o.unitSystem)) }),
    width: spec.width,
    quantity: spec.quantity,
    unitSystem: o.unitSystem,
    ...roundingOpt(o),
    ...(spec.aliases && { aliases: spec.aliases }),
    validate: (value, row) => {
      if (typeof value !== 'number' || !(value > 0)) return t('quickstart.error.positive');
      return spec.kernel?.(row, spec.id);
    },
  });
  return {
    ...col,
    get: (row) => spec.get(row),
    set: (row, v) => spec.set(row, typeof v === 'number' ? v : 0),
  };
}

/** An optional length: cleared → removed (`set` gets `undefined`). `unused` gives the "has no …" message. */
function optionalLength<R extends { id: string }>(
  o: Common,
  spec: {
    id: string;
    header: StringKey;
    description?: StringKey;
    width: number;
    quantity: 'length' | 'thickness';
    get: (row: R) => number | null;
    set: (row: R, value: number | undefined) => R;
    unused?: (row: R) => string | undefined;
    aliases?: readonly string[];
  },
): Column<R> {
  const col = quantityColumn<R>({
    id: spec.id,
    field: 'id' as never,
    header: t(spec.header),
    ...(spec.description && { description: t(spec.description, unitVars(o.unitSystem)) }),
    width: spec.width,
    quantity: spec.quantity,
    unitSystem: o.unitSystem,
    ...roundingOpt(o),
    above: 0,
    ...(spec.aliases && { aliases: spec.aliases }),
    validate: (value, row) => (value !== null ? spec.unused?.(row) : undefined),
  });
  return {
    ...col,
    get: (row) => spec.get(row),
    set: (row, v) => spec.set(row, typeof v === 'number' ? v : undefined),
  };
}

function specOptions(specs: readonly MaterialSpec[]): SelectOption[] {
  return specs.map((s) => ({ value: s.id, label: s.name, aliases: [s.id] }));
}

/** Optional material cell: empty → the form default (shown in the cell). */
function materialColumn<R extends { id: string }>(
  specs: readonly MaterialSpec[],
  spec: {
    header: StringKey;
    description: StringKey;
    defaultLabel: string;
    get: (row: R) => string | undefined;
    set: (row: R, id: string | undefined) => R;
  },
): Column<R> {
  const options = specOptions(specs);
  return {
    ...selectColumn<R>({
      id: 'materialSpecId',
      field: 'id' as never,
      header: t(spec.header),
      description: t(spec.description),
      width: 176,
      options,
      aliases: ['moc', 'spec', 'material'],
    }),
    get: (row) => spec.get(row) ?? null,
    format: (value) =>
      typeof value === 'string'
        ? (options.find((s) => s.value === value)?.label ?? value)
        : spec.defaultLabel,
    set: (row, value) => spec.set(row, typeof value === 'string' && value !== '' ? value : undefined),
  };
}

/** `body.<section>.<field>` kernel diagnostics by field. */
export function bodyDiagnostics(
  diagnostics: readonly Diagnostic[],
  section: string,
): { byField: Map<string, string>; section: string[] } {
  const byField = new Map<string, string>();
  const rest: string[] = [];
  const re = new RegExp(`^body\\.${section}(?:\\.(\\d+))?(?:\\.([\\w.]+))?$`);
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    const m = re.exec(d.path ?? '');
    if (!m) continue;
    const key = `${m[1] ?? ''}:${m[2] ?? ''}`;
    if (m[2] && !byField.has(key)) byField.set(key, d.message);
    else rest.push(d.message);
  }
  return { byField, section: rest };
}

// ── tubes ────────────────────────────────────────────────────────────────────────────────────────

export type TubesRow = Tubes & { id: string };
export const TUBES_ROW_ID = 'tubes';

export const tubesRow = (tubes: Tubes): TubesRow => ({ id: TUBES_ROW_ID, ...tubes });
export const tubesOf = ({ id: _id, ...tubes }: TubesRow): Tubes => tubes;

export const LAYOUT_OPTIONS: readonly SelectOption[] = [30, 45, 60, 90].map((deg) => ({
  value: String(deg),
  label: t(`exchanger.layout.${deg}` as StringKey),
  aliases: [`${deg}`, `${deg}°`],
}));

/** The stored basis `mm` is a thickness; it is labelled in the project's thickness unit (ADR-0096). */
const wallBasisOptions = (unitSystem: UnitSystem): readonly SelectOption[] => [
  { value: 'mm', label: unitLabel('thickness', unitSystem), aliases: ['mm', 'in', 'metric', 'thickness'] },
  { value: 'BWG', label: 'BWG', aliases: ['gauge', 'bwg'] },
];

export interface TubesColumnsOptions extends Common {
  /** Tube-form specs (the material column). */
  tubeSpecs: readonly MaterialSpec[];
  formDefaultName: string | undefined;
  /** Kernel estimate for the row: shown in the computed columns. */
  estimate: { countEstimated: number; holesEstimated: number; note: string } | null;
  /** Kernel diagnostics by field of `body.tubes`. */
  kernel: ReadonlyMap<string, string>;
}

export function tubesColumns(o: TubesColumnsOptions): Column<TubesRow>[] {
  const fine: TubesColumnsOptions = { ...o, rounding: fineRounding(o.rounding) };
  const k = (_row: TubesRow, field: string) => o.kernel.get(`:${field}`);
  const num = (id: 'od' | 'length' | 'pitch', spec: StringKey) =>
    requiredLength<TubesRow>(id === 'length' ? o : fine, {
      id,
      header: spec,
      width: 96,
      quantity: 'length',
      get: (row) => row[id] as number,
      set: (row, v) => ({ ...row, [id]: v }),
      kernel: k,
    });
  const od = {
    ...num('od', 'exchanger.col.od'),
    description: t('exchanger.col.odHelp'),
    aliases: ['tube od', 'od'],
  };
  const { unit: _unit, ...wallBase } = requiredLength<TubesRow>(fine, {
    id: 'wall',
    header: 'exchanger.col.wall',
    description: 'exchanger.col.wallHelp',
    width: 96,
    quantity: 'thickness',
    get: (row) => row.wall,
    set: (row, v) => ({ ...row, wall: v }),
    kernel: k,
    aliases: ['wall thickness', 'bwg'],
  });
  // BWG: the cell holds the gauge number, not a length, so no unit under the header.
  const wall: Column<TubesRow> = {
    ...wallBase,
    format: (value, row) =>
      typeof value !== 'number'
        ? '—'
        : row.wallBasis === 'BWG'
          ? String(value)
          : display(value, 'thickness', fine.unitSystem, roundingOpt(fine)).text,
    parse: (text, row) => {
      const trimmed = text.trim();
      if (trimmed === '') return { ok: true, value: null };
      if (row.wallBasis === 'BWG') {
        const n = Number(trimmed.replace(/^bwg\s*/i, ''));
        return Number.isFinite(n) && n > 0
          ? { ok: true, value: n }
          : { ok: false, message: tf('exchanger.error.gauge', { text: trimmed }) };
      }
      const parsed = parseQuantity(trimmed, 'thickness', o.unitSystem);
      return parsed.ok ? { ok: true, value: parsed.value } : { ok: false, message: parsed.message };
    },
  };
  const wallBasis = selectColumn<TubesRow>({
    id: 'wallBasis',
    field: 'wallBasis',
    header: t('exchanger.col.wallBasis'),
    description: t('exchanger.col.wallBasisHelp', unitVars(o.unitSystem)),
    width: 84,
    options: wallBasisOptions(o.unitSystem),
    required: true,
  });
  const length = {
    ...num('length', 'exchanger.col.length'),
    description: t('exchanger.col.lengthHelp'),
    aliases: ['tube length', 'length'],
  };
  const pitch = {
    ...num('pitch', 'exchanger.col.pitch'),
    description: t('exchanger.col.pitchHelp'),
    aliases: ['pitch', 'tube pitch'],
  };
  const layout: Column<TubesRow> = {
    ...selectColumn<TubesRow>({
      id: 'layoutDeg',
      field: 'id' as never,
      header: t('exchanger.col.layout'),
      description: t('exchanger.col.layoutHelp'),
      width: 150,
      options: LAYOUT_OPTIONS,
      required: true,
      aliases: ['layout', 'angle', 'pattern'],
    }),
    get: (row) => String(row.layoutDeg),
    set: (row, v) => {
      const deg = Number(v);
      return deg === 30 || deg === 45 || deg === 60 || deg === 90 ? { ...row, layoutDeg: deg } : row;
    },
  };
  const passes: Column<TubesRow> = {
    ...integerColumn<TubesRow>({
      id: 'passes',
      field: 'passes',
      header: t('exchanger.col.passes'),
      description: t('exchanger.col.passesHelp'),
      width: 72,
      min: 1,
      aliases: ['passes', 'tube passes'],
      validate: (_v, row) => k(row, 'passes'),
    }),
    set: (row, v) => ({ ...row, passes: typeof v === 'number' ? v : 0 }),
  };
  const uTube: Column<TubesRow> = {
    ...checkboxColumn<TubesRow>({
      id: 'uTube',
      field: 'uTube',
      header: t('exchanger.col.uTube'),
      description: t('exchanger.col.uTubeHelp'),
      width: 72,
      aliases: ['u tube', 'u-tubes'],
      validate: (_v, row) => k(row, 'uTube'),
    }),
    set: (row, v) => ({ ...row, uTube: v === true }),
  };
  const count: Column<TubesRow> = {
    ...integerColumn<TubesRow>({
      id: 'count',
      field: 'count',
      header: t('exchanger.col.count'),
      description: t('exchanger.col.countHelp'),
      width: 96,
      aliases: ['tube count', 'no. of tubes', 'number of tubes'],
    }),
    set: (row, v) => {
      if (typeof v === 'number') return { ...row, count: v };
      const { count: _drop, ...rest } = row;
      return rest;
    },
  };
  const estimated = computedColumn<TubesRow>({
    id: 'countEstimated',
    header: t('exchanger.col.estimated'),
    description: t('exchanger.col.estimatedHelp'),
    width: 96,
    get: () => o.estimate?.countEstimated ?? null,
    format: (v) => (typeof v === 'number' ? String(v) : '—'),
    basis: () => o.estimate?.note,
  });
  const holes = computedColumn<TubesRow>({
    id: 'holes',
    header: t('exchanger.col.holes'),
    description: t('exchanger.col.holesHelp'),
    width: 80,
    get: () => o.estimate?.holesEstimated ?? null,
    format: (v) => (typeof v === 'number' ? String(v) : '—'),
    basis: () => o.estimate?.note,
  });
  const material = materialColumn<TubesRow>(o.tubeSpecs, {
    header: 'exchanger.col.material',
    description: 'exchanger.col.tubeMaterialHelp',
    defaultLabel: o.formDefaultName ?? t('exchanger.materialDefault'),
    get: (row) => row.materialSpecId,
    set: (row, id) => {
      if (id !== undefined) return { ...row, materialSpecId: id };
      const { materialSpecId: _drop, ...rest } = row;
      return rest;
    },
  });
  return [od, wall, wallBasis, length, pitch, layout, passes, uTube, count, estimated, holes, material];
}

// ── tubesheets ───────────────────────────────────────────────────────────────────────────────────

export type TubesheetRow = Tubesheet & { id: string };

export const tubesheetRows = (sheets: readonly Tubesheet[]): TubesheetRow[] =>
  sheets.map((s, i) => ({ ...s, id: `ts-${i}` }));
export const tubesheetsOf = (rows: readonly TubesheetRow[]): Tubesheet[] =>
  rows.map(({ id: _id, ...s }) => s);

export const newTubesheet = (type: Tubesheet['type'], thickness: number): Tubesheet => ({ type, thickness });

const SHEET_TYPE_OPTIONS: readonly SelectOption[] = (['fixed', 'stationary', 'floating'] as const).map(
  (type) => ({ value: type, label: t(`exchanger.sheet.${type}` as StringKey), aliases: [type] }),
);

export interface TubesheetColumnsOptions extends Common {
  specs: readonly MaterialSpec[];
  formDefaultName: string | undefined;
  /** Kernel diagnostics by `<index>:<field>`. */
  kernel: ReadonlyMap<string, string>;
}

export function tubesheetColumns(o: TubesheetColumnsOptions): Column<TubesheetRow>[] {
  const index = (row: TubesheetRow) => Number(row.id.replace('ts-', ''));
  const k = (row: TubesheetRow, field: string) => o.kernel.get(`${index(row)}:${field}`);
  return [
    {
      ...selectColumn<TubesheetRow>({
        id: 'type',
        field: 'type',
        header: t('exchanger.col.sheetType'),
        description: t('exchanger.col.sheetTypeHelp'),
        width: 120,
        options: SHEET_TYPE_OPTIONS,
        required: true,
        aliases: ['type', 'tubesheet'],
      }),
      set: (row, v) => (v === 'fixed' || v === 'stationary' || v === 'floating' ? { ...row, type: v } : row),
    },
    requiredLength<TubesheetRow>(o, {
      id: 'thickness',
      header: 'exchanger.col.sheetThickness',
      description: 'exchanger.col.sheetThicknessHelp',
      width: 110,
      quantity: 'thickness',
      get: (row) => row.thickness,
      set: (row, v) => ({ ...row, thickness: v }),
      kernel: k,
      aliases: ['thickness', 't'],
    }),
    optionalLength<TubesheetRow>(o, {
      id: 'od',
      header: 'exchanger.col.sheetOd',
      description: 'exchanger.col.sheetOdHelp',
      width: 110,
      quantity: 'length',
      get: (row) => row.od ?? null,
      set: (row, v) => {
        if (v !== undefined) return { ...row, od: v };
        const { od: _drop, ...rest } = row;
        return rest;
      },
      aliases: ['od', 'diameter'],
    }),
    materialColumn<TubesheetRow>(o.specs, {
      header: 'exchanger.col.material',
      description: 'exchanger.col.sheetMaterialHelp',
      defaultLabel: o.formDefaultName ?? t('exchanger.materialDefault'),
      get: (row) => row.materialSpecId,
      set: (row, id) => {
        if (id !== undefined) return { ...row, materialSpecId: id };
        const { materialSpecId: _drop, ...rest } = row;
        return rest;
      },
    }),
  ];
}

// ── baffles ──────────────────────────────────────────────────────────────────────────────────────

export type BafflesRow = Baffles & { id: string };
export const BAFFLES_ROW_ID = 'baffles';
export const bafflesRow = (b: Baffles): BafflesRow => ({ id: BAFFLES_ROW_ID, ...b });
export const bafflesOf = ({ id: _id, ...b }: BafflesRow): Baffles => b;

const BAFFLE_TYPES = ['single', 'double', 'ntiw', 'support', 'helical', 'rod'] as const;
const BAFFLE_TYPE_OPTIONS: readonly SelectOption[] = BAFFLE_TYPES.map((type) => ({
  value: type,
  label: t(`exchanger.baffle.${type}` as StringKey),
  aliases: [type, ...(type === 'ntiw' ? ['no tubes in window'] : type === 'helical' ? ['helix'] : [])],
}));

export interface BafflesColumnsOptions extends Common {
  specs: readonly MaterialSpec[];
  formDefaultName: string | undefined;
  kernel: ReadonlyMap<string, string>;
}

export function bafflesColumns(o: BafflesColumnsOptions): Column<BafflesRow>[] {
  const k = (_row: BafflesRow, field: string) => o.kernel.get(`:${field}`);
  const cutUnused = (row: BafflesRow) => (hasCut(row.type) ? undefined : t('exchanger.error.supportNoCut'));
  const cut: Column<BafflesRow> = {
    id: 'cutPct',
    kind: 'number',
    header: t('exchanger.col.cut'),
    unit: '%',
    description: t('exchanger.col.cutHelp'),
    width: 84,
    aliases: ['cut', 'baffle cut', 'cut %'],
    get: (row) => (row.cutPct === undefined ? null : row.cutPct),
    format: (v) => (typeof v === 'number' ? String(Math.round(v * 1e4) / 100) : '—'),
    parse: (text) => {
      const trimmed = text.trim().replace('%', '');
      if (trimmed === '') return { ok: true, value: null };
      const n = Number(trimmed.replace(',', '.'));
      return Number.isFinite(n)
        ? { ok: true, value: n / 100 }
        : { ok: false, message: tf('exchanger.error.number', { text: text.trim() }) };
    },
    validate: (value, row) => {
      if (typeof value !== 'number') return undefined;
      if (!hasCut(row.type)) return cutUnused(row);
      return value > 0 && value < 0.5 ? undefined : t('exchanger.error.cut');
    },
    set: (row, v) => {
      if (typeof v === 'number') return { ...row, cutPct: v };
      const { cutPct: _drop, ...rest } = row;
      return rest;
    },
  };
  return [
    {
      ...selectColumn<BafflesRow>({
        id: 'type',
        field: 'type',
        header: t('exchanger.col.baffleType'),
        description: t('exchanger.col.baffleTypeHelp'),
        width: 190,
        options: BAFFLE_TYPE_OPTIONS,
        required: true,
        aliases: ['type', 'baffle'],
      }),
      // Support plates, helical and rod baffles have no cut: it is dropped with the type change (Elements-tab convention).
      set: (row, v) => {
        const type = BAFFLE_TYPES.find((b) => b === v);
        if (type === undefined) return row;
        if (hasCut(type)) return { ...row, type };
        const { cutPct: _drop, ...rest } = row;
        return { ...rest, type };
      },
    },
    cut,
    {
      ...integerColumn<BafflesRow>({
        id: 'count',
        field: 'count',
        header: t('exchanger.col.baffleCount'),
        description: t('exchanger.col.baffleCountHelp'),
        width: 84,
        aliases: ['baffles', 'no. of baffles', 'count'],
      }),
      set: (row, v) => {
        if (typeof v === 'number') return { ...row, count: v };
        const { count: _drop, ...rest } = row;
        return rest;
      },
    },
    optionalLength<BafflesRow>(o, {
      id: 'spacing',
      header: 'exchanger.col.spacing',
      description: 'exchanger.col.spacingHelp',
      width: 96,
      quantity: 'length',
      get: (row) => row.spacing ?? null,
      set: (row, v) => {
        if (v !== undefined) return { ...row, spacing: v };
        const { spacing: _drop, ...rest } = row;
        return rest;
      },
      aliases: ['spacing', 'baffle spacing', 'pitch'],
    }),
    requiredLength<BafflesRow>(o, {
      id: 'thickness',
      header: 'exchanger.col.baffleThickness',
      description: 'exchanger.col.baffleThicknessHelp',
      width: 96,
      quantity: 'thickness',
      get: (row) => row.thickness,
      set: (row, v) => ({ ...row, thickness: v }),
      kernel: k,
      aliases: ['thickness', 't'],
    }),
    materialColumn<BafflesRow>(o.specs, {
      header: 'exchanger.col.material',
      description: 'exchanger.col.baffleMaterialHelp',
      defaultLabel: o.formDefaultName ?? t('exchanger.materialDefault'),
      get: (row) => row.materialSpecId,
      set: (row, id) => {
        if (id !== undefined) return { ...row, materialSpecId: id };
        const { materialSpecId: _drop, ...rest } = row;
        return rest;
      },
    }),
  ];
}

// ── bundle hardware: tie rods, partition plates, impingement plate, longitudinal baffle ────────────

export const PLATE_KINDS = ['tieRods', 'partitionPlates', 'impingement', 'longitudinalBaffle'] as const;
/** The TEMA-implied bundle parts (ADR-0057): placed from the built-in parts, only a quantity is edited here. */
export const PART_KINDS = ['floatingHead', 'backingRing', 'expansionJoint'] as const;
export const HARDWARE_KINDS = [...PLATE_KINDS, ...PART_KINDS] as const;
export type HardwareKind = (typeof HARDWARE_KINDS)[number];
type PartKind = (typeof PART_KINDS)[number];
const isPart = (kind: HardwareKind): kind is PartKind => (PART_KINDS as readonly string[]).includes(kind);

/** Version of a built-in part, or undefined when the environment does not have it. */
export type PartVersion = (partId: string) => string | undefined;

export interface HardwareRow {
  /** The kind. */
  id: HardwareKind;
  fitted: boolean;
  /** Items (rods, plates) or the part's quantity. */
  count?: number;
  diameter?: number;
  width?: number;
  height?: number;
  length?: number;
  thickness?: number;
}

type HardwareField = 'count' | 'diameter' | 'width' | 'height' | 'length' | 'thickness';

/** Dimensions each hardware kind uses (DATA-MODEL §3); a part uses only its quantity. */
export const HARDWARE_USES: Readonly<Record<HardwareKind, readonly HardwareField[]>> = {
  tieRods: ['count', 'diameter', 'length'],
  partitionPlates: ['count', 'height', 'length', 'thickness'],
  impingement: ['width', 'length', 'thickness'],
  longitudinalBaffle: ['length', 'height', 'thickness'],
  floatingHead: ['count'],
  backingRing: ['count'],
  expansionJoint: ['count'],
};

export function hardwareRows(body: ExchangerBody): HardwareRow[] {
  return HARDWARE_KINDS.map((kind): HardwareRow => {
    if (isPart(kind)) {
      const part = body[kind];
      return part ? { id: kind, fitted: true, count: part.qty } : { id: kind, fitted: false };
    }
    const item = body[kind] as Partial<Record<HardwareField, number>> | undefined;
    return item ? { id: kind, fitted: true, ...item } : { id: kind, fitted: false };
  });
}

/**
 * The body with one hardware row written back: unfitted removes the item, fitted writes its used fields. A part
 * keeps its id, version and inputs and takes the row's quantity; a part not in the body needs `partVersion` to
 * name the built-in version, else the body is unchanged.
 */
export function withHardwareRow(
  body: ExchangerBody,
  row: HardwareRow,
  partVersion?: PartVersion,
): ExchangerBody {
  const { [row.id]: _drop, ...rest } = body;
  if (!row.fitted) return rest as ExchangerBody;
  if (isPart(row.id)) {
    const existing = body[row.id];
    const version = partVersion?.(BUNDLE_PARTS[row.id]);
    if (!existing && version === undefined) return body;
    const part = existing ?? { partId: BUNDLE_PARTS[row.id], partVersion: version!, qty: 1 };
    return { ...rest, [row.id]: { ...part, qty: row.count ?? 0 } } as ExchangerBody;
  }
  const item: Record<string, number> = {};
  for (const f of HARDWARE_USES[row.id]) item[f] = row[f] ?? 0;
  return { ...rest, [row.id]: item } as ExchangerBody;
}

/** The body with `kind` seeded from the product choices (ADR-0058) and the body's own size; an existing item is kept. */
export function seedHardware(
  body: ExchangerBody,
  kind: HardwareKind,
  partVersion?: PartVersion,
): ExchangerBody {
  if (body[kind]) return body;
  if (isPart(kind)) return withHardwareRow(body, { id: kind, fitted: true, count: 1 }, partVersion);
  const shell = firstShell(body.elements);
  const shellId = shell?.id ?? 0;
  const tubeLength = body.tubes.length;
  const seeds: Record<(typeof PLATE_KINDS)[number], HardwareRow> = {
    tieRods: {
      id: 'tieRods',
      fitted: true,
      count: HARDWARE_SEEDS.tieRodCount,
      diameter: HARDWARE_SEEDS.tieRodDiameterMm,
      length: tubeLength,
    },
    partitionPlates: {
      id: 'partitionPlates',
      fitted: true,
      count: Math.max(1, body.tubes.passes - 1),
      height: shellId,
      length: firstChannelLength(body.elements) ?? 300,
      thickness: HARDWARE_SEEDS.partitionThicknessMm,
    },
    impingement: {
      id: 'impingement',
      fitted: true,
      width: Math.min(HARDWARE_SEEDS.impingementMaxMm, shellId / 2),
      length: Math.min(HARDWARE_SEEDS.impingementMaxMm, shellId / 2),
      thickness: HARDWARE_SEEDS.impingementThicknessMm,
    },
    longitudinalBaffle: {
      id: 'longitudinalBaffle',
      fitted: true,
      length: tubeLength,
      height: shellId,
      thickness: HARDWARE_SEEDS.longitudinalBaffleThicknessMm,
    },
  };
  return withHardwareRow(body, seeds[kind]);
}

/** Length of the first spool before the first shell (the front channel), mm. */
function firstChannelLength(elements: readonly Element[]): number | undefined {
  const shellAt = elements.findIndex((e) => e.type === 'shell');
  for (const e of elements.slice(0, shellAt < 0 ? 0 : shellAt)) {
    if (e.type === 'spool' && e.length !== undefined) return e.length;
  }
  return undefined;
}

export interface HardwareColumnsOptions extends Common {
  kernel: ReadonlyMap<string, string>;
}

export function hardwareColumns(o: HardwareColumnsOptions): Column<HardwareRow>[] {
  const unused = (row: HardwareRow, field: HardwareField, header: StringKey) =>
    tf('exchanger.error.notUsed', {
      kind: t(`exchanger.hardware.${row.id}` as StringKey).toLowerCase(),
      field: t(header).toLowerCase(),
    });
  const dim = (
    field: Exclude<HardwareField, 'count'>,
    header: StringKey,
    help: StringKey,
    quantity: 'length' | 'thickness',
  ): Column<HardwareRow> =>
    optionalLength<HardwareRow>(o, {
      id: field,
      header,
      description: help,
      width: 100,
      quantity,
      get: (row) => row[field] ?? null,
      set: (row, v) => {
        const { [field]: _drop, ...rest } = row;
        return v === undefined ? rest : { ...rest, [field]: v };
      },
      unused: (row) => (HARDWARE_USES[row.id].includes(field) ? undefined : unused(row, field, header)),
    });
  const kernelOn = (col: Column<HardwareRow>): Column<HardwareRow> => ({
    ...col,
    validate: (value, row, rows) => {
      const own = col.validate?.(value, row, rows);
      if (own) return own;
      if (!row.fitted) return value !== null ? t('exchanger.error.notFitted') : undefined;
      if (HARDWARE_USES[row.id].includes(col.id as HardwareField)) {
        if (typeof value !== 'number' || !(value > 0)) return t('quickstart.error.positive');
        return o.kernel.get(`${row.id}:${col.id}`);
      }
      return undefined;
    },
  });
  const itemColumn: Column<HardwareRow> = {
    id: 'item',
    kind: 'text',
    header: t('exchanger.col.item'),
    description: t('exchanger.col.itemHelp'),
    width: 190,
    get: (row) => t(`exchanger.hardware.${row.id}` as StringKey),
  };
  const fitted: Column<HardwareRow> = {
    ...checkboxColumn<HardwareRow>({
      id: 'fitted',
      field: 'fitted',
      header: t('exchanger.col.fitted'),
      description: t('exchanger.col.fittedHelp'),
      width: 72,
    }),
    set: (row, v) => ({ ...row, fitted: v === true }),
  };
  const count: Column<HardwareRow> = {
    ...integerColumn<HardwareRow>({
      id: 'count',
      field: 'count',
      header: t('exchanger.col.hwCount'),
      description: t('exchanger.col.hwCountHelp'),
      width: 72,
    }),
    set: (row, v) => {
      const { count: _drop, ...rest } = row;
      return typeof v === 'number' ? { ...rest, count: v } : rest;
    },
  };
  return [
    itemColumn,
    fitted,
    kernelOn(count),
    kernelOn(dim('diameter', 'exchanger.col.rodDiameter', 'exchanger.col.rodDiameterHelp', 'thickness')),
    kernelOn(dim('width', 'exchanger.col.width', 'exchanger.col.widthHelp', 'length')),
    kernelOn(dim('height', 'exchanger.col.height', 'exchanger.col.heightHelp', 'length')),
    kernelOn(dim('length', 'exchanger.col.hwLength', 'exchanger.col.hwLengthHelp', 'length')),
    kernelOn(dim('thickness', 'exchanger.col.hwThickness', 'exchanger.col.hwThicknessHelp', 'thickness')),
  ];
}

// ── tube count and layout (kernel) ───────────────────────────────────────────────────────────────

export type TubeEstimate = { ok: true; value: ExchangerTubeCount } | { ok: false; message: string };

/**
 * The kernel's tube count and layout of the body (KERNEL §6.2) over the environment's datasets and the same
 * override layers the evaluation uses (pack ← library ← project); null while the datasets load.
 */
export function tubeEstimate(
  env: EvaluationEnvironment | null,
  doc: ProjectDoc,
  body: ExchangerBody,
): TubeEstimate | null {
  const resolver = datasetResolverFor(env, doc);
  if (!resolver) return null;
  const r = exchangerTubeCount(resolver, body);
  return r.ok ? r : { ok: false, message: r.diagnostic.message };
}

/**
 * The dataset resolver the evaluation uses (pack ← library ← project overrides); undefined while the datasets
 * load. Shared by the tube estimate and the tube-side compartment of the liquids panel.
 */
export function datasetResolverFor(env: EvaluationEnvironment | null, doc: ProjectDoc) {
  if (!env?.datasets) return undefined;
  const layers: OverrideLayer[] = [];
  if (env.datasetOverrides?.pack?.length)
    layers.push({ layer: 'pack', overrides: env.datasetOverrides.pack });
  if (env.datasetOverrides?.library?.length)
    layers.push({ layer: 'library', overrides: env.datasetOverrides.library });
  if (doc.scoped.datasetOverrides.length)
    layers.push({ layer: 'project', overrides: doc.scoped.datasetOverrides });
  return createDatasetResolver(env.datasets, layers);
}
