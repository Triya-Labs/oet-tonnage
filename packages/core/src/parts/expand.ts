// Part expansion (docs/KERNEL.md §15.3–15.4, ARCHITECTURE §3 step 4): bind inputs, apply lookup tables,
// evaluate expression params, and emit numeric primitives for geometry/. Pure; problems are Diagnostics.
import type { Expression } from '../expr/ast';
import { evaluateExpression } from '../expr/evaluate';
import { formatExprNumber, printExpression } from '../expr/print';
import type { Diagnostic, LineItem, LineSource, ParamValue, Primitive, Provenance } from '../model/lines';
import type { Binding, Part, PartInput, PartInstance } from '../model/parts';
import type { BucketOverride } from '../model/scalars';
import { compilePart, ownLayer, type CompiledPart, type PartIssue, type SizeLayer } from './compile';
import { withTypedFormulas } from './typedFormulas';
import { inputFactor, paramFactor } from './lengthUnit';
import { lookupTableRow } from './lookup';

/** A size as a message names it: its label, or `size D` when the part gives only a letter. */
const sizeLabel = (part: Part, name: string): string =>
  part.inputs.find((i) => i.name === name)?.label ?? `size ${name}`;

/** Values of the equipment properties inputs bind to (mm, kg, NPS), supplied by the caller (builders). */
export type BindingValues = Partial<Record<Binding, number>>;

/**
 * Where an input's value came from, in precedence order: entered > formula > selected > table > binding > default.
 * `selected`: chosen by the evaluation for the load on the support (KERNEL §4.2). `formula`: worked out from the other
 * inputs (KERNEL §15.9).
 */
export type InputSource = 'entered' | 'formula' | 'selected' | 'table' | 'binding' | 'default';

export interface ResolvedPartInput {
  name: string;
  /** The name shown for it, when the part gives one. */
  label?: string;
  unit: PartInput['unit'];
  value: number;
  source: InputSource;
  /** Set when `source` is `formula`: the basis steps, `Shell_ID - 60 = 2400 - 60`. */
  formula?: string;
  /** For an entered value: what it would be if nothing were typed (the other inputs as they are). */
  auto?: number;
  binding?: Binding;
  /** Set when `source` is `table`. */
  table?: {
    name: string;
    keyInput: string;
    key: number;
    rowKey: number;
    belowRange?: true;
    pack?: { id: string; version: string };
    /** The value is the engineer's own, typed for this project or for all projects (KERNEL §15.8). */
    own?: SizeLayer;
  };
}

/** A steel section input as resolved (schema v4): entered > table > default. */
export interface ResolvedPartSection {
  name: string;
  value: string;
  source: 'entered' | 'table' | 'default';
  /** From the engineer's own table (KERNEL §15.8). */
  own?: SizeLayer;
  /** For an entered section: what it would be if none were picked. */
  auto?: string;
}

/** Input values the evaluation chose (KERNEL §4.2), with the reason the basis lines give. */
export interface SelectedValues {
  values: Readonly<Record<string, number>>;
  /** Steel sections by section input; they rank like a table's. */
  sections?: Readonly<Record<string, string>> | undefined;
  why: string;
}

export interface ResolvedInputs {
  /** In the part's input order. */
  inputs: ResolvedPartInput[];
  /** In the part's section order; empty for a part without section inputs. */
  sections: ResolvedPartSection[];
  /** Input name → shown name, for the inputs that have one. */
  labels: Record<string, string>;
  /** Input name → value (SI). */
  scope: Record<string, number>;
  /** Input name → value in the units the part's formulas use: `scope`, or inches and pounds (KERNEL §15.9). */
  formulaScope: Record<string, number>;
  diagnostics: Diagnostic[];
}

/** What expansion reads from a `PartInstance`; a whole instance can be passed. */
export type PartUse = Pick<PartInstance, 'qty' | 'inputValues'> & Partial<PartInstance>;

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Resolve every input of a compiled part (KERNEL §15.3): a value entered on the instance wins, then a value the
 * evaluation selected for the load (`selected`, KERNEL §4.2), then a lookup
 * table that drives the input (keyed on another input, tables in dependency order), then the binding's value
 * from `bindings`, then the input default. A declared binding with no value falls back to the default with a
 * `part.binding-missing` warning (only when no table supplied the value). Units are the inputs' own (mm, kg,
 * count, deg); nothing is converted. Never throws.
 */
export function resolvePartInputs(
  compiled: CompiledPart,
  inputValues: Readonly<Record<string, number>> | undefined,
  bindings: BindingValues | undefined,
  sourceId?: string,
  extra: {
    sections?: Readonly<Record<string, string>> | undefined;
    selected?: SelectedValues | undefined;
  } = {},
): ResolvedInputs {
  const { part } = compiled;
  const diagnostics: Diagnostic[] = [];
  const at = (d: Omit<Diagnostic, 'sourceId'>): void => {
    diagnostics.push(sourceId === undefined ? d : { ...d, sourceId });
  };
  const declared = new Set(part.inputs.map((i) => i.name));
  for (const name of Object.keys(inputValues ?? {})) {
    if (!declared.has(name)) {
      at({
        severity: 'warning',
        code: 'part.input-unknown',
        message: `${part.name} has no size "${name}"; the entered value is not used.`,
        path: `inputValues.${name}`,
      });
    }
  }

  const byName = new Map<string, ResolvedPartInput>();
  const inputs = part.inputs.map((input) => {
    const entered =
      inputValues && Object.hasOwn(inputValues, input.name) ? inputValues[input.name] : undefined;
    const bound = input.binding !== undefined ? bindings?.[input.binding] : undefined;
    const chosen = extra.selected?.values[input.name];
    const auto = isFiniteNumber(chosen)
      ? { value: chosen, source: 'selected' as const }
      : isFiniteNumber(bound)
        ? { value: bound, source: 'binding' as const }
        : { value: input.default, source: 'default' as const };
    const r: ResolvedPartInput = isFiniteNumber(entered)
      ? { name: input.name, unit: input.unit, value: entered, source: 'entered', auto: auto.value }
      : { name: input.name, unit: input.unit, ...auto };
    if (input.binding !== undefined) r.binding = input.binding;
    if (input.label !== undefined) r.label = input.label;
    byName.set(input.name, r);
    return r;
  });

  const picked = extra.sections ?? {};
  for (const name of Object.keys(picked)) {
    if (!(part.sections ?? []).some((s) => s.name === name)) {
      at({
        severity: 'warning',
        code: 'part.section-unknown',
        message: `${part.name} has no steel section "${name}"; the picked section is not used.`,
        path: `sections.${name}`,
      });
    }
  }
  const sections = (part.sections ?? []).map((s): ResolvedPartSection => {
    const own = Object.hasOwn(picked, s.name) ? picked[s.name] : undefined;
    return own
      ? { name: s.name, value: own, source: 'entered', auto: s.default }
      : { name: s.name, value: s.default, source: 'default' };
  });
  const pickSection = (s: ResolvedPartSection): void => {
    const v = extra.selected?.sections?.[s.name];
    if (v === undefined) return;
    if (s.source === 'entered') s.auto = v;
    else [s.value, s.source] = [v, 'table'];
  };

  for (const active of compiled.tables) {
    const { table } = active;
    const key = byName.get(table.keyInput)?.value;
    if (key === undefined) continue;
    const found = lookupTableRow(table, key);
    const from = active.pack ? ' of the company standard' : '';
    if (!found.ok) {
      at({
        severity: 'error',
        code: 'part.table-no-match',
        message:
          `${part.name}: the size table${from} has no row for ${sizeLabel(part, table.keyInput)} ` +
          `${formatExprNumber(key)}; its sizes keep their other values.`,
        path: `tables.${active.index}`,
      });
      continue;
    }
    if (found.belowRange) {
      at({
        severity: 'warning',
        code: 'part.table-below-range',
        message:
          `${part.name}: ${sizeLabel(part, table.keyInput)} ${formatExprNumber(key)} is below the first row of the ` +
          `size table${from}; the first row (${formatExprNumber(found.row.key)}) is used.`,
        path: `tables.${active.index}`,
      });
    }
    const upTo = active.own?.upTo ?? table.upTo;
    if (upTo !== undefined && key > upTo) {
      at({
        severity: 'warning',
        code: 'part.table-above-range',
        message:
          `${part.name}: ${byName.get(table.keyInput)!.label ?? table.keyInput} ${formatExprNumber(key)} is ` +
          `above the largest size in its table of sizes (${formatExprNumber(upTo)}). The last row is used.`,
        path: `tables.${active.index}`,
      });
    }
    // Sizes left blank in a whole table of the engineer's own come from the general table (KERNEL §15.8).
    const general = active.own?.general && lookupTableRow(active.own.general, key);
    const generalRow = general?.ok ? general.row : undefined;
    for (const s of sections) {
      const blank = found.row.sections?.[s.name] === undefined;
      const v = found.row.sections?.[s.name] ?? generalRow?.sections?.[s.name];
      if (v === undefined) continue;
      if (s.source === 'entered') s.auto = v;
      else {
        s.value = v;
        s.source = 'table';
        const own = blank ? undefined : ownLayer(active, found.row.key, s.name);
        if (own === 'library' || own === 'project') s.own = own;
      }
    }
    for (const name of active.drives) {
      const r = byName.get(name)!;
      const blank = !isFiniteNumber(found.row.values[name]) && isFiniteNumber(generalRow?.values[name]);
      const row = blank ? generalRow! : found.row;
      const v = row.values[name];
      const own = blank ? undefined : ownLayer(active, found.row.key, name);
      // The engineer's own table value is kept, whatever the load asks for.
      const kept = own !== undefined && isFiniteNumber(v);
      if (r.source === 'selected' && !kept) continue;
      if (r.source === 'entered') {
        if (isFiniteNumber(v) && (kept || !isFiniteNumber(extra.selected?.values[name]))) r.auto = v;
        continue;
      }
      if (!isFiniteNumber(v)) {
        at({
          severity: 'warning',
          code: 'part.table-value-missing',
          message:
            `${part.name}: the size table${from} has no ` +
            `value for ${sizeLabel(part, name)} at ${formatExprNumber(found.row.key)}; its usual value is used.`,
          path: `inputs.${name}`,
        });
        continue;
      }
      r.value = v;
      r.source = 'table';
      r.table = {
        name: table.name,
        keyInput: table.keyInput,
        key,
        rowKey: row.key,
        ...(found.belowRange ? { belowRange: true as const } : {}),
        ...(active.pack ? { pack: active.pack } : {}),
        ...(own === 'library' || own === 'project' ? { own } : {}),
      };
    }
  }

  sections.forEach(pickSection);

  const labels = Object.fromEntries(
    part.inputs.flatMap((i) => (i.label === undefined ? [] : [[i.name, i.label]])),
  );
  // Sizes worked out from the others, each after the ones it uses (KERNEL §15.9).
  const inFormula = (r: ResolvedPartInput): number => r.value / inputFactor(r.unit, part.lengthUnit);
  const formulaScope: Record<string, number> = {};
  for (const r of inputs) formulaScope[r.name] = inFormula(r);
  for (const { input, expr } of compiled.formulas) {
    const r = byName.get(input)!;
    // A formula typed on this use has its own unit (KERNEL §15.10).
    const unit = compiled.typed?.inputs.has(input) ? compiled.typed.unit : part.lengthUnit;
    const from =
      unit === part.lengthUnit
        ? formulaScope
        : Object.fromEntries(inputs.map((x) => [x.name, x.value / inputFactor(x.unit, unit)]));
    const ev = evaluateExpression(expr, from);
    for (const d of ev.diagnostics)
      at({
        severity: d.severity,
        code: d.code,
        message: `${part.name}, ${r.label ?? r.name}: ${d.message}`,
        path: `inputs.${input}`,
      });
    if (ev.diagnostics.length) continue;
    const value = ev.value * inputFactor(r.unit, unit);
    if (r.source === 'entered') {
      r.auto = value;
      continue;
    }
    r.value = value;
    r.source = 'formula';
    const steps = [printExpression(expr, { labels }), printExpression(expr, { values: from })];
    r.formula = steps[0] === steps[1] ? steps[0]! : steps.join(' = ');
    formulaScope[input] = inFormula(r);
  }

  // The automatic value under a formula the engineer typed (KERNEL §15.10).
  if (compiled.typedOver) {
    const under = resolvePartInputs(compiled.typedOver, inputValues, bindings, undefined, extra);
    const before = new Map(compiled.typedOver.part.inputs.map((i) => [i.name, i]));
    for (const r of inputs) {
      const i = part.inputs.find((x) => x.name === r.name);
      const was = before.get(r.name);
      if (r.source !== 'formula' || !was || was.formula === i?.formula) continue;
      const base = under.inputs.find((x) => x.name === r.name)!;
      r.auto = base.auto ?? base.value;
    }
  }

  for (const r of inputs) {
    if (r.source === 'default' && r.binding !== undefined) {
      at({
        severity: 'warning',
        code: 'part.binding-missing',
        message: `${part.name}: ${sizeLabel(part, r.name)} cannot follow this vessel; ${formatExprNumber(r.value)} is used. Type the size if it is different.`,
        path: `inputs.${r.name}`,
      });
    }
  }

  const scope: Record<string, number> = {};
  for (const r of inputs) scope[r.name] = r.value;
  return { inputs, sections, labels, scope, formulaScope, diagnostics };
}

const UNIT_SUFFIX: Record<PartInput['unit'], string> = {
  mm: ' mm',
  kg: ' kg',
  deg: '°',
  count: '',
  none: '',
};

const OWN_TEXT: Record<SizeLayer, string> = { library: 'all projects', project: 'this project' };

/** `h_web = 450 mm (table saddle_dims, D = 3000 → row 2800)` (KERNEL §11, §15.4). */
function inputBasis(r: ResolvedPartInput, why: string | undefined): string {
  let src: string;
  if (r.source === 'table' && r.table) {
    const t = r.table;
    const pack = t.pack ? ` from pack ${t.pack.id} v${t.pack.version}` : '';
    const below = t.belowRange ? ', below the first row' : '';
    const own = t.own ? `, own size, ${OWN_TEXT[t.own]}` : '';
    src = `table ${t.name}${pack}, ${t.keyInput} = ${formatExprNumber(t.key)} → row ${formatExprNumber(t.rowKey)}${below}${own}`;
  } else if (r.source === 'binding') {
    src = r.binding!;
  } else if (r.source === 'selected') {
    src = why ?? 'chosen for the load';
  } else if (r.source === 'formula') {
    src = r.formula!;
  } else {
    src = r.source;
  }
  return `${r.label ?? r.name} = ${formatExprNumber(r.value)}${UNIT_SUFFIX[r.unit]} (${src})`;
}

export interface ExpandOptions {
  /** Prefix of derived primitive ids (`<idPrefix>:<primitive id>`), normally the line item id. */
  idPrefix: string;
  bindings?: BindingValues | undefined;
  /** Values the evaluation chose for the load on a support (KERNEL §4.2). */
  selected?: SelectedValues | undefined;
}

export interface ExpandedPart {
  partId: string;
  partVersion: string;
  inputs: ResolvedPartInput[];
  sections: ResolvedPartSection[];
  /** The part's primitives with expressions replaced by numbers, ids derived, qty × instance qty. */
  primitives: Primitive[];
  /** Input lines, then one line per evaluated expression (`web.w = 0.3*D = 0.3*3000 = 900`). */
  basis: string[];
  /** The part version, and each pack table row used. */
  provenance: Provenance[];
  diagnostics: Diagnostic[];
}

function issueDiagnostic(issue: PartIssue, idPrefix: string): Diagnostic {
  return issue.primitiveId !== undefined && (issue.param !== undefined || issue.qty)
    ? {
        severity: issue.severity,
        code: issue.code,
        message: issue.message,
        sourceId: `${idPrefix}:${issue.primitiveId}`,
        path: issue.qty ? 'qty' : `params.${issue.param}`,
      }
    : {
        severity: issue.severity,
        code: issue.code,
        message: issue.message,
        sourceId: idPrefix,
        path: issue.path,
      };
}

function cloneParam(v: ParamValue): ParamValue {
  return Array.isArray(v) ? v.map(([a, b]) => [a, b]) : v;
}

/**
 * Expand one part use into numeric primitives (KERNEL §15.4): resolve inputs (`resolvePartInputs`), evaluate
 * each expression param, keep label params verbatim, derive ids `<idPrefix>:<primitive id>` and multiply each
 * primitive's qty by `instance.qty`. A failed expression is a Diagnostic on the derived primitive and the param
 * keeps its text, so geometry/ reports it unresolved and the primitive weighs 0. Accepts a `Part` or a
 * `CompiledPart` (compile once, expand many). Deterministic; never throws.
 */
export function expandPart(
  part: Part | CompiledPart,
  instance: PartUse,
  options: ExpandOptions,
): ExpandedPart {
  const whole = 'issues' in part ? part : compilePart(part);
  const compiled = whole.typedOver
    ? whole
    : withTypedFormulas(whole, instance.inputFormulas, instance.inputFormulaUnit);
  const p = compiled.part;
  const { idPrefix } = options;
  const diagnostics = compiled.issues.map((i) => issueDiagnostic(i, idPrefix));
  const resolved = resolvePartInputs(compiled, instance.inputValues, options.bindings, idPrefix, {
    sections: instance.sections,
    selected: options.selected,
  });
  diagnostics.push(...resolved.diagnostics);
  const { formulaScope, labels } = resolved;
  const basis = [
    ...resolved.inputs.map((r) => inputBasis(r, options.selected?.why)),
    ...resolved.sections.map((s) => `${s.name} = ${s.value} (${s.source})`),
  ];
  const sectionByName = new Map(resolved.sections.map((s) => [s.name, s.value]));

  /** Value of an expression in SI, with its basis line; `undefined` when it failed (reported at `at`). */
  const evaluate = (
    expr: Expression,
    label: string,
    factor: number,
    at: { sourceId: string; path: string; after?: string },
  ): number | undefined => {
    const ev = evaluateExpression(expr, formulaScope);
    for (const d of ev.diagnostics)
      diagnostics.push({
        severity: d.severity,
        code: d.code,
        message: `${p.name}, ${label}: ${d.message}${at.after ?? ''}`,
        sourceId: at.sourceId,
        path: at.path,
      });
    const value = ev.value * factor;
    const steps = [
      printExpression(expr, { labels }),
      printExpression(expr, { values: formulaScope }),
      formatExprNumber(ev.value),
      formatExprNumber(value),
    ];
    basis.push(`${label} = ${steps.filter((s, i) => i === 0 || s !== steps[i - 1]).join(' = ')}`);
    return ev.diagnostics.length ? undefined : value;
  };

  const primitives = p.primitives.map((prim, index) => {
    const id = `${idPrefix}:${prim.id}`;
    const params: Record<string, ParamValue> = {};
    for (const [k, v] of Object.entries(prim.params)) params[k] = cloneParam(v);
    const designation = params['designation'];
    if (typeof designation === 'string')
      params['designation'] = sectionByName.get(designation) ?? designation;
    for (const cp of compiled.params[index] ?? []) {
      if (!cp.expr) continue;
      const path = cp.coord ? `${cp.param}.${cp.coord[0]}.${cp.coord[1]}` : cp.param;
      const value = evaluate(cp.expr, cp.label, paramFactor(cp.param, p.lengthUnit), {
        sourceId: id,
        path: `params.${path}`,
      });
      if (value === undefined) continue;
      if (cp.coord) {
        const pts = params[cp.param] as [ParamValue, ParamValue][];
        pts[cp.coord[0]]![cp.coord[1]] = value;
      } else {
        params[cp.param] = value;
      }
    }
    let qty = typeof prim.qty === 'number' ? prim.qty : 0;
    const cq = compiled.qty[index];
    if (cq?.expr)
      qty =
        evaluate(cq.expr, cq.label, 1, {
          sourceId: id,
          path: 'qty',
          after: '; the primitive is left out (qty 0).',
        }) ?? 0;
    const out: Primitive & { shape?: string | undefined } = { ...prim, id, params, qty: qty * instance.qty };
    delete out.shape;
    return out;
  });

  const provenance: Provenance[] = [{ source: `part ${p.id}`, datasetVersion: p.version }];
  const seen = new Set<string>();
  for (const r of resolved.inputs) {
    const t = r.table;
    if (!t?.pack && !t?.own) continue;
    const rowId = `${t.name}|${formatExprNumber(t.rowKey)}`;
    if (seen.has(rowId)) continue;
    seen.add(rowId);
    if (!t.pack || t.own) {
      provenance.push({ source: 'own sizes', layer: t.own!, rowId });
      continue;
    }
    provenance.push({ source: `pack ${t.pack.id}`, datasetVersion: t.pack.version, layer: 'pack', rowId });
  }

  // Parts inside this one (KERNEL §15.9): same vessel, own sizes, ids `<idPrefix>:<piece id>:<primitive id>`.
  for (const { piece, compiled: inner, values, qty } of compiled.pieces) {
    if (!inner) continue;
    const pieceId = `${idPrefix}:${piece.id}`;
    const inputValues: Record<string, number> = {};
    for (const [name, v] of Object.entries(piece.inputValues ?? {}))
      if (typeof v === 'number') inputValues[name] = v;
    for (const v of values) {
      const input = inner.part.inputs.find((i) => i.name === v.param);
      const value =
        v.expr &&
        evaluate(v.expr, v.label, input ? inputFactor(input.unit, p.lengthUnit) : 1, {
          sourceId: pieceId,
          path: `inputValues.${v.param}`,
        });
      if (value !== undefined) inputValues[v.param] = value;
    }
    const n =
      typeof piece.qty === 'number'
        ? piece.qty
        : ((qty?.expr &&
            evaluate(qty.expr, qty.label, 1, {
              sourceId: pieceId,
              path: 'qty',
              after: '; the part is left out (qty 0).',
            })) ??
          0);
    const x = expandPart(
      // Its issues are already reported with this part's.
      { ...inner, issues: [] },
      { qty: n * instance.qty, inputValues, sections: piece.sections },
      { idPrefix: pieceId, bindings: options.bindings },
    );
    primitives.push(...x.primitives);
    basis.push(...x.basis.map((b) => `${piece.note ?? inner.part.name}: ${b}`));
    provenance.push(...x.provenance.filter((q) => !provenance.some((o) => sameSource(o, q))));
    diagnostics.push(...x.diagnostics);
  }

  return {
    partId: p.id,
    partVersion: p.version,
    inputs: resolved.inputs,
    sections: resolved.sections,
    primitives,
    basis,
    provenance,
    diagnostics,
  };
}

const sameSource = (a: Provenance, b: Provenance): boolean =>
  a.source === b.source && a.datasetVersion === b.datasetVersion && a.rowId === b.rowId;

export interface PartLineOptions extends Omit<ExpandOptions, 'idPrefix'> {
  /** Line item id, also the prefix of the derived primitive ids. */
  id: string;
  source: LineSource;
  /** The row/item that holds the part instance. */
  sourceId: string;
  /** Defaults to the part name, with ` × <qty>` when qty > 1. */
  label?: string | undefined;
  flags?: LineItem['flags'] | undefined;
  bucketOverride?: BucketOverride | undefined;
}

/**
 * A part instance as one `LineItem` (DATA-MODEL §5): the expanded primitives under the part's category. The
 * expansion (inputs, basis lines, provenance, diagnostics) is returned beside it for `evaluate/`. Implements
 * docs/KERNEL.md §15.4. Never throws.
 */
export function partLineItem(
  part: Part | CompiledPart,
  instance: PartUse,
  options: PartLineOptions,
): { line: LineItem; expansion: ExpandedPart } {
  const compiled = 'issues' in part ? part : compilePart(part);
  const expansion = expandPart(compiled, instance, {
    idPrefix: options.id,
    bindings: options.bindings,
    selected: options.selected,
  });
  const p = compiled.part;
  const line: LineItem = {
    id: options.id,
    source: options.source,
    sourceId: options.sourceId,
    label: options.label ?? (instance.qty > 1 ? `${p.name} × ${instance.qty}` : p.name),
    category: p.category,
    primitives: expansion.primitives,
    flags: { ...(options.flags ?? {}) },
  };
  if (options.bucketOverride) line.bucketOverride = { ...options.bucketOverride };
  return { line, expansion };
}
