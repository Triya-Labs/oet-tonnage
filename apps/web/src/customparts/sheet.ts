// The custom part sheet as data (M9 step 4, ADR-0132): the pieces of a part, the sizes a formula can use, reading what
// is typed in a box and writing it into the part. Pure; every weight comes from the kernel's `evaluatePart`.
import {
  expressionToFormula,
  formulaToExpression,
  parse,
  parsePart,
  unitLabel,
  UNIT_FACTORS,
  type Binding,
  type BindingValues,
  type FormulaName,
  type Part,
  type PartInput,
  type PartPiece,
  type PartPrimitive,
  type Quantity,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import {
  OUTLINE,
  buildOutline,
  readOutline,
  shapeByKey,
  shapeOf,
  type Field,
  type FieldUnit,
  type FieldValue,
  type Outline,
  type Shape,
  type Start,
  type Values,
} from './shapes';

/** The part's own units: a part keeps the unit it was made in (ADR-0131). */
export const unitsOf = (part: Pick<Part, 'lengthUnit'>): UnitSystem =>
  part.lengthUnit === 'in' ? 'imperial' : 'metric';

/** A part with nothing in it. */
export const emptyPart = (
  id: string,
  units: UnitSystem,
  category: Part['category'] = 'welded-internal',
): Part => ({
  id,
  name: t('customPart.newName'),
  version: '1.0.0',
  scope: 'project',
  inputs: [],
  primitives: [],
  ...(units === 'imperial' ? { lengthUnit: 'in' as const } : {}),
  category,
  tags: ['internal', 'attachment'],
});

// ── sizes a formula can use ─────────────────────────────────────────────────────────────────────────

/** Sizes of the vessel offered to a formula. Their labels are names an engineer types, so they are not translated. */
export const VESSEL_SIZES: readonly { name: string; label: string; binding: Binding }[] = [
  { name: 'Shell_ID', label: 'Shell ID', binding: 'shell.ID' },
  { name: 'Shell_OD', label: 'Shell OD', binding: 'shell.OD' },
  { name: 'Shell_thickness', label: 'Shell thickness', binding: 'shell.t' },
  { name: 'TL_to_TL', label: 'TL to TL', binding: 'body.length' },
];

/** A tank has no tangent lines: the same size is the height of its courses. */
const TANK_HEIGHT = 'Shell height';

export interface NamedSize extends FormulaName {
  /** Absent for a size of the vessel that the part does not use yet. */
  input?: PartInput;
  binding?: Binding | undefined;
}

/** The vessel's sizes this equipment has, then the part's other sizes. */
export function namedSizes(part: Part, bindings: BindingValues, tank = false): NamedSize[] {
  const sizes = partSizes(part, bindings);
  return tank
    ? sizes.map((s) =>
        s.binding === 'body.length' && s.label === 'TL to TL' ? { ...s, label: TANK_HEIGHT } : s,
      )
    : sizes;
}

/** Sizes of the vessel that the part uses but this equipment does not have (a sphere, a hairpin): they are typed. */
export const missingSizes = (part: Part, bindings: BindingValues): PartInput[] =>
  part.inputs.filter((i) => i.binding !== undefined && bindings[i.binding] === undefined);

function partSizes(part: Part, bindings: BindingValues): NamedSize[] {
  const free = VESSEL_SIZES.filter(
    (v) =>
      bindings[v.binding] !== undefined &&
      !part.inputs.some((i) => i.binding === v.binding || labelOf(i).toLowerCase() === v.label.toLowerCase()),
  );
  const used = part.inputs.map((i) => ({
    name: i.name,
    label: labelOf(i),
    input: i,
    binding: i.binding,
  }));
  const order = (s: NamedSize) => {
    const at = VESSEL_SIZES.findIndex((v) => v.binding === s.binding);
    return at < 0 ? VESSEL_SIZES.length : at;
  };
  return [...free, ...used].sort((a, b) => order(a) - order(b));
}

export const labelOf = (i: Pick<PartInput, 'name' | 'label'>): string => i.label ?? i.name;

/** Own sizes: the inputs that are not read from the vessel. */
export const ownSizes = (part: Part): PartInput[] => part.inputs.filter((i) => i.binding === undefined);

const LABEL = /^\p{L}[\p{L}\p{N}_ ]*$/u;

/** What is wrong with a name for a size, or undefined. */
export function sizeNameProblem(part: Part, label: string, self?: string): StringKey | undefined {
  const name = label.trim().replace(/\s+/g, ' ');
  if (!LABEL.test(name)) return 'customPart.error.name';
  const lower = name.toLowerCase();
  const taken =
    lower === TANK_HEIGHT.toLowerCase() ||
    VESSEL_SIZES.some((v) => v.label.toLowerCase() === lower) ||
    part.inputs.some((i) => i.name !== self && labelOf(i).toLowerCase() === lower);
  return taken ? 'customPart.error.nameTaken' : undefined;
}

/** `Riser OD` → `Riser_OD`; a name with nothing the expression language takes becomes `size`. */
function identifierFor(part: Part, label: string): string {
  const ascii = label
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = /^[A-Za-z]/.test(ascii) ? `${ascii}` : `size_${ascii}`.replace(/_$/, '');
  const taken = new Set([
    ...part.inputs.map((i) => i.name.toLowerCase()),
    ...VESSEL_SIZES.map((v) => v.name.toLowerCase()),
    ...RESERVED,
  ]);
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`.toLowerCase())) return `${base}_${n}`;
}
const RESERVED = ['sqrt', 'abs', 'floor', 'ceil', 'round', 'min', 'max', 'if', 'pi'];

/** Adds the vessel sizes an expression names, and drops those nothing uses any more. */
function withVesselInputs(part: Part, bindings: BindingValues): Part {
  const text = JSON.stringify([
    part.primitives.map((p) => [p.params, p.qty]),
    (part.parts ?? []).map((p) => [p.inputValues, p.qty]),
    part.inputs.map((i) => i.formula),
    part.tables?.map((x) => x.keyInput),
  ]);
  const uses = (name: string) => new RegExp(`\\b${name}\\b`).test(text);
  const kept = part.inputs.filter(
    (i) => !VESSEL_SIZES.some((v) => v.binding === i.binding && v.name === i.name) || uses(i.name),
  );
  const added = VESSEL_SIZES.filter((v) => uses(v.name) && !kept.some((i) => i.name === v.name)).map(
    (v): PartInput => ({
      name: v.name,
      label: v.label,
      unit: 'mm',
      default: bindings[v.binding] ?? 1000,
      binding: v.binding,
    }),
  );
  return added.length === 0 && kept.length === part.inputs.length
    ? part
    : { ...part, inputs: [...added, ...kept] };
}

// ── reading and writing a box ───────────────────────────────────────────────────────────────────────

const QUANTITY: Partial<Record<FieldUnit, Quantity>> = {
  length: 'length',
  kg: 'itemMass',
  kgPerM: 'linearMass',
  kgPerM2: 'arealMass',
  kgPerM3: 'density',
  m2: 'area',
  m3: 'volume',
};
const FACTOR: Partial<Record<FieldUnit, number>> = {
  length: UNIT_FACTORS.inch,
  kg: UNIT_FACTORS.pound,
  kgPerM: UNIT_FACTORS.poundPerFoot,
  kgPerM2: UNIT_FACTORS.poundPerSquareFoot,
  kgPerM3: UNIT_FACTORS.poundPerCubicFoot,
  m2: UNIT_FACTORS.squareFoot,
  m3: UNIT_FACTORS.cubicFoot,
};
const factorOf = (unit: FieldUnit, units: UnitSystem): number =>
  units === 'imperial' ? (FACTOR[unit] ?? 1) : 1;

/** The unit beside a box: mm, kg/m, degrees. */
export function unitText(unit: FieldUnit, units: UnitSystem): string {
  const q = QUANTITY[unit];
  if (q) return unitLabel(q, units);
  return unit === 'deg' ? t('customPart.unit.deg') : '';
}

/** A stored number as shown: enough digits to read back the same size, no trailing zeros. */
export function numberText(value: number, unit: FieldUnit, units: UnitSystem): string {
  const v = value / factorOf(unit, units);
  return String(Number(v.toFixed(Math.abs(v) < 10 ? 4 : 3)));
}

/** A weight with its unit: small pieces to a tenth, so a clip of 2.4 kg does not read as 2. */
export function massText(kg: number, units: UnitSystem): string {
  const v = kg / factorOf('kg', units);
  const digits = Math.abs(v) < 99.95 ? 1 : 0;
  const text = v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${/^-0(\.0)?$/.test(text) ? text.slice(1) : text} ${unitLabel('itemMass', units)}`;
}

const isWord = (unit: FieldUnit): boolean =>
  unit === 'choice' || unit === 'section' || unit === 'nps' || unit === 'schedule';

/** The text of a box: the number in the part's units, or the formula. */
export function textOf(
  value: FieldValue | undefined,
  unit: FieldUnit,
  part: Pick<Part, 'lengthUnit'>,
  names: readonly FormulaName[],
): string {
  if (value === undefined) return '';
  if (typeof value === 'number') return numberText(value, unit, unitsOf(part));
  return isWord(unit) ? value : expressionToFormula(value, names);
}

export type Typed = { ok: true; value: FieldValue } | { ok: false; message: string };

/**
 * Reads what was typed in a size box. A number may carry a unit (`2 in`); a formula starts with `=`, and one typed
 * without it is understood when it names a size or a function.
 */
export function readText(
  raw: string,
  unit: FieldUnit,
  part: Pick<Part, 'lengthUnit'>,
  names: readonly FormulaName[],
  o: { negative?: boolean } = {},
): Typed {
  const text = raw.trim();
  if (text === '') return { ok: false, message: t('customPart.error.empty') };
  if (!text.startsWith('=')) {
    const q = QUANTITY[unit];
    const units = unitsOf(part);
    const plain = Number(text.replace(',', '.').replace(/^−/, '-'));
    const read = Number.isFinite(plain)
      ? { ok: true as const, value: plain * factorOf(unit, units) }
      : q
        ? parse(text, q, units)
        : { ok: false as const, message: t('customPart.error.number') };
    if (read.ok) {
      if (read.value < 0 && !o.negative) return { ok: false, message: t('customPart.error.negative') };
      return { ok: true, value: read.value };
    }
    const formula = formulaToExpression(text, names);
    if (formula.ok) return { ok: true, value: formula.expression };
    return {
      ok: false,
      message: /[=+*/()]/.test(text) || !q ? t('customPart.error.number') : read.message,
    };
  }
  if (text === '=') return { ok: false, message: t('customPart.error.unfinished') };
  const f = formulaToExpression(text, names);
  if (f.ok) return { ok: true, value: f.expression };
  if (f.unknown !== undefined)
    return { ok: false, message: t('customPart.error.unknown', { name: f.unknown }) };
  if (f.code === 'expr.unknown-function') return { ok: false, message: f.message };
  return { ok: false, message: t('customPart.error.unfinished') };
}

/**
 * The box after a size was tapped: the name takes the place of the selected text, or goes in at the caret when a formula
 * is being typed; anything else becomes `=<name>`.
 */
export function insertName(
  text: string,
  label: string,
  from = text.length,
  to = from,
): { text: string; caret: number } {
  const whole = { text: `=${label}`, caret: label.length + 1 };
  const rest = text.slice(0, from) + text.slice(to);
  if (!rest.trim().startsWith('=')) return whole;
  const at = Math.max(rest.indexOf('=') + 1, from);
  const before = rest.slice(0, at);
  const after = rest.slice(at);
  const open = /(?:=|[-+*/^(,;<>])\s*$/.test(before);
  if (!open && after.trim() === '') return whole;
  const gap = /[-+*/<>]$/.test(before) ? ' ' : '';
  const next = `${before}${gap}${label}`;
  return { text: next + after, caret: next.length };
}

// ── pieces ──────────────────────────────────────────────────────────────────────────────────────────

/** A piece as the sheet shows it. */
export type Row =
  | { type: 'shape'; piece: PartPrimitive; shape: Shape; values: Values }
  | { type: 'outline'; piece: PartPrimitive; outline: Outline }
  | { type: 'part'; piece: PartPiece }
  /** A piece of an older part that no shape describes: its numbers under their stored names. */
  | { type: 'other'; piece: PartPrimitive; values: Values };

export function rowsOf(part: Part): Row[] {
  return [
    ...part.primitives.map((piece): Row => {
      if (piece.shape !== OUTLINE) {
        const s = shapeOf(piece);
        if (s) return { type: 'shape', piece, ...s };
      }
      const outline = readOutline(piece);
      if (outline) return { type: 'outline', piece, outline };
      const values = Object.fromEntries(
        Object.entries(piece.params).filter((e): e is [string, FieldValue] => !Array.isArray(e[1])),
      );
      return { type: 'other', piece, values };
    }),
    ...(part.parts ?? []).map((piece): Row => ({ type: 'part', piece })),
  ];
}

const nextId = (part: Part, stem: string): string => {
  const ids = new Set([...part.primitives.map((p) => p.id), ...(part.parts ?? []).map((p) => p.id)]);
  for (let i = 1; ; i++) if (!ids.has(`${stem}${i}`)) return `${stem}${i}`;
};

/** A length in mm as a round size of the part's units: 10 mm → 3/8 in, 1000 mm → 40 in. */
export function roundSize(mm: number, part: Pick<Part, 'lengthUnit'>): number {
  if (part.lengthUnit !== 'in') return mm;
  const inches = mm / 25.4;
  const step = inches < 1 ? 1 / 16 : inches < 10 ? 1 / 4 : 1;
  return Math.max(step, Math.round(inches / step) * step) * 25.4;
}

/** An expression `Shell_ID*k - n` or, for equipment without a shell, the number for a 1000 mm one. */
function startValue(start: Start | undefined, field: Field, part: Part, bindings: BindingValues): FieldValue {
  if (start === undefined) return field.options?.[0]?.value ?? 0;
  if (typeof start !== 'object')
    return typeof start === 'number' && field.unit === 'length' ? roundSize(start, part) : start;
  const less = start.less ? roundSize(start.less, part) : 0;
  if (bindings['shell.ID'] === undefined && !part.inputs.some((i) => i.name === 'Shell_ID'))
    return roundSize(1000 * start.shell, part) - less;
  const base =
    start.shell === 1
      ? 'Shell_ID'
      : start.shell > 1
        ? `${start.shell}*Shell_ID`
        : `Shell_ID/${1 / start.shell}`;
  return less ? `${base} - ${numberText(less, 'length', unitsOf(part))}` : base;
}

/** A new piece of `shape` with starting sizes that already draw and weigh. */
export function startPiece(
  part: Part,
  shapeKey: string,
  bindings: BindingValues,
  section: string,
): PartPrimitive {
  const id = nextId(part, shapeKey.replace(/-/g, '_'));
  const note = t(`customPart.shape.${shapeKey}` as StringKey);
  const shape = shapeByKey(shapeKey);
  if (!shape) {
    const at = (x: number, y: number) => [roundSize(x, part), y === 0 ? 0 : roundSize(y, part)] as const;
    const outline: Outline = {
      use: 'plate',
      points: [[0, 0], at(300, 0), at(300, 100), at(100, 200), [0, roundSize(200, part)]],
      size: roundSize(10, part),
    };
    return { id, shape: OUTLINE, note, ...buildOutline(outline), qty: 1 };
  }
  const values = Object.fromEntries(
    shape.fields
      .filter((f) => !f.optional)
      .map((f) => [f.key, f.unit === 'section' ? section : startValue(f.start, f, part, bindings)]),
  );
  return { id, shape: shape.key, note, ...shape.build(values), qty: 1 };
}

export const settle = (part: Part, bindings: BindingValues): Part => withVesselInputs(part, bindings);

export function addPiece(part: Part, piece: PartPrimitive, bindings: BindingValues): Part {
  return settle({ ...part, primitives: [...part.primitives, piece] }, bindings);
}

export function addPart(part: Part, inner: Part): Part {
  const piece: PartPiece = { id: nextId(part, 'part'), qty: 1, note: inner.name, part: inner };
  return { ...part, parts: [...(part.parts ?? []), piece] };
}

export function replacePiece(part: Part, id: string, next: PartPrimitive, bindings: BindingValues): Part {
  return settle({ ...part, primitives: part.primitives.map((p) => (p.id === id ? next : p)) }, bindings);
}

export function replaceInner(part: Part, id: string, next: PartPiece, bindings: BindingValues): Part {
  return settle({ ...part, parts: (part.parts ?? []).map((p) => (p.id === id ? next : p)) }, bindings);
}

export function removePiece(part: Part, id: string, bindings: BindingValues): Part {
  const { parts, ...rest } = part;
  const inner = (parts ?? []).filter((p) => p.id !== id);
  return settle(
    {
      ...rest,
      primitives: part.primitives.filter((p) => p.id !== id),
      ...(inner.length > 0 ? { parts: inner } : {}),
    },
    bindings,
  );
}

const insertAfter = <T>(list: readonly T[], at: number, item: T): T[] => [
  ...list.slice(0, at + 1),
  item,
  ...list.slice(at + 1),
];

/** A copy of the piece right after it. */
export function duplicatePiece(part: Part, id: string): Part {
  const at = part.primitives.findIndex((p) => p.id === id);
  if (at >= 0) {
    const p = part.primitives[at]!;
    const copy = { ...p, id: nextId(part, p.id.replace(/\d+$/, '')) };
    return { ...part, primitives: insertAfter(part.primitives, at, copy) };
  }
  const list = part.parts ?? [];
  const i = list.findIndex((p) => p.id === id);
  if (i < 0) return part;
  return { ...part, parts: insertAfter(list, i, { ...list[i]!, id: nextId(part, 'part') }) };
}

/** One size of a shape piece changed, whatever else was typed since the box was drawn. */
export function setPieceSize(
  part: Part,
  id: string,
  key: string,
  value: FieldValue,
  bindings: BindingValues,
): Part {
  const piece = part.primitives.find((p) => p.id === id);
  const row = piece && rowsOf({ ...part, primitives: [piece], parts: [] })[0];
  return row?.type === 'shape' ? replacePiece(part, id, withSize(row, key, value), bindings) : part;
}

type PieceChange = Partial<Pick<PartPrimitive, 'qty' | 'note' | 'materialSpecId' | 'form'>>;

/** Quantity, name or material of any piece; `undefined` takes the entry away. */
export function setPiece(part: Part, id: string, change: PieceChange, bindings: BindingValues): Part {
  const patched = <T extends { id: string }>(p: T): T => {
    const next: Record<string, unknown> = { ...p, ...change };
    for (const k of Object.keys(change)) if (next[k] === undefined) delete next[k];
    return next as T;
  };
  const piece = part.primitives.find((p) => p.id === id);
  if (piece) return replacePiece(part, id, patched(piece), bindings);
  const inner = part.parts?.find((p) => p.id === id);
  return inner ? replaceInner(part, id, patched(inner), bindings) : part;
}

/** A size of a part inside this one; `undefined` goes back to that part's own size. */
export function setInnerSize(
  part: Part,
  id: string,
  name: string,
  value: FieldValue | undefined,
  bindings: BindingValues,
): Part {
  const piece = part.parts?.find((p) => p.id === id);
  if (!piece) return part;
  const { inputValues, ...rest } = piece;
  const values = { ...inputValues };
  if (value === undefined) delete values[name];
  else values[name] = value;
  return replaceInner(
    part,
    id,
    Object.keys(values).length > 0 ? { ...rest, inputValues: values } : rest,
    bindings,
  );
}

/** Swaps the copy of a part inside this one for `newer`, keeping the sizes both have. */
export function withNewer(part: Part, id: string, newer: Part, bindings: BindingValues): Part {
  const piece = part.parts?.find((p) => p.id === id);
  if (!piece) return part;
  const { inputValues, ...rest } = piece;
  const kept = Object.entries(inputValues ?? {}).filter(([k]) => newer.inputs.some((i) => i.name === k));
  return replaceInner(
    part,
    id,
    { ...rest, part: newer, ...(kept.length > 0 ? { inputValues: Object.fromEntries(kept) } : {}) },
    bindings,
  );
}

/** Own outline: its use, corners or size changed. */
export function setOutline(
  part: Part,
  id: string,
  change: (o: Outline) => Outline,
  bindings: BindingValues,
): Part {
  const piece = part.primitives.find((p) => p.id === id);
  const outline = piece && readOutline(piece);
  if (!piece || !outline) return part;
  return replacePiece(part, id, { ...piece, shape: OUTLINE, ...buildOutline(change(outline)) }, bindings);
}

/** What a size of a part is, as the unit of its box. */
export const unitOfInput = (i: Pick<PartInput, 'unit'>): FieldUnit =>
  i.unit === 'mm' ? 'length' : i.unit === 'none' ? 'count' : i.unit;

/** A shape piece with one size changed. */
export function withSize(
  row: Extract<Row, { type: 'shape' }>,
  key: string,
  value: FieldValue,
): PartPrimitive {
  return {
    ...row.piece,
    shape: row.shape.key,
    ...row.shape.build({ ...row.values, [key]: value }),
  };
}

// ── own sizes ───────────────────────────────────────────────────────────────────────────────────────

export function addSize(
  part: Part,
  label: string,
  unit: PartInput['unit'],
  value: FieldValue,
  bindings: BindingValues,
): Part {
  const shown = label.trim().replace(/\s+/g, ' ');
  const name = identifierFor(part, shown);
  return setSize(
    { ...part, inputs: [...part.inputs, { name, label: shown, unit, default: 0 }] },
    name,
    value,
    bindings,
  );
}

/** A size set to a number, or to a formula over the others (its last number is kept for want of a better one). */
export function setSize(part: Part, name: string, value: FieldValue, bindings: BindingValues): Part {
  return settle(
    {
      ...part,
      inputs: part.inputs.map((i) => {
        if (i.name !== name) return i;
        if (typeof value === 'string') return { ...i, formula: value };
        const { formula: _drop, ...rest } = i;
        return { ...rest, default: value };
      }),
    },
    bindings,
  );
}

export const renameSize = (part: Part, name: string, label: string): Part => ({
  ...part,
  inputs: part.inputs.map((i) => (i.name === name ? { ...i, label: label.trim().replace(/\s+/g, ' ') } : i)),
});

/** What uses the size `name`: the pieces and sizes whose formula has it, and a table that is picked by it or gives it. */
export function usersOf(part: Part, name: string): string[] {
  const uses = (v: unknown) => new RegExp(`\\b${name}\\b`).test(JSON.stringify(v) ?? '');
  return [
    ...part.primitives.filter((p) => uses([p.params, p.qty])).map((p) => p.note ?? p.id),
    ...(part.parts ?? []).filter((p) => uses([p.inputValues, p.qty])).map((p) => p.note ?? p.part.name),
    ...part.inputs.filter((i) => i.name !== name && uses(i.formula)).map(labelOf),
    ...((part.tables ?? []).some((x) => x.keyInput === name || x.rows.some((r) => name in r.values))
      ? [t('customPart.sizeUsersTable')]
      : []),
  ];
}

export function removeSize(part: Part, name: string, bindings: BindingValues): Part {
  return settle({ ...part, inputs: part.inputs.filter((i) => i.name !== name) }, bindings);
}

/** Whether the kernel would refuse the part, e.g. two sizes whose formulas need each other. */
export function problemOf(part: Part): string | undefined {
  const r = parsePart(part);
  if (r.ok) return undefined;
  const d = r.diagnostics.find((x) => x.severity === 'error');
  return d?.code === 'part.formula-cycle' ? t('customPart.error.cycle') : (d?.message ?? '');
}

/** Every part inside `part`, however deep. */
export function innerIds(part: Part): Set<string> {
  const out = new Set<string>();
  const walk = (p: Part) => {
    for (const x of p.parts ?? []) {
      out.add(x.part.id);
      walk(x.part);
    }
  };
  walk(part);
  return out;
}
