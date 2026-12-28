// Part compilation and save-time validation (docs/KERNEL.md §15.1, PRD §12.2–12.3, ADR-0017).
// A part is compiled once (expressions parsed against its declared inputs, table wiring checked and ordered)
// and expanded many times. Problems are `PartIssue`s, never exceptions.
import type { z } from 'zod/v4';
import { isReservedExprName, type ExprDiagnostic, type Expression } from '../expr/ast';
import { parseExpression } from '../expr/parse';
import type { Diagnostic, ParamScalar } from '../model/lines';
import {
  PartSchema,
  type Binding,
  type LookupTable,
  type Part,
  type PartPiece,
  type SizeTable,
} from '../model/parts';

/**
 * Params read verbatim even when they are text (KERNEL §1.1): `basis` (ID/OD), `schedule`, `designation`, the
 * `shape` of a bar and the `type` of a head.
 * `nps` is a label too, except when its text is an expression over declared inputs (e.g. `NPS` bound to
 * `nozzle.NPS`), which is evaluated. A `designation` that is the name of one of the part's section inputs takes the
 * section chosen for it (ADR-0121).
 */
export const LABEL_PARAMS = ['basis', 'schedule', 'designation', 'shape', 'type'] as const;

export const PART_DIAGNOSTIC_CODES = [
  'part.invalid',
  'part.input-reserved',
  'part.primitive-duplicate-id',
  'part.table-duplicate-name',
  'part.table-key-unknown',
  'part.table-value-unknown',
  'part.table-conflict',
  'part.table-cycle',
  'part.pack-table-incompatible',
  'part.input-unknown',
  'part.section-name',
  'part.section-unknown',
  'part.formula-cycle',
  'part.formula-key',
  'part.nested-too-deep',
  'part.binding-missing',
  'part.table-below-range',
  'part.table-no-match',
  'part.table-value-missing',
  'part.duplicate',
  'part.not-found',
  'part.version-substituted',
  'pack.invalid',
  'pack.duplicate-part',
  'pack.duplicate-table',
] as const;
export type PartDiagnosticCode = (typeof PART_DIAGNOSTIC_CODES)[number];

/** A pack table that replaces a part's table of the same name (PRD §12.5). */
export interface PackTable {
  table: LookupTable;
  packId: string;
  packVersion: string;
}

/**
 * A problem in a part definition. `path` is relative to the part (`primitives.1.params.w`, `tables.0.keyInput`);
 * `primitiveId` + `param` are set for param problems so expansion can report them on the derived primitive.
 */
export interface PartIssue {
  severity: Diagnostic['severity'];
  code: string;
  message: string;
  path: string;
  primitiveId?: string;
  /** Param path inside the primitive: `w`, or `profile.1.0` for a point coordinate. */
  param?: string;
  /** Set (with `primitiveId`) for a problem in the primitive's `qty` expression (ADR-0024). */
  qty?: true;
}

/** A table as used by one part: its own, or a pack's replacement. */
export interface ActiveTable {
  table: LookupTable;
  /** Inputs this table drives (its value names that are inputs of the part). */
  drives: string[];
  /** Section inputs this table drives. */
  drivesSections: string[];
  /** Index in `part.tables`, for diagnostic paths. */
  index: number;
  pack?: { id: string; version: string };
  /** Own sizes applied to it (KERNEL §15.8). */
  own?: OwnSizes;
}

export type SizeLayer = 'library' | 'project';

/** Which values of a table are the engineer's own: all of them (`whole`), or the named ones per row key. */
export interface OwnSizes {
  whole?: SizeLayer;
  /** The table a whole one took the place of: it fills the sizes left blank there. */
  general?: LookupTable;
  /** Largest key the whole table is meant for. */
  upTo?: number;
  cells: ReadonlyMap<number, ReadonlyMap<string, SizeLayer>>;
}

/** The layer that typed value `name` in row `rowKey` of the table, or `undefined` for a built-in value. */
export function ownLayer(active: ActiveTable, rowKey: number, name: string): SizeLayer | 'pack' | undefined {
  return active.own?.cells.get(rowKey)?.get(name) ?? active.own?.whole ?? (active.pack ? 'pack' : undefined);
}

/** One param value to compute at expansion. `coord` is set for a point-list coordinate `[point, axis]`. */
export interface CompiledParam {
  param: string;
  coord?: [number, number];
  /** Basis label: `web.w`, `ring.profile[1][0]`. */
  label: string;
  /** Parsed expression; absent when the text did not parse (the issue is in `issues`). */
  expr?: Expression;
}

/** A part ready to expand. Build with `compilePart`; treat as immutable. */
export interface CompiledPart {
  readonly part: Part;
  /** Tables in dependency order (a table comes after any table that drives its key input). */
  readonly tables: readonly ActiveTable[];
  /** Per primitive (same order as `part.primitives`): params that are expressions. */
  readonly params: readonly (readonly CompiledParam[])[];
  /**
   * Per primitive: its `qty` when that is an expression (param `qty`, label `<id>.qty`), else undefined
   * (a numeric qty). Schema v2, ADR-0024.
   */
  readonly qty: readonly (CompiledParam | undefined)[];
  /** Inputs worked out by a formula, in dependency order (KERNEL §15.9). */
  readonly formulas: readonly CompiledFormula[];
  /** Parts used as pieces, in part order (KERNEL §15.9). */
  readonly pieces: readonly CompiledPiece[];
  readonly issues: readonly PartIssue[];
  /** Set by `withTypedFormulas`: the part without the typed formulas, for the values they replace. */
  readonly typedOver?: CompiledPart;
  /** The inputs with a typed formula and the unit those formulas are in. */
  readonly typed?: { inputs: ReadonlySet<string>; unit: Part['lengthUnit'] };
}

export interface CompiledFormula {
  /** The input it gives a value to. */
  input: string;
  expr: Expression;
}

/** A part used as a piece of another one, ready to expand. */
export interface CompiledPiece {
  readonly piece: PartPiece;
  /** Absent when parts are nested more than `MAX_PART_DEPTH` deep. */
  readonly compiled?: CompiledPart;
  /** Its `inputValues` that are expressions over the outer part's inputs. */
  readonly values: readonly CompiledParam[];
  readonly qty?: CompiledParam;
}

/** How deep parts may sit inside parts. */
export const MAX_PART_DEPTH = 6;

export interface CompileOptions {
  /** Pack tables by name; a same-named part table is replaced (PRD §12.5). */
  tables?: ReadonlyMap<string, PackTable> | undefined;
  /** The engineer's own sizes, applied in order over the part's or the pack's tables (KERNEL §15.8). */
  sizes?: readonly SizeLayerInput[] | undefined;
}

export interface SizeLayerInput {
  layer: SizeLayer;
  tables: readonly SizeTable[];
}

/** Whether a string param is an expression: not a label param, and for `nps` only when it names inputs. */
function classify(param: string, text: string, names: readonly string[]): 'label' | 'expr' {
  if ((LABEL_PARAMS as readonly string[]).includes(param)) return 'label';
  if (param !== 'nps') return 'expr';
  const parsed = parseExpression(text, { names });
  return parsed.ok && parsed.expr.identifiers.length > 0 ? 'expr' : 'label';
}

function exprIssue(
  d: ExprDiagnostic,
  part: Part,
  index: number,
  primitiveId: string,
  param: string,
  label: string,
): PartIssue {
  return {
    severity: 'error',
    code: d.code,
    message: `Part "${part.name}", ${label}: ${d.message}`,
    path: `primitives.${index}.params.${param}`,
    primitiveId,
    param,
  };
}

/** How basis lines and messages name a piece: a piece of the custom part sheet by its name, others by their id. */
const calledBy = (p: Part['primitives'][number], param: string): string =>
  p.shape !== undefined && p.note !== undefined ? `${p.note}: ${param}` : `${p.id}.${param}`;

/** A primitive's `qty` expression (ADR-0024), or undefined for a numeric qty. */
function compileQty(part: Part, issues: PartIssue[]): (CompiledParam | undefined)[] {
  const names = part.inputs.map((i) => i.name);
  return part.primitives.map((p, index) => {
    if (typeof p.qty !== 'string') return undefined;
    const label = calledBy(p, 'qty');
    const parsed = parseExpression(p.qty, { names });
    const entry: CompiledParam = { param: 'qty', label };
    if (parsed.ok) entry.expr = parsed.expr;
    else {
      issues.push(
        ...parsed.diagnostics.map((d): PartIssue => ({
          severity: 'error',
          code: d.code,
          message: `Part "${part.name}", ${label}: ${d.message}`,
          path: `primitives.${index}.qty`,
          primitiveId: p.id,
          qty: true,
        })),
      );
    }
    return entry;
  });
}

function compileParams(part: Part, issues: PartIssue[]): CompiledParam[][] {
  const names = part.inputs.map((i) => i.name);
  const seen = new Set<string>();
  return part.primitives.map((p, index) => {
    if (seen.has(p.id)) {
      issues.push({
        severity: 'error',
        code: 'part.primitive-duplicate-id',
        message: `Part "${part.name}": primitive id "${p.id}" is used twice.`,
        path: `primitives.${index}.id`,
      });
    }
    seen.add(p.id);
    const out: CompiledParam[] = [];
    const scalar = (text: ParamScalar, param: string, label: string, coord?: [number, number]): void => {
      if (typeof text !== 'string') return;
      if (!coord && classify(param, text, names) === 'label') return;
      const parsed = parseExpression(text, { names });
      const path = coord ? `${param}.${coord[0]}.${coord[1]}` : param;
      const entry: CompiledParam = { param, label, ...(coord ? { coord } : {}) };
      if (parsed.ok) entry.expr = parsed.expr;
      else issues.push(...parsed.diagnostics.map((d) => exprIssue(d, part, index, p.id, path, label)));
      out.push(entry);
    };
    for (const [param, value] of Object.entries(p.params)) {
      if (Array.isArray(value)) {
        value.forEach((pt, i) =>
          pt.forEach((c, axis) => scalar(c, param, `${calledBy(p, param)}[${i}][${axis}]`, [i, axis])),
        );
      } else {
        scalar(value, param, calledBy(p, param));
      }
    }
    return out;
  });
}

/** Applies one set of own sizes to a table (KERNEL §15.8). */
function withOwnSizes(
  table: LookupTable,
  before: OwnSizes | undefined,
  sizes: SizeTable,
  layer: SizeLayer,
): [LookupTable, OwnSizes] {
  if (sizes.whole) {
    // Another set of rows has its own limit, or none.
    const { upTo: _upTo, ...rest } = table;
    return [
      { ...rest, rows: sizes.rows },
      {
        whole: layer,
        general: before?.general ?? table,
        ...(sizes.upTo === undefined ? {} : { upTo: sizes.upTo }),
        cells: new Map(),
      },
    ];
  }
  const rows = new Map(table.rows.map((r) => [r.key, r]));
  const cells = new Map(before?.cells ?? []);
  for (const row of sizes.rows) {
    // A row that is no longer in the table keeps its place: the other values come from the row that served it.
    let base = rows.get(row.key);
    if (!base) for (const r of rows.values()) if (r.key < row.key && (!base || r.key > base.key)) base = r;
    rows.set(row.key, {
      key: row.key,
      values: { ...base?.values, ...row.values },
      ...(base?.sections || row.sections ? { sections: { ...base?.sections, ...row.sections } } : {}),
    });
    const names = new Map(cells.get(row.key) ?? []);
    for (const n of [...Object.keys(row.values), ...Object.keys(row.sections ?? {})]) names.set(n, layer);
    cells.set(row.key, names);
  }
  return [
    { ...table, rows: [...rows.values()].sort((a, b) => a.key - b.key) },
    { ...before, cells },
  ];
}

/** Parses the inputs' formulas and puts them in dependency order; a formula that needs itself is dropped. */
export function compileFormulas(part: Part, issues: PartIssue[]): CompiledFormula[] {
  const names = part.inputs.map((i) => i.name);
  const own = new Map<string, { expr: Expression; index: number }>();
  part.inputs.forEach((input, index) => {
    if (input.formula === undefined) return;
    const path = `inputs.${index}.formula`;
    const parsed = parseExpression(input.formula, { names });
    if (parsed.ok) own.set(input.name, { expr: parsed.expr, index });
    else
      for (const d of parsed.diagnostics)
        issues.push({
          severity: 'error',
          code: d.code,
          message: `Part "${part.name}", ${input.label ?? input.name}: ${d.message}`,
          path,
        });
    if ((part.tables ?? []).some((t) => t.keyInput === input.name))
      issues.push({
        severity: 'error',
        code: 'part.formula-key',
        message: `Part "${part.name}": a size table cannot be keyed on "${input.label ?? input.name}", which is a formula.`,
        path,
      });
  });
  const ordered: CompiledFormula[] = [];
  const state = new Map<string, 'visiting' | 'done' | 'cycle'>();
  const visit = (name: string): boolean => {
    const f = own.get(name);
    if (!f || state.get(name) === 'done') return true;
    if (state.has(name)) return false;
    state.set(name, 'visiting');
    const ok = f.expr.identifiers.map(visit).every(Boolean);
    state.set(name, ok ? 'done' : 'cycle');
    if (ok) ordered.push({ input: name, expr: f.expr });
    else {
      const input = part.inputs[f.index]!;
      issues.push({
        severity: 'error',
        code: 'part.formula-cycle',
        message: `Part "${part.name}": the formula of "${input.label ?? input.name}" depends on itself.`,
        path: `inputs.${f.index}.formula`,
      });
    }
    return ok;
  };
  for (const name of own.keys()) visit(name);
  return ordered;
}

/** Parses the sizes and quantities given to the parts inside this one, and compiles those parts. */
function compilePieces(
  part: Part,
  options: CompileOptions | undefined,
  depth: number,
  issues: PartIssue[],
): CompiledPiece[] {
  const names = part.inputs.map((i) => i.name);
  const seen = new Set(part.primitives.map((p) => p.id));
  return (part.parts ?? []).map((piece, index) => {
    const at = `parts.${index}`;
    const called = piece.note ?? piece.part.name;
    if (seen.has(piece.id))
      issues.push({
        severity: 'error',
        code: 'part.primitive-duplicate-id',
        message: `Part "${part.name}": piece id "${piece.id}" is used twice.`,
        path: `${at}.id`,
      });
    seen.add(piece.id);
    const compileText = (text: string, param: string, path: string): CompiledParam => {
      const label = piece.note === undefined ? `${piece.id}.${param}` : `${piece.note}: ${param}`;
      const parsed = parseExpression(text, { names });
      if (parsed.ok) return { param, label, expr: parsed.expr };
      for (const d of parsed.diagnostics)
        issues.push({
          severity: 'error',
          code: d.code,
          message: `Part "${part.name}", ${called}, ${param}: ${d.message}`,
          path,
        });
      return { param, label };
    };
    const values = Object.entries(piece.inputValues ?? {}).flatMap(([name, v]) =>
      typeof v === 'string' ? [compileText(v, name, `${at}.inputValues.${name}`)] : [],
    );
    const qty = typeof piece.qty === 'string' ? compileText(piece.qty, 'qty', `${at}.qty`) : undefined;
    let compiled: CompiledPart | undefined;
    if (depth >= MAX_PART_DEPTH)
      issues.push({
        severity: 'error',
        code: 'part.nested-too-deep',
        message: `Part "${part.name}": "${called}" is more than ${MAX_PART_DEPTH} parts deep and is left out.`,
        path: at,
      });
    else {
      compiled = compileAt(piece.part, options, depth + 1);
      for (const i of compiled.issues)
        issues.push({ severity: i.severity, code: i.code, message: i.message, path: `${at}.part.${i.path}` });
    }
    return { piece, values, ...(compiled ? { compiled } : {}), ...(qty ? { qty } : {}) };
  });
}

/**
 * The equipment properties a use of the part reads: its bound inputs that `inputValues` leaves alone, and those of
 * the parts inside it.
 */
export function bindingsRead(
  compiled: CompiledPart,
  inputValues?: Readonly<Record<string, unknown>>,
): Set<Binding> {
  const out = new Set<Binding>();
  for (const i of compiled.part.inputs)
    if (i.binding !== undefined && inputValues?.[i.name] === undefined) out.add(i.binding);
  for (const p of compiled.pieces)
    if (p.compiled) for (const b of bindingsRead(p.compiled, p.piece.inputValues)) out.add(b);
  return out;
}

/** Resolves pack replacements and checks each table's key and values against the part's inputs. */
function activeTables(part: Part, options: CompileOptions | undefined, issues: PartIssue[]): ActiveTable[] {
  const inputs = new Set(part.inputs.map((i) => i.name));
  const sections = new Set((part.sections ?? []).map((s) => s.name));
  const names = new Set<string>();
  const out: ActiveTable[] = [];
  (part.tables ?? []).forEach((own, index) => {
    if (names.has(own.name)) {
      issues.push({
        severity: 'error',
        code: 'part.table-duplicate-name',
        message: `Part "${part.name}": table "${own.name}" is defined twice.`,
        path: `tables.${index}.name`,
      });
      return;
    }
    names.add(own.name);
    let table = own;
    let pack: ActiveTable['pack'];
    const replacement = options?.tables?.get(own.name);
    if (replacement) {
      if (inputs.has(replacement.table.keyInput)) {
        table = replacement.table;
        pack = { id: replacement.packId, version: replacement.packVersion };
      } else {
        issues.push({
          severity: 'error',
          code: 'part.pack-table-incompatible',
          message:
            `Part "${part.name}": pack ${replacement.packId} table "${own.name}" is keyed on ` +
            `"${replacement.table.keyInput}", which is not an input of this part; the part's own table is used.`,
          path: `tables.${index}`,
        });
      }
    }
    let ownSizes: OwnSizes | undefined;
    for (const { layer, tables } of options?.sizes ?? [])
      for (const s of tables)
        if (s.table === own.name) [table, ownSizes] = withOwnSizes(table, ownSizes, s, layer);
    // A whole table of the engineer's own takes the place of a pack's.
    if (ownSizes?.whole) pack = undefined;
    if (!inputs.has(table.keyInput)) {
      issues.push({
        severity: 'error',
        code: 'part.table-key-unknown',
        message: `Part "${part.name}": table "${table.name}" is keyed on "${table.keyInput}", which is not an input.`,
        path: `tables.${index}.keyInput`,
      });
      return;
    }
    const drives: string[] = [];
    const unknown = new Set<string>();
    table.rows.forEach((row, r) => {
      for (const name of Object.keys(row.values)) {
        if (inputs.has(name)) {
          if (!drives.includes(name)) drives.push(name);
        } else if (!unknown.has(name)) {
          unknown.add(name);
          issues.push({
            severity: pack || ownSizes ? 'warning' : 'error',
            code: 'part.table-value-unknown',
            message: pack
              ? `Part "${part.name}": pack ${pack.id} table "${table.name}" value "${name}" is not an input of this part; ignored.`
              : `Part "${part.name}": table "${table.name}" value "${name}" is not an input (a table drives inputs).`,
            path: `tables.${index}.rows.${r}.values.${name}`,
          });
        }
      }
    });
    for (const row of ownSizes?.general?.rows ?? [])
      for (const name of Object.keys(row.values))
        if (inputs.has(name) && !drives.includes(name)) drives.push(name);
    const drivesSections: string[] = [];
    table.rows.forEach((row, r) => {
      for (const name of Object.keys(row.sections ?? {})) {
        if (sections.has(name)) {
          if (!drivesSections.includes(name)) drivesSections.push(name);
        } else if (!unknown.has(name)) {
          unknown.add(name);
          issues.push({
            severity: pack || ownSizes ? 'warning' : 'error',
            code: 'part.table-value-unknown',
            message: `Part "${part.name}": table "${table.name}" section "${name}" is not a section of this part.`,
            path: `tables.${index}.rows.${r}.sections.${name}`,
          });
        }
      }
    });
    out.push({
      table,
      drives,
      drivesSections,
      index,
      ...(pack ? { pack } : {}),
      ...(ownSizes ? { own: ownSizes } : {}),
    });
  });
  return out;
}

/** Drops tables that conflict or form cycles, and orders the rest so key inputs are resolved first. */
function orderTables(part: Part, tables: ActiveTable[], issues: PartIssue[]): ActiveTable[] {
  const driver = new Map<string, ActiveTable>();
  const kept: ActiveTable[] = [];
  for (const t of tables) {
    const taken = t.drives.filter((n) => driver.has(n));
    if (taken.length) {
      issues.push({
        severity: 'error',
        code: 'part.table-conflict',
        message: `Part "${part.name}": table "${t.table.name}" drives ${taken.join(', ')}, already driven by another table; ignored.`,
        path: `tables.${t.index}`,
      });
      continue;
    }
    for (const n of t.drives) driver.set(n, t);
    kept.push(t);
  }
  // Depth-first topological order over "table → table driving its key input".
  const ordered: ActiveTable[] = [];
  const state = new Map<ActiveTable, 'visiting' | 'done' | 'cycle'>();
  const visit = (t: ActiveTable, stack: ActiveTable[]): boolean => {
    const s = state.get(t);
    if (s === 'done') return true;
    if (s === 'cycle') return false;
    if (s === 'visiting') {
      const loop = stack.slice(stack.indexOf(t));
      for (const m of loop) state.set(m, 'cycle');
      issues.push({
        severity: 'error',
        code: 'part.table-cycle',
        message:
          `Part "${part.name}": tables ${loop.map((m) => `"${m.table.name}"`).join(', ')} drive each other's key ` +
          `inputs (${loop.map((m) => m.table.keyInput).join(' → ')} → ${t.table.keyInput}); ignored.`,
        path: `tables.${t.index}`,
      });
      return false;
    }
    state.set(t, 'visiting');
    const up = driver.get(t.table.keyInput);
    const ok = up ? visit(up, [...stack, t]) : true;
    if (state.get(t) === 'cycle') return false;
    if (!ok) {
      state.set(t, 'cycle');
      return false;
    }
    state.set(t, 'done');
    ordered.push(t);
    return true;
  };
  for (const t of kept) visit(t, []);
  return ordered;
}

/**
 * Compile a part: parse every expression param and expression qty against the declared input names (so typos
 * surface at save time), check reserved input names, resolve pack table replacements, and order the lookup tables by
 * dependency. Never throws. Implements docs/KERNEL.md §15.1. Unitless: values stay as authored (mm, kg…).
 */
export function compilePart(part: Part, options?: CompileOptions): CompiledPart {
  return compileAt(part, options, 0);
}

function compileAt(part: Part, options: CompileOptions | undefined, depth: number): CompiledPart {
  const issues: PartIssue[] = [];
  part.inputs.forEach((input, i) => {
    if (isReservedExprName(input.name)) {
      issues.push({
        severity: 'error',
        code: 'part.input-reserved',
        message: `Part "${part.name}": input name "${input.name}" is reserved by the expression language.`,
        path: `inputs.${i}.name`,
      });
    }
  });
  (part.sections ?? []).forEach((section, i) => {
    if (part.inputs.some((input) => input.name === section.name)) {
      issues.push({
        severity: 'error',
        code: 'part.section-name',
        message: `Part "${part.name}": "${section.name}" is both a number and a steel section.`,
        path: `sections.${i}.name`,
      });
    }
  });
  const params = compileParams(part, issues);
  const qty = compileQty(part, issues);
  const formulas = compileFormulas(part, issues);
  const pieces = compilePieces(part, options, depth, issues);
  const tables = orderTables(part, activeTables(part, options, issues), issues);
  return { part, tables, params, qty, formulas, pieces, issues };
}

function toDiagnostic(issue: PartIssue, sourceId: string, prefix = ''): Diagnostic {
  return {
    severity: issue.severity,
    code: issue.code,
    message: issue.message,
    sourceId,
    path: `${prefix}${issue.path}`,
  };
}

/**
 * Save-time check of a part (KERNEL §15.1): every problem `compilePart` finds, as Diagnostics with
 * `sourceId` = part id and the part-relative `path`. Empty when the part is clean.
 */
export function validatePart(part: Part): Diagnostic[] {
  return compilePart(part).issues.map((i) => toDiagnostic(i, part.id));
}

/** @internal Diagnostics for a part nested in a document (a pack): `sourceId` and a path prefix. */
export function partDiagnostics(part: Part, sourceId: string, prefix: string): Diagnostic[] {
  return compilePart(part).issues.map((i) => toDiagnostic(i, sourceId, prefix));
}

/** @internal zod issues → Diagnostics with dotted paths. */
export function schemaDiagnostics(
  error: z.ZodError,
  code: 'part.invalid' | 'pack.invalid',
  sourceId?: string,
): Diagnostic[] {
  return error.issues.map((issue) => ({
    severity: 'error' as const,
    code,
    message: issue.message,
    ...(sourceId === undefined ? {} : { sourceId }),
    path: issue.path.map(String).join('.'),
  }));
}

export type ParsePartResult =
  { ok: true; part: Part; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

/**
 * Parse an unknown value as a `Part` (schema, then `validatePart`). Refused when any diagnostic is an error;
 * warnings are returned with the part. Never throws. Implements docs/KERNEL.md §15.1.
 */
export function parsePart(input: unknown): ParsePartResult {
  const parsed = PartSchema.safeParse(input);
  if (!parsed.success) {
    const id =
      typeof input === 'object' && input !== null && typeof (input as { id?: unknown }).id === 'string'
        ? (input as { id: string }).id
        : undefined;
    return { ok: false, diagnostics: schemaDiagnostics(parsed.error, 'part.invalid', id || undefined) };
  }
  const diagnostics = validatePart(parsed.data);
  if (diagnostics.some((d) => d.severity === 'error')) return { ok: false, diagnostics };
  return { ok: true, part: parsed.data, diagnostics };
}
