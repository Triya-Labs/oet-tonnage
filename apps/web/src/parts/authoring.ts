// Part authoring model (PRD §12.6, ADR-0050). The draft IS a kernel `Part` (rows are the model's own primitives
// and inputs, as on the tab tables, ADR-0032): these helpers create and edit it, and turn the kernel's compile
// issues into cell messages. Weights come only from the kernel (`evaluatePart`); nothing here weighs anything.
import {
  BINDINGS,
  display,
  isReservedExprName,
  unitLabel,
  type Binding,
  type MaterialSpec,
  type ParamValue,
  type Part,
  type PartInput,
  type PartIssue,
  type PartPrimitive,
  type PrimitiveKind,
  type PrimitiveResult,
  type ResolvedPartInput,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import {
  computedColumn,
  selectColumn,
  textColumn,
  type Column,
  type ParseResult,
  type SelectOption,
} from '../components/table';
import { tf } from '../components/table/text';
import { AUTHORING_KINDS, isLabelParam, isPointParam, kindSpec, paramSpec, startParams } from './kinds';

export type PrimitiveRow = PartPrimitive;

// ── new parts and primitives ─────────────────────────────────────────────────────────────────────────

/** `base`, or `base-2`, `base-3`… whichever is not in `taken`. */
export function uniqueId(base: string, taken: readonly string[]): string {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  for (let i = 2; ; i++) if (!set.has(`${base}-${i}`)) return `${base}-${i}`;
}

const ID_STEMS: Partial<Record<PrimitiveKind, string>> = {
  'plate-rect': 'plate',
  'plate-circle': 'disc',
  'plate-polygon': 'polygon',
  annulus: 'ring',
  'sphere-zone': 'zone',
  torus: 'coil',
};

/** `<kind><n>` with the first n not used (`cylinder2`), ids readable in the basis (`cylinder2.L = …`). */
export function nextPrimitiveId(kind: PrimitiveKind, taken: readonly { id: string }[]): string {
  const stem = ID_STEMS[kind] ?? kind;
  const ids = new Set(taken.map((p) => p.id));
  for (let i = 1; ; i++) if (!ids.has(`${stem}${i}`)) return `${stem}${i}`;
}

export function newPrimitive(kind: PrimitiveKind, taken: readonly { id: string }[]): PartPrimitive {
  return { id: nextPrimitiveId(kind, taken), kind, params: startParams(kind), qty: 1 };
}

/** Tag that offers a part in the Attachments tab (project parts are offered anyway, ADR-0042). */
export const ATTACHMENT_TAG = 'attachment';

/**
 * A new project part: "New part", one 200 × 100 × 10 plate, no inputs, tagged as an attachment. Product default
 * (ADR-0050): a part needs at least one primitive to show anything, and a plate is the most common.
 */
export function newPart(takenIds: readonly string[]): Part {
  return {
    id: uniqueId('custom.new-part', takenIds),
    name: t('parts.newName'),
    version: '1.0.0',
    scope: 'project',
    inputs: [],
    primitives: [newPrimitive('plate-rect', [])],
    category: 'welded-external',
    tags: [ATTACHMENT_TAG],
  };
}

/** `1.2.3` → `1.2.4` (a pre-release is dropped: `2.0.0-rc.1` → `2.0.1`); not semver → `1.0.0`. */
export function bumpPatch(version: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) return '1.0.0';
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

// ── params text: `w=0.3*D; h=450; t=max(t_shell, 8)` ────────────────────────────────────────────────────

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const ENTRY = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.*?)\s*$/s;

function scalarText(v: ParamValue): string {
  return String(v);
}

/** Scalar params as `name=value` in the kind's order (others after), point lists as `name: n points`. */
export function formatParams(p: PartPrimitive): string {
  const order = kindSpec(p.kind).params.map((s) => s.name);
  const names = Object.keys(p.params).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
  });
  return names
    .map((name) => {
      const v = p.params[name]!;
      if (Array.isArray(v)) return tf('parts.params.points', { name, n: v.length });
      return `${name}=${scalarText(v)}`;
    })
    .join('; ');
}

export type ParseParamsResult =
  { ok: true; params: Record<string, ParamValue> } | { ok: false; message: string };

/**
 * `name=value; …` → scalar params. A plain number is stored as a number; a label param (`schedule`, `nps`,
 * `basis`, `designation`) as text; anything else is an expression for the kernel to check. Point lists are
 * edited in the inspector, never here.
 */
export function parseParams(text: string, kind: PrimitiveKind): ParseParamsResult {
  const params: Record<string, ParamValue> = {};
  for (const raw of text.split(';')) {
    if (raw.trim() === '') continue;
    // `profile: 4 points` is the summary of a point list (kept as is, edited in the inspector).
    const summary = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(raw);
    if (summary && isPointParam(kind, summary[1]!)) continue;
    const m = ENTRY.exec(raw);
    if (!m) return { ok: false, message: tf('parts.error.paramEntry', { text: raw.trim() }) };
    const name = m[1]!;
    const value = m[2]!;
    if (value === '') return { ok: false, message: tf('parts.error.paramEmpty', { name }) };
    if (Object.hasOwn(params, name)) return { ok: false, message: tf('parts.error.paramTwice', { name }) };
    if (isPointParam(kind, name)) return { ok: false, message: tf('parts.error.pointsInCell', { name }) };
    params[name] = !isLabelParam(kind, name) && NUMBER.test(value) ? Number(value) : value;
  }
  return { ok: true, params };
}

/** Replace the scalar params, keeping the point lists. */
export function withParamsText(
  p: PartPrimitive,
  scalars: Readonly<Record<string, ParamValue>>,
): PartPrimitive {
  const params: Record<string, ParamValue> = {};
  for (const [k, v] of Object.entries(p.params)) if (Array.isArray(v)) params[k] = v;
  return { ...p, params: { ...params, ...scalars } };
}

/** Problems a primitive's params have whatever their values: a param the kind does not take, a missing one. */
export function paramShapeProblem(p: PartPrimitive): string | undefined {
  for (const name of Object.keys(p.params)) {
    if (!paramSpec(p.kind, name)) return tf('parts.error.paramUnknown', { kind: p.kind, name });
  }
  const missing = kindSpec(p.kind)
    .params.filter((s) => s.required && p.params[s.name] === undefined)
    .map((s) => s.name);
  if (missing.length) return tf('parts.error.paramMissing', { kind: p.kind, names: missing.join(', ') });
  return undefined;
}

/** Same primitive with another kind: params the new kind takes are kept, its missing required ones filled. */
export function withKind(p: PartPrimitive, kind: PrimitiveKind): PartPrimitive {
  if (p.kind === kind) return p;
  const start = startParams(kind);
  const params: Record<string, ParamValue> = {};
  for (const sp of kindSpec(kind).params) {
    const own = p.params[sp.name];
    if (own !== undefined && Array.isArray(own) === (sp.unit === 'points')) params[sp.name] = own;
  }
  // The starting set fills what is missing (an alternative such as cone h | halfAngle may then be doubled;
  // the kernel's precedence decides, KERNEL §1).
  for (const [k, v] of Object.entries(start)) if (params[k] === undefined) params[k] = v;
  const { form: _form, ...rest } = p;
  return { ...rest, kind, params };
}

// ── inputs ───────────────────────────────────────────────────────────────────────────────────────────

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Whole-word replace of an identifier in an expression (`D` in `D/2 + DD` → only the first). */
function renameIn(text: string, from: string, to: string): string {
  return text.replace(new RegExp(`(?<![A-Za-z0-9_])${from}(?![A-Za-z0-9_])`, 'g'), to);
}

/**
 * Rename an input and every reference to it: expression params, point coordinates, qty expressions and lookup
 * table keys/values. Label params (`designation`, `schedule`, `basis`) are text, not references, and stay.
 */
export function renameInput(part: Part, from: string, to: string): Part {
  if (from === to) return part;
  const expr = (v: ParamValue, kind: PrimitiveKind, name: string): ParamValue => {
    if (Array.isArray(v))
      return v.map(([a, b]) => [
        typeof a === 'string' ? renameIn(a, from, to) : a,
        typeof b === 'string' ? renameIn(b, from, to) : b,
      ]) as ParamValue;
    if (typeof v !== 'string' || (isLabelParam(kind, name) && name !== 'nps')) return v;
    return renameIn(v, from, to);
  };
  return {
    ...part,
    inputs: part.inputs.map((i) => (i.name === from ? { ...i, name: to } : i)),
    primitives: part.primitives.map((p) => {
      const params: Record<string, ParamValue> = {};
      for (const [k, v] of Object.entries(p.params)) params[k] = expr(v, p.kind, k);
      return { ...p, params, qty: typeof p.qty === 'string' ? renameIn(p.qty, from, to) : p.qty };
    }),
    ...(part.tables && {
      tables: part.tables.map((tb) => ({
        ...tb,
        keyInput: tb.keyInput === from ? to : tb.keyInput,
        rows: tb.rows.map((r) => ({
          ...r,
          values: Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k === from ? to : k, v])),
        })),
      })),
    }),
  };
}

/** Equipment properties the part's inputs bind to, once each, in input order (the test harness fields). */
export function usedBindings(part: Part): Binding[] {
  const out: Binding[] = [];
  for (const i of part.inputs) if (i.binding && !out.includes(i.binding)) out.push(i.binding);
  return out;
}

export const INPUT_UNITS: readonly PartInput['unit'][] = ['mm', 'kg', 'count', 'deg', 'none'];

/** A new input `x1`, `x2`… of 0 mm. */
export function newInput(taken: readonly PartInput[]): PartInput {
  const names = new Set(taken.map((i) => i.name));
  let i = 1;
  while (names.has(`x${i}`)) i++;
  return { name: `x${i}`, unit: 'mm', default: 0 };
}

function inputNameProblem(name: string, rows: readonly PartInput[]): string | undefined {
  if (!IDENT.test(name)) return t('parts.error.inputName');
  if (isReservedExprName(name)) return tf('parts.error.inputReserved', { name });
  if (rows.filter((r) => r.name === name).length > 1) return t('parts.error.inputTwice');
  return undefined;
}

const plainNumber = (text: string): ParseResult => {
  const s = text.trim().replace(/[, \u00a0]/g, '');
  if (s === '') return { ok: true, value: null };
  if (!NUMBER.test(s)) return { ok: false, message: tf('parts.error.number', { text: text.trim() }) };
  return { ok: true, value: Number(s) };
};

const sourceLabel = (r: ResolvedPartInput): string => t(`parts.source.${r.source}` as StringKey);

export function inputColumns(o: {
  /** Inputs as the test harness resolved them, for the value column. */
  evaluation: readonly ResolvedPartInput[] | undefined;
}): Column<PartInput>[] {
  const resolved = (row: PartInput) => o.evaluation?.find((r) => r.name === row.name);
  const unitOptions: SelectOption[] = INPUT_UNITS.map((u) => ({
    value: u,
    label: t(`parts.unit.${u}` as StringKey),
  }));
  const bindingOptions: SelectOption[] = [
    { value: '', label: t('parts.binding.none') },
    ...BINDINGS.map((b) => ({ value: b, label: b, aliases: [t(`parts.binding.${b}` as StringKey)] })),
  ];
  return [
    textColumn<PartInput>({
      id: 'name',
      field: 'name',
      header: t('parts.input.name'),
      description: t('parts.input.nameDescription'),
      width: 120,
      required: true,
      validate: (v, _row, rows) => (typeof v === 'string' ? inputNameProblem(v, rows) : undefined),
    }),
    selectColumn<PartInput>({
      id: 'unit',
      field: 'unit',
      header: t('parts.input.unit'),
      description: t('parts.input.unitDescription'),
      width: 84,
      options: unitOptions,
      required: true,
    }),
    {
      id: 'default',
      header: t('parts.input.default'),
      description: t('parts.input.defaultDescription'),
      kind: 'number',
      width: 96,
      get: (row) => row.default,
      set: (row, value) => ({ ...row, default: typeof value === 'number' ? value : 0 }),
      parse: plainNumber,
      validate: (v) => (v === null ? t('table.error.required') : undefined),
    },
    {
      ...selectColumn<PartInput>({
        id: 'binding',
        field: 'binding',
        header: t('parts.input.binding'),
        description: t('parts.input.bindingDescription'),
        width: 168,
        options: bindingOptions,
      }),
      get: (row) => row.binding ?? '',
      set: (row, value) => {
        if (typeof value === 'string' && value !== '') return { ...row, binding: value as Binding };
        const { binding: _drop, ...rest } = row;
        return rest;
      },
    },
    computedColumn<PartInput>({
      id: 'value',
      header: t('parts.input.value'),
      description: t('parts.input.valueDescription'),
      width: 132,
      get: (row) => resolved(row)?.value ?? null,
      format: (v, row) => {
        const r = resolved(row);
        return typeof v === 'number' && r ? `${v} · ${sourceLabel(r)}` : '—';
      },
      basis: (row) => {
        const r = resolved(row);
        if (!r) return undefined;
        if (r.table)
          return tf('parts.source.tableBasis', {
            table: r.table.name,
            key: r.table.keyInput,
            row: r.table.rowKey,
          });
        return r.binding && r.source === 'binding' ? r.binding : sourceLabel(r);
      },
    }),
  ];
}

/**
 * Part weights are shown to 0.01 kg (lb) in the editor: a part is often a few kilograms, and the project's item
 * rounding (1 kg) would hide the change an edit makes (ADR-0050).
 */
export const PART_MASS_ROUNDING: RoundingTable = { itemMass: { metric: 0.01, imperial: 0.01 } };

export function formatPartMass(kg: number, unitSystem: UnitSystem): string {
  return display(kg, 'itemMass', unitSystem, { rounding: PART_MASS_ROUNDING }).text;
}

// ── primitives ───────────────────────────────────────────────────────────────────────────────────────

export type PrimitiveField = 'id' | 'params' | 'qty';

/** Kernel compile issues by row: primitive → field → message; input → message; the rest as text. */
export interface CellIssues {
  primitives: ReadonlyMap<PartPrimitive, ReadonlyMap<PrimitiveField, string>>;
  inputs: ReadonlyMap<PartInput, string>;
  other: readonly string[];
}

/** `Part "Saddle", web.w: Unknown name "DD"` → `web.w: Unknown name "DD"` (the screen already names the part). */
export function stripPartName(message: string, part: Pick<Part, 'name'>): string {
  const prefix = `Part "${part.name}", `;
  const prefix2 = `Part "${part.name}": `;
  if (message.startsWith(prefix)) return message.slice(prefix.length);
  if (message.startsWith(prefix2)) return message.slice(prefix2.length);
  return message;
}

export function issuesByCell(issues: readonly PartIssue[], part: Part): CellIssues {
  const primitives = new Map<PartPrimitive, Map<PrimitiveField, string>>();
  const inputs = new Map<PartInput, string>();
  const other: string[] = [];
  for (const issue of issues) {
    const msg = stripPartName(issue.message, part);
    const pm = /^primitives\.(\d+)\.(params|qty|id)\b/.exec(issue.path);
    const im = /^inputs\.(\d+)\./.exec(issue.path);
    if (pm) {
      const row = part.primitives[Number(pm[1])];
      if (!row) continue;
      const byField = primitives.get(row) ?? new Map<PrimitiveField, string>();
      const field = pm[2] as PrimitiveField;
      if (!byField.has(field)) byField.set(field, msg);
      primitives.set(row, byField);
    } else if (im) {
      const row = part.inputs[Number(im[1])];
      if (row && !inputs.has(row)) inputs.set(row, msg);
    } else other.push(msg);
  }
  return { primitives, inputs, other };
}

const PRIMITIVE_ID = /^[^\s:]+$/;

export function primitiveColumns(o: {
  part: Part;
  issues: CellIssues;
  /** Material specs offered (every form); empty → the form default is used. */
  specs: readonly MaterialSpec[];
  /** Kernel results of the test harness, by primitive row. */
  weights: ReadonlyMap<PartPrimitive, PrimitiveResult> | undefined;
  unitSystem?: UnitSystem;
}): Column<PrimitiveRow>[] {
  const unitSystem = o.unitSystem ?? 'metric';
  const issue = (row: PrimitiveRow, field: PrimitiveField) => o.issues.primitives.get(row)?.get(field);
  const kindOptions: SelectOption[] = AUTHORING_KINDS.map((k) => ({
    value: k,
    label: t(`parts.kind.${k}` as StringKey),
    aliases: [k],
  }));
  const specOptions: SelectOption[] = o.specs.map((s) => ({
    value: s.id,
    label: s.name,
    aliases: [...s.aliases],
  }));
  return [
    textColumn<PrimitiveRow>({
      id: 'id',
      field: 'id',
      header: t('parts.prim.id'),
      description: t('parts.prim.idDescription'),
      width: 96,
      required: true,
      validate: (v, row, rows) => {
        if (typeof v !== 'string') return undefined;
        if (!PRIMITIVE_ID.test(v)) return t('parts.error.primitiveId');
        if (rows.filter((r) => r.id === v).length > 1) return t('parts.error.primitiveTwice');
        return issue(row, 'id');
      },
    }),
    {
      ...selectColumn<PrimitiveRow>({
        id: 'kind',
        field: 'kind',
        header: t('parts.prim.kind'),
        description: t('parts.prim.kindDescription'),
        width: 132,
        options: kindOptions,
        required: true,
      }),
      set: (row, value) => (typeof value === 'string' ? withKind(row, value as PrimitiveKind) : row),
    },
    {
      id: 'qty',
      header: t('parts.prim.qty'),
      description: t('parts.prim.qtyDescription'),
      kind: 'text',
      align: 'end',
      width: 72,
      get: (row) => row.qty,
      set: (row, value) => ({
        ...row,
        qty: typeof value === 'number' || typeof value === 'string' ? value : 1,
      }),
      parse: (text) => {
        const s = text.trim();
        if (s === '') return { ok: true, value: null };
        return { ok: true, value: NUMBER.test(s) ? Number(s) : s };
      },
      validate: (v, row) => (v === null || v === '' ? t('table.error.required') : issue(row, 'qty')),
    },
    {
      id: 'params',
      header: t('parts.prim.params'),
      description: t('parts.prim.paramsDescription'),
      kind: 'text',
      width: 320,
      get: (row) => formatParams(row),
      format: (_v, row) => formatParams(row),
      parse: (text, row) => {
        const parsed = parseParams(text, row.kind);
        return parsed.ok ? { ok: true, value: JSON.stringify(parsed.params) } : parsed;
      },
      set: (row, value) => {
        if (typeof value !== 'string') return withParamsText(row, {});
        try {
          return withParamsText(row, JSON.parse(value) as Record<string, ParamValue>);
        } catch {
          const parsed = parseParams(value, row.kind);
          return parsed.ok ? withParamsText(row, parsed.params) : row;
        }
      },
      validate: (_v, row) => paramShapeProblem(row) ?? issue(row, 'params'),
    },
    {
      ...selectColumn<PrimitiveRow>({
        id: 'material',
        field: 'materialSpecId',
        header: t('parts.prim.material'),
        description: t('parts.prim.materialDescription'),
        width: 160,
        options: specOptions,
      }),
      format: (value) =>
        typeof value === 'string' && value !== ''
          ? (specOptions.find((s) => s.value === value)?.label ?? value)
          : t('parts.prim.formDefault'),
      set: (row, value) => {
        if (typeof value === 'string' && value !== '') return { ...row, materialSpecId: value };
        const { materialSpecId: _drop, ...rest } = row;
        return rest;
      },
    },
    textColumn<PrimitiveRow>({
      id: 'note',
      field: 'note',
      header: t('parts.prim.note'),
      description: t('parts.prim.noteDescription'),
      width: 140,
    }),
    computedColumn<PrimitiveRow>({
      id: 'weight',
      header: t('parts.prim.weight'),
      unit: unitLabel('itemMass', unitSystem),
      description: t('parts.prim.weightDescription'),
      width: 96,
      get: (row) => o.weights?.get(row)?.finishedKg ?? null,
      format: (v) => (typeof v === 'number' ? formatPartMass(v, unitSystem) : '—'),
      basis: (row) => o.weights?.get(row)?.basis,
    }),
  ];
}

/** Text of a scalar param for an inspector field (`''` when absent). */
export function paramFieldText(p: PartPrimitive, name: string): string {
  const v = p.params[name];
  return v === undefined || Array.isArray(v) ? '' : scalarText(v);
}

/** Set (or clear with empty text) one scalar param from an inspector field. */
export function withParamField(p: PartPrimitive, name: string, text: string): PartPrimitive {
  const s = text.trim();
  const params = { ...p.params };
  if (s === '') delete params[name];
  else params[name] = !isLabelParam(p.kind, name) && NUMBER.test(s) ? Number(s) : s;
  return { ...p, params };
}

/** Point list as editable text, one `x, y` per line. */
export function pointsText(p: PartPrimitive, name: string): string {
  const v = p.params[name];
  if (!Array.isArray(v)) return '';
  return v.map(([a, b]) => `${a}, ${b}`).join('\n');
}

/** Split `a, b` at the top-level comma (commas inside `max(a, b)` belong to the expression). */
function splitPair(line: string): [string, string] | undefined {
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      const a = line.slice(0, i).trim();
      const b = line.slice(i + 1).trim();
      return a && b ? [a, b] : undefined;
    }
  }
  return undefined;
}

/** One `x, y` per line (numbers or expressions) → points; blank lines skipped. */
export function parsePoints(
  text: string,
): { ok: true; points: [number | string, number | string][] } | { ok: false; message: string } {
  const points: [number | string, number | string][] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (line === '') continue;
    const pair = splitPair(line);
    if (!pair) return { ok: false, message: tf('parts.error.point', { line: i + 1 }) };
    points.push(pair.map((s) => (NUMBER.test(s) ? Number(s) : s)) as [number | string, number | string]);
  }
  return { ok: true, points };
}

export function withPoints(
  p: PartPrimitive,
  name: string,
  points: [number | string, number | string][],
): PartPrimitive {
  return { ...p, params: { ...p.params, [name]: points } };
}
