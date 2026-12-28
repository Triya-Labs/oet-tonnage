// The support size sheet (M9 step 2, ADR-0122): which sizes of a support are shown, under which name, letter and unit,
// and which value each one has now. A size is automatic (from the tables, the load or the vessel, as the kernel reports)
// or typed (kept in the row's `inputValues` / `sections`). Nothing here computes a size or a weight.
import type { Part, PartInstance, PartUseResult } from '@oet/tonnage-core';
import type { StringKey } from '../app/i18n';

export type SizeUnit = 'length' | 'thickness' | 'count' | 'deg' | 'linearMass' | 'pipe' | 'none';
export type SizeValues = Readonly<Record<string, number>>;

export interface SizeDef {
  /** Input of the part this size is stored in. */
  input: string;
  label: StringKey;
  unit: SizeUnit;
  /** Lettered on the drawing. */
  drawn?: boolean;
  /** Under "More sizes". */
  more?: boolean;
  /** Shown only when true for the values in use. */
  show?: (v: SizeValues) => boolean;
  /** Another input added to this one: the size on the drawing is the sum, the typed value is stored less it. */
  plus?: (v: SizeValues) => string | undefined;
  /** What a value of 0 means; without it 0 is refused. */
  zero?: StringKey;
  /** Read from other sizes, not typed. */
  of?: (v: SizeValues) => number;
}

export interface ChoiceDef {
  input: string;
  label: StringKey;
  options: readonly { value: number; label: StringKey }[];
}

export type SupportKind = 'saddle' | 'leg' | 'bracket' | 'skirt' | 'girder';

export interface SheetDef {
  kind: SupportKind;
  /** Its size table in the data book. */
  table?: string;
  choice?: ChoiceDef;
  sizes: readonly SizeDef[];
  /** Input with the number of supports in one set, and what one is called. */
  count?: { input: string; what: StringKey };
}

const inBrackets = (v: SizeValues) => (v['type'] ?? 2) < 3;
const VESSEL: SizeDef = { input: 'D', label: 'supportSheet.size.vesselOd', unit: 'length', more: true };
const SHELL: SizeDef = { input: 't_shell', label: 'supportSheet.size.shellT', unit: 'thickness', more: true };

const SHEETS: Readonly<Record<string, SheetDef>> = {
  'builtin.saddle-set': {
    kind: 'saddle',
    table: 'support:saddle',
    count: { input: 'n_saddles', what: 'supportSheet.what.saddle' },
    sizes: [
      {
        input: 'length',
        label: 'supportSheet.saddle.length',
        unit: 'length',
        drawn: true,
        of: (v) => (v['k_chord'] ?? 0) * (v['D'] ?? 0),
      },
      { input: 'w_s', label: 'supportSheet.saddle.width', unit: 'length', drawn: true },
      { input: 'h_gap', label: 'supportSheet.saddle.gap', unit: 'length', drawn: true },
      { input: 't_p', label: 'supportSheet.saddle.web', unit: 'thickness', drawn: true },
      { input: 't_base', label: 'supportSheet.saddle.base', unit: 'thickness', drawn: true },
      {
        input: 't_wear',
        label: 'supportSheet.saddle.wear',
        unit: 'thickness',
        drawn: true,
        zero: 'supportSheet.followsShell',
      },
      { input: 'w_wear', label: 'supportSheet.saddle.wearWidth', unit: 'length', drawn: true },
      { input: 'w_rib', label: 'supportSheet.saddle.ribWidth', unit: 'length', drawn: true },
      { input: 'n_ribs', label: 'supportSheet.saddle.ribs', unit: 'count' },
      { input: 'n_saddles', label: 'supportSheet.saddle.count', unit: 'count' },
      {
        input: 't_rib',
        label: 'supportSheet.saddle.innerRib',
        unit: 'thickness',
        more: true,
        show: (v) => (v['n_ribs'] ?? 0) > 2,
      },
      { input: 'arc', label: 'supportSheet.saddle.arc', unit: 'deg', more: true },
      VESSEL,
      SHELL,
    ],
  },
  'builtin.skirt-base': {
    kind: 'skirt',
    table: 'support:skirt',
    choice: {
      input: 'type',
      label: 'supportSheet.chips.arrangement',
      options: [
        { value: 1, label: 'supportSheet.skirt.1' },
        { value: 2, label: 'supportSheet.skirt.2' },
        { value: 3, label: 'supportSheet.skirt.3' },
        { value: 4, label: 'supportSheet.skirt.4' },
      ],
    },
    sizes: [
      { input: 'w_ring', label: 'supportSheet.skirt.ringWidth', unit: 'length', drawn: true },
      { input: 'p_out', label: 'supportSheet.skirt.ringOut', unit: 'length', drawn: true },
      { input: 't_ring', label: 'supportSheet.skirt.ringT', unit: 'thickness', drawn: true },
      {
        input: 'h_g',
        label: 'supportSheet.skirt.gussetH',
        unit: 'length',
        drawn: true,
        show: (v) => (v['type'] ?? 3) >= 2,
        // Without a top plate the gussets take its height too, as the part weighs them.
        plus: (v) => ((v['type'] ?? 3) < 3 ? 't_top' : undefined),
      },
      {
        input: 't_g',
        label: 'supportSheet.skirt.gussetT',
        unit: 'thickness',
        drawn: true,
        show: (v) => (v['type'] ?? 3) >= 2,
      },
      {
        input: 'l_top',
        label: 'supportSheet.skirt.capW',
        unit: 'length',
        drawn: true,
        show: (v) => v['type'] === 3,
      },
      {
        input: 't_top',
        label: 'supportSheet.skirt.capT',
        unit: 'thickness',
        drawn: true,
        show: (v) => v['type'] === 3,
      },
      {
        input: 't_top',
        label: 'supportSheet.skirt.topRingT',
        unit: 'thickness',
        drawn: true,
        show: (v) => (v['type'] ?? 3) >= 4,
      },
      { input: 'd_bolt', label: 'supportSheet.skirt.bolt', unit: 'thickness', drawn: true },
      { input: 'n_bolts', label: 'supportSheet.skirt.bolts', unit: 'count' },
      VESSEL,
    ],
  },
  'builtin.support-lugs': {
    kind: 'bracket',
    table: 'support:bracket',
    count: { input: 'n_lugs', what: 'supportSheet.what.bracket' },
    choice: {
      input: 'type',
      label: 'supportSheet.chips.arrangement',
      options: [
        { value: 1, label: 'supportSheet.bracket.1' },
        { value: 2, label: 'supportSheet.bracket.2' },
        { value: 3, label: 'supportSheet.bracket.3' },
      ],
    },
    sizes: [
      { input: 'l_base', label: 'supportSheet.bracket.reach', unit: 'length', drawn: true },
      { input: 'w_base', label: 'supportSheet.bracket.width', unit: 'length', drawn: true, show: inBrackets },
      { input: 'h_g', label: 'supportSheet.bracket.gussetH', unit: 'length', drawn: true },
      { input: 'w_g', label: 'supportSheet.bracket.gussetTop', unit: 'length', drawn: true },
      {
        input: 't_base',
        label: 'supportSheet.bracket.bottomT',
        unit: 'thickness',
        drawn: true,
        show: inBrackets,
      },
      {
        input: 't_base',
        label: 'supportSheet.bracket.bottomRingT',
        unit: 'thickness',
        drawn: true,
        show: (v) => !inBrackets(v),
      },
      {
        input: 'l_top',
        label: 'supportSheet.bracket.topW',
        unit: 'length',
        drawn: true,
        show: (v) => v['type'] === 2,
      },
      {
        input: 'l_top',
        label: 'supportSheet.bracket.topRingW',
        unit: 'length',
        drawn: true,
        show: (v) => !inBrackets(v),
      },
      {
        input: 't_top',
        label: 'supportSheet.bracket.topT',
        unit: 'thickness',
        drawn: true,
        show: (v) => v['type'] === 2,
      },
      {
        input: 't_top',
        label: 'supportSheet.bracket.topRingT',
        unit: 'thickness',
        drawn: true,
        show: (v) => !inBrackets(v),
      },
      { input: 't_g', label: 'supportSheet.bracket.gussetT', unit: 'thickness', drawn: true },
      { input: 'n_lugs', label: 'supportSheet.bracket.count', unit: 'count' },
      { input: 'h_toe', label: 'supportSheet.bracket.gussetToe', unit: 'length', more: true },
      { input: 'w_pad', label: 'supportSheet.bracket.padW', unit: 'length', more: true, show: inBrackets },
      { input: 'h_pad', label: 'supportSheet.bracket.padH', unit: 'length', more: true, show: inBrackets },
      {
        input: 't_pad',
        label: 'supportSheet.bracket.padT',
        unit: 'thickness',
        more: true,
        show: inBrackets,
        zero: 'supportSheet.followsShell',
      },
      {
        input: 't_free',
        label: 'supportSheet.bracket.padFree',
        unit: 'thickness',
        more: true,
        show: inBrackets,
        zero: 'supportSheet.bracket.padAlways',
      },
      VESSEL,
      SHELL,
    ],
  },
  'builtin.leg-set': {
    kind: 'leg',
    table: 'support:leg',
    count: { input: 'n_legs', what: 'supportSheet.what.leg' },
    choice: {
      input: 'bracing',
      label: 'supportSheet.chips.bracing',
      options: [
        { value: 0, label: 'supportSheet.bracing.0' },
        { value: 1, label: 'supportSheet.bracing.1' },
      ],
    },
    sizes: [
      { input: 'L_leg', label: 'supportSheet.legs.length', unit: 'length', drawn: true },
      { input: 'a_base', label: 'supportSheet.legs.base', unit: 'length', drawn: true },
      { input: 't_base', label: 'supportSheet.legs.baseT', unit: 'thickness', drawn: true },
      { input: 'n_legs', label: 'supportSheet.legs.count', unit: 'count' },
      {
        input: 'NPS_brace',
        label: 'supportSheet.legs.brace',
        unit: 'pipe',
        show: (v) => (v['bracing'] ?? 0) > 0 || (v['L_brace'] ?? 0) > 0,
      },
      {
        input: 'L_brace',
        label: 'supportSheet.legs.braceLength',
        unit: 'length',
        more: true,
        show: (v) => !((v['bracing'] ?? 0) > 0),
        zero: 'supportSheet.legs.ownNone',
      },
      {
        input: 'kg_m',
        label: 'supportSheet.legs.own',
        unit: 'linearMass',
        more: true,
        zero: 'supportSheet.legs.ownNone',
      },
      VESSEL,
    ],
  },
  'builtin.ring-girder': {
    kind: 'girder',
    choice: {
      input: 'web',
      label: 'supportSheet.chips.arrangement',
      options: [
        { value: 0, label: 'supportSheet.girder.0' },
        { value: 1, label: 'supportSheet.girder.1' },
      ],
    },
    sizes: [
      { input: 'b', label: 'supportSheet.girder.width', unit: 'length', drawn: true },
      { input: 'h', label: 'supportSheet.girder.height', unit: 'length', drawn: true },
      { input: 't_r', label: 'supportSheet.girder.ringT', unit: 'thickness', drawn: true },
      { input: 't_g', label: 'supportSheet.girder.gussetT', unit: 'thickness', drawn: true },
      {
        input: 't_w',
        label: 'supportSheet.girder.webT',
        unit: 'thickness',
        drawn: true,
        show: (v) => (v['web'] ?? 0) > 0,
      },
      {
        input: 'n_g',
        label: 'supportSheet.girder.count',
        unit: 'count',
        zero: 'supportSheet.girder.bySpacing',
      },
      {
        input: 's_g',
        label: 'supportSheet.girder.spacing',
        unit: 'length',
        show: (v) => !((v['n_g'] ?? 0) > 0),
      },
      VESSEL,
    ],
  },
};

export const sheetOf = (partId: string): SheetDef | undefined => SHEETS[partId];

/** Older built-in skirt parts: still weighed, offered only where a project already has one. */
export const REPLACED_BY_SKIRT_BASE: readonly string[] = ['builtin.base-ring', 'builtin.anchor-chairs'];

export interface InputState {
  value: number;
  /** The value without the typed one. */
  auto: number;
  typed: boolean;
}

/** Every input of the part: typed on the row, else as the kernel resolved it, else the part's default. */
export function inputStates(
  part: Part,
  instance: PartInstance,
  use: PartUseResult | undefined,
): Record<string, InputState> {
  const out: Record<string, InputState> = {};
  for (const i of part.inputs) {
    const r = use?.inputs.find((x) => x.name === i.name);
    const auto = r ? (r.source === 'entered' ? (r.auto ?? i.default) : r.value) : i.default;
    const own = instance.inputValues?.[i.name];
    out[i.name] = { value: own ?? auto, auto, typed: own !== undefined };
  }
  return out;
}

export const valuesOf = (states: Readonly<Record<string, InputState>>): Record<string, number> =>
  Object.fromEntries(Object.entries(states).map(([k, s]) => [k, s.value]));

export interface SizeRow extends InputState {
  def: SizeDef;
  letter?: string;
  /** Read from other sizes: not typed. */
  fixed: boolean;
  /** Taken off a typed value before it is stored. */
  less: number;
}

const LETTERS = 'ABCDEFGHJKLMNP';

/** The rows of the size table in order, lettered as on the drawing. */
export function sizeRows(sheet: SheetDef, states: Readonly<Record<string, InputState>>): SizeRow[] {
  const values = valuesOf(states);
  let letter = 0;
  const rows: SizeRow[] = [];
  for (const def of sheet.sizes) {
    if (def.show && !def.show(values)) continue;
    const state = states[def.input];
    if (!def.of && !state) continue;
    const extra = def.plus?.(values);
    const less = extra ? (values[extra] ?? 0) : 0;
    const fixed = def.of?.(values);
    rows.push({
      def,
      ...(def.drawn && { letter: LETTERS[letter++]! }),
      value: fixed ?? state!.value + less,
      auto: fixed ?? state!.auto + less,
      typed: fixed === undefined && state!.typed,
      fixed: fixed !== undefined,
      less,
    });
  }
  return rows;
}

/** A plain sheet for any other support part: its own inputs by name, without a drawing. */
export function plainRows(part: Part, states: Readonly<Record<string, InputState>>): SizeRow[] {
  const unit = { mm: 'length', kg: 'none', count: 'count', deg: 'deg', none: 'none' } as const;
  // A size worked out from the others is not typed here.
  return part.inputs
    .filter((i) => i.formula === undefined)
    .map((i) => ({
      def: {
        input: i.name,
        label: 'supportSheet.col.name',
        unit: unit[i.unit],
        zero: 'supportSheet.automatic',
      },
      ...states[i.name]!,
      fixed: false,
      less: 0,
    }));
}

/** The part with one input typed, or back to automatic. */
export function withInput(p: PartInstance, input: string, value: number | undefined): PartInstance {
  const { inputValues, ...rest } = p;
  const next = { ...inputValues };
  if (value === undefined) delete next[input];
  else next[input] = value;
  return Object.keys(next).length > 0 ? { ...rest, inputValues: next } : rest;
}

/** The part with every typed size taken back. */
export function withoutTyped(p: PartInstance): PartInstance {
  const { inputValues: _v, sections: _s, ...rest } = p;
  return rest;
}

export const typedCount = (p: PartInstance): number =>
  Object.keys(p.inputValues ?? {}).length + Object.keys(p.sections ?? {}).length;
