// The size sheet of an attachment or internal (M9 step 5, ADR-0135) as data: which sizes a part shows, which of them
// matter for the chosen arrangement, and writing what is typed into the row. Every size and weight is the kernel's.
import type { Diagnostic, Part, PartInput, PartInstance, PartUseResult, UnitSystem } from '@oet/tonnage-core';
import type { StringKey } from '../app/i18n';
import type { FieldUnit, FieldValue } from '../customparts/shapes';

export interface Choice {
  input: string;
  label: StringKey;
  options: readonly { value: number; label: StringKey }[];
}

const arrangement = (input: string, ...labels: StringKey[]): Choice => ({
  input,
  label: 'supportSheet.chips.arrangement',
  options: labels.map((label, i) => ({ value: i + 1, label })),
});
const yesNo = (input: string, label: StringKey, no: StringKey, yes: StringKey): Choice => ({
  input,
  label,
  options: [
    { value: 0, label: no },
    { value: 1, label: yes },
  ],
});

/** Inputs that pick one of a few arrangements: buttons above the picture, not a size box. */
const CHOICES: Readonly<Record<string, Choice>> = {
  'builtin.stiffener-ring': arrangement('type', 'item.type.flat', 'item.type.angle', 'item.type.tee'),
  'builtin.pipe-guide': arrangement('type', 'item.type.guideBar', 'item.type.guideChannel'),
  'builtin.insulation-support-ring': arrangement('type', 'item.type.rings', 'item.type.bars'),
  'builtin.vortex-breaker': arrangement('type', 'item.type.cross', 'item.type.grating'),
  'builtin.inlet-deflector': arrangement('type', 'item.type.halfPipe', 'item.type.plate'),
  'builtin.baffle-plate': arrangement('type', 'item.type.weir', 'item.type.cut', 'item.type.straight'),
  'builtin.draw-off-sump': arrangement('type', 'item.type.sump', 'item.type.sealPan'),
  'builtin.floating-roof': arrangement('type', 'item.type.pontoon', 'item.type.doubleDeck', 'item.type.pan'),
  'builtin.fireproofing-fixings': arrangement('Sides_covered', 'item.sides.one', 'item.sides.two'),
  'builtin.reboiler-baffle': yesNo('Sloped_top', 'item.choice.top', 'item.top.flat', 'item.top.sloped'),
  'builtin.top-davit': yesNo('heavy', 'item.choice.pipe', 'item.pipe.standard', 'item.pipe.heavy'),
  'builtin.pipe-support': {
    input: 'type',
    label: 'supportSheet.chips.arrangement',
    options: [
      { value: 1, label: 'item.type.support1' },
      { value: 2, label: 'item.type.support2' },
      { value: 3, label: 'item.type.support3' },
      { value: 5, label: 'item.type.support5' },
    ],
  },
};
export const choiceOf = (partId: string): Choice | undefined => CHOICES[partId];

// ── which sizes are shown ───────────────────────────────────────────────────────────────────────────

const NAMES = /[A-Za-z_][A-Za-z0-9_]*/g;
const namesIn = (v: unknown): string[] => JSON.stringify(v ?? '').match(NAMES) ?? [];

/**
 * Inputs that only pieces left out by the chosen arrangement use (their quantity is 0): the plate of a weir while the
 * straight baffle is chosen. An input no piece uses stays, because a size table is picked by it.
 */
export function unusedInputs(
  part: Part,
  use: PartUseResult | undefined,
  counts: ReadonlyMap<string, number>,
) {
  const reads = new Map(part.inputs.map((i) => [i.name, namesIn(i.formula)]));
  const closure = (start: readonly string[]): Set<string> => {
    const out = new Set<string>();
    const visit = (name: string) => {
      if (!reads.has(name) || out.has(name)) return;
      out.add(name);
      // A formula that was replaced by a table or by typing no longer needs what it reads.
      const source = use?.inputs.find((i) => i.name === name)?.source;
      if (source === undefined || source === 'formula') reads.get(name)!.forEach(visit);
    };
    start.forEach(visit);
    return out;
  };
  const choice = choiceOf(part.id)?.input;
  const pieces = part.primitives.map((p) => ({
    names: namesIn([p.params, p.qty]),
    // None because of the arrangement; a number of stiffeners that came to 0 can still be typed over.
    off: counts.get(p.id) === 0 && namesIn(p.qty).some((name) => name === choice),
  }));
  const on = closure(pieces.filter((p) => !p.off).flatMap((p) => p.names));
  const off = closure(pieces.filter((p) => p.off).flatMap((p) => p.names));
  return new Set([...off].filter((n) => !on.has(n)));
}

export interface ItemSize {
  input: PartInput;
  name: string;
  unit: FieldUnit;
  /** Beside the box when the unit system has no unit for it. */
  unitText?: string;
  /** A nominal pipe size, picked from the pipe table. */
  pipe: boolean;
  /** What counts now, and what it would be without typing. */
  value: number;
  auto: number;
  typed: FieldValue | undefined;
  /** Read from the vessel, or a factor nobody types: under "More sizes". */
  more: boolean;
}

const UNIT: Readonly<Record<PartInput['unit'], FieldUnit>> = {
  mm: 'length',
  kg: 'kg',
  deg: 'deg',
  count: 'count',
  none: 'count',
};
const OTHER_UNITS: readonly [RegExp, string][] = [
  [/density/i, 'kg/m³'],
  [/per_m2$/, 'kg/m²'],
  [/per_m$/, 'kg/m'],
  [/^P$/, 'kN'],
];

export function itemSizes(
  part: Part,
  instance: PartInstance,
  use: PartUseResult | undefined,
  counts: ReadonlyMap<string, number>,
): ItemSize[] {
  const hidden = unusedInputs(part, use, counts);
  const choice = choiceOf(part.id)?.input;
  return part.inputs.flatMap((input): ItemSize[] => {
    if (input.name === choice) return [];
    const r = use?.inputs.find((x) => x.name === input.name);
    const typed = instance.inputFormulas?.[input.name] ?? instance.inputValues?.[input.name];
    if (hidden.has(input.name) && typed === undefined) return [];
    const value = r?.value ?? input.default;
    const other =
      input.unit === 'none' ? OTHER_UNITS.find(([pattern]) => pattern.test(input.name))?.[1] : undefined;
    return [
      {
        input,
        name: input.label?.replace(/ in kN$| per m2$| per m$/, '') ?? input.name,
        unit: UNIT[input.unit],
        ...(other ? { unitText: other } : {}),
        pipe: /^NPS/.test(input.name),
        value,
        auto: typed === undefined ? value : (r?.auto ?? input.default),
        typed,
        more: typed === undefined && (input.binding !== undefined || /^k_/.test(input.name)),
      },
    ];
  });
}

// ── writing ─────────────────────────────────────────────────────────────────────────────────────────

const without = <T>(o: Readonly<Record<string, T>> | undefined, key: string): Record<string, T> => {
  const { [key]: _drop, ...rest } = o ?? {};
  return rest;
};

/** The units the sheet is typed in: those of the formulas already there, else the project's. */
export const unitsFor = (p: PartInstance, project: UnitSystem): UnitSystem =>
  p.inputFormulas ? (p.inputFormulaUnit === 'in' ? 'imperial' : 'metric') : project;

/** The row with one size typed (a number, SI, or a formula), or back to automatic. */
export function withSize(
  p: PartInstance,
  input: string,
  value: FieldValue | undefined,
  units: UnitSystem,
): PartInstance {
  const { inputValues, inputFormulas, inputFormulaUnit: _unit, ...rest } = p;
  const numbers = without(inputValues, input);
  const formulas = without(inputFormulas, input);
  if (typeof value === 'number') numbers[input] = value;
  else if (value !== undefined) formulas[input] = value;
  const hasFormula = Object.keys(formulas).length > 0;
  return {
    ...rest,
    ...(Object.keys(numbers).length > 0 ? { inputValues: numbers } : {}),
    ...(hasFormula ? { inputFormulas: formulas } : {}),
    ...(hasFormula && units === 'imperial' ? { inputFormulaUnit: 'in' as const } : {}),
  };
}

export function withSection(p: PartInstance, name: string, value: string | undefined): PartInstance {
  const { sections, ...rest } = p;
  const next = without(sections, name);
  if (value !== undefined) next[name] = value;
  return Object.keys(next).length > 0 ? { ...rest, sections: next } : rest;
}

/** The row with every typed size taken back. */
export function withoutSizes(p: PartInstance): PartInstance {
  const { inputValues: _v, inputFormulas: _f, inputFormulaUnit: _u, sections: _s, ...rest } = p;
  return rest;
}

export const sizesTyped = (p: PartInstance): number =>
  [p.inputValues, p.inputFormulas, p.sections].reduce((n, o) => n + Object.keys(o ?? {}).length, 0);

/** What the kernel says about one size of the row (`inputs.<name>` of its line). */
export const problemWith = (
  diagnostics: readonly Diagnostic[],
  lineId: string,
  input: string,
): string | undefined =>
  diagnostics.find(
    (d) => d.sourceId === lineId && d.severity !== 'info' && (d.path ?? '').split('.')[1] === input,
  )?.message;

/** A built-in part as a part of the user's own: sizes a table gave become its starting sizes. */
export function asOwnPart(part: Part, use: PartUseResult | undefined): Part {
  const from = (name: string) => use?.inputs.find((i) => i.name === name && i.source === 'selected')?.value;
  const section = (name: string) => use?.sections?.find((s) => s.name === name)?.value;
  return {
    ...part,
    inputs: part.inputs.map((i) => ({ ...i, default: from(i.name) ?? i.default })),
    ...(part.sections
      ? { sections: part.sections.map((s) => ({ ...s, default: section(s.name) ?? s.default })) }
      : {}),
  };
}

/** The row with another item: it keeps its place, number and material; sizes typed for the old one are dropped. */
export const withItem = (p: PartInstance, part: Part): PartInstance =>
  p.partId === part.id ? p : { ...withoutSizes(p), partId: part.id, partVersion: part.version };

/** The row on the version of its item in use now; sizes that version does not have are dropped. */
export function onVersion(p: PartInstance, part: Part): PartInstance {
  const inputs = new Set(part.inputs.map((i) => i.name));
  const slots = new Set((part.sections ?? []).map((s) => s.name));
  const keep = <T>(o: Readonly<Record<string, T>> | undefined, names: ReadonlySet<string>) => {
    const kept = Object.entries(o ?? {}).filter(([n]) => names.has(n));
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
  };
  const inputValues = keep(p.inputValues, inputs);
  const inputFormulas = keep(p.inputFormulas, inputs);
  const sections = keep(p.sections, slots);
  return {
    ...withoutSizes(p),
    partVersion: part.version,
    ...(inputValues ? { inputValues } : {}),
    ...(inputFormulas ? { inputFormulas } : {}),
    ...(inputFormulas && p.inputFormulaUnit ? { inputFormulaUnit: p.inputFormulaUnit } : {}),
    ...(sections ? { sections } : {}),
  };
}

/** Whether a built-in item was saved with sizes that weigh differently from those in use now (first number of the version). */
export const isOutdated = (p: PartInstance, part: Part | undefined): part is Part =>
  part?.scope === 'builtin' && part.version.split('.')[0] !== p.partVersion.split('.')[0];
