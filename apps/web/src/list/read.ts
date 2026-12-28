// How the cells of an equipment list are read (M9 step 6, ADR-0140): the words and numbers of a process datasheet or
// a client's Excel list, in the unit its heading gives. A cell that is not understood is refused, never guessed.
// Lengths come back in mm, pressures in MPa gauge, temperatures in °C, weights in kg.
import { parse, type EquipmentType, type Quantity, type UnitSystem } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import type { ParseResult } from '../components/table/columns';
import { tf } from '../components/table/text';
import type { PressureUnit } from '../store/ui';

type Read<T> = { ok: true; value: T } | { ok: false; message: string };
const fail = (message: string) => ({ ok: false as const, message });
const got = <T>(value: T) => ({ ok: true as const, value });

// ── type of equipment ───────────────────────────────────────────────────────────────────────────

/** `exchanger/AES`, or an equipment type. */
export type KindText = string;

const TEMA = /\b([ABCND])([EFGHJKX])([LMNPSTUW])\b/;

const KIND_WORDS: readonly [RegExp, EquipmentType][] = [
  [
    /exchanger|condenser|cooler|heater|reboiler|chiller|vaporis|vaporiz|\bs ?& ?t\b|shell (and|&) tube|\bhx\b/,
    'exchanger',
  ],
  [/\btank\b|\bcfrt\b|api ?-?650|cone roof|dome roof/, 'tank'],
  [/reactor|\brx\b/, 'reactor'],
  [/horizontal|\bhor(iz)?\b|\bh\b|bullet|\bhz\b/, 'vessel-horizontal'],
  [/column|tower|vertical|\bvert\b|\bv\b|absorber|stripper|scrubber|splitter|regenerator/, 'vessel-vertical'],
  [/package|skid|\bpump|agitator|vendor item/, 'custom'],
];
/** Words that say "a vessel" without saying how it stands. */
const VESSEL_WORDS = /drum|vessel|receiver|separator|accumulator|boot/;

/** `Horizontal drum`, `Column`, `AES`, `Cone roof tank` → the type of equipment, with the TEMA letters of an exchanger. */
export function readKind(text: string): Read<KindText | null> {
  const s = text.trim();
  if (s === '') return got(null);
  const tema = TEMA.exec(s.toUpperCase());
  const low = s.toLowerCase().replace('fired heater', 'package');
  const hit = KIND_WORDS.find(([words]) => words.test(low))?.[1];
  if (tema && (hit === undefined || hit === 'exchanger'))
    return got(`exchanger/${tema[1]}${tema[2]}${tema[3]}`);
  if (hit) return got(hit);
  return fail(
    VESSEL_WORDS.test(low) ? tf('list.error.standing', { text: s }) : tf('list.error.kind', { text: s }),
  );
}

export const kindOf = (kind: KindText): EquipmentType => kind.split('/')[0] as EquipmentType;
export const temaOf = (kind: KindText): string | undefined => kind.split('/')[1];

// ── units in a heading ──────────────────────────────────────────────────────────────────────────

const flat = (s: string) => s.toLowerCase().replace(/²/g, '2').replace(/[._]/g, ' ').replace(/\s+/g, ' ');

/** The last of `words` a heading holds: `Diameter in mm` is in mm. */
function lastUnit(header: string | undefined, words: string): string | undefined {
  const all = [...flat(header ?? '').matchAll(new RegExp(`(?<![a-z0-9])(${words})(?![a-z0-9])`, 'g'))];
  return all.at(-1)?.[1];
}

/** The length unit a heading names: `ID (mm)`, `TL-TL, m`. */
export function headerLength(header: string | undefined): string | undefined {
  const u = lastUnit(header, 'mm|cm|m|mtrs?|metres?|meters?|inch(?:es)?|in|ft|feet');
  if (u === undefined) return undefined;
  if (/^m(tr|et)/.test(u)) return 'm';
  if (u.startsWith('in')) return 'in';
  return u === 'feet' ? 'ft' : u;
}

/** The weight unit a heading names: `Weight (kg)`, `Fab. wt, MT`. */
export function headerMass(header: string | undefined): string | undefined {
  const u = lastUnit(header, 'kgs?|mt|te|t|tons?|tonnes?|lbs?');
  if (u === undefined) return undefined;
  if (u.startsWith('kg')) return 'kg';
  return u.startsWith('lb') ? 'lb' : 't';
}

/** Lists give a "ton" of 1000 kg. */
const MASS_WORDS = /\b(mt|te|tons?)\b/i;

// ── lengths and weights ─────────────────────────────────────────────────────────────────────────

const NUMBER = /^[-+]?[\d.,\s]+$/;

function readQuantity(
  text: string,
  quantity: Quantity,
  units: UnitSystem,
  headerUnit: string | undefined,
): Read<number | null> {
  const s = text.trim();
  if (s === '' || s === '-' || s === '—') return got(null);
  const r = parse(headerUnit !== undefined && NUMBER.test(s) ? `${s} ${headerUnit}` : s, quantity, units);
  return r.ok ? got(r.value) : fail(r.message);
}

/** A length in mm. `Ø2400`, `2400 mm ID` and `7.2 m` are read too. */
export function readLength(text: string, units: UnitSystem, headerUnit?: string): Read<number | null> {
  const s = text.replace(/^[\sø⌀Ø]+/i, '').replace(/\s*(i\.?d\.?|t\/?l\s*(-|to)\s*t\/?l|t-t)\.?\s*$/i, '');
  return readQuantity(s, 'length', units, headerUnit);
}

/**
 * The unit of a pasted length column whose heading gives none: in a metric project numbers that are all below 100 are
 * metres, because no vessel is 100 mm long.
 */
export function guessLengthUnit(texts: readonly string[], units: UnitSystem): string | undefined {
  if (units !== 'metric') return undefined;
  const numbers = texts
    .map((x) => x.trim())
    .filter((x) => x !== '')
    .map((x) => (/^\d+(\.\d+)?$/.test(x) ? Number(x) : NaN));
  return numbers.length > 0 && numbers.every((n) => n < 100) ? 'm' : undefined;
}

/** A weight in kg; without a unit it is in kg (lb in an imperial project). */
export function readMass(text: string, units: UnitSystem, headerUnit?: string): Read<number | null> {
  return readQuantity(text.replace(MASS_WORDS, 't'), 'totalMass', units, headerUnit);
}

/** `2400 ID x 7200 TL-TL`, `7200 (T-T) × 2400 ID`, `2.4 m x 7.2 m`: diameter first unless the words say otherwise. */
export function readSize(
  text: string,
  units: UnitSystem,
  headerUnit?: string,
): Read<{ d: number; l: number } | null> {
  if (text.trim() === '') return got(null);
  const parts = text.split(/\s*[x×*]\s*|\s+\/\s+|\s+by\s+/i).filter((p) => p.trim() !== '');
  const refuse = fail(tf('list.error.size', { text: text.trim() }));
  if (parts.length !== 2) return refuse;
  const isLength = (p: string) => /t\/?l|t-t|length|height|\bl\b|\bh\b|lg\b/i.test(p);
  const isDia = (p: string) => /i\.?d|dia|ø|⌀|\bd\b/i.test(p);
  const [a, b] = parts as [string, string];
  const swapped = (isLength(a) && !isDia(a)) || (isDia(b) && !isDia(a));
  // The words are used up; only the number and its unit are left.
  const bare = (p: string) =>
    p
      .replace(/[()]/g, ' ')
      .replace(
        /t\/?l\s*(-|to)\s*t\/?l|t-t|tan(gent)?\.?\s*(-|to)\s*tan(gent)?|length|height|i\.?d\.?|dia(meter)?\.?|[ø⌀]|\blg\b|\b[lhd]\b|[:=]/gi,
        ' ',
      )
      .trim();
  const texts = [bare(a), bare(b)];
  const unit = headerUnit ?? guessLengthUnit(texts, units);
  // `2.4 x 7.2 m`: one unit for both.
  const last = /(mm|cm|m|ft|in)\s*$/i.exec(texts[1]!)?.[1];
  const read = texts.map((x) => readLength(x, units, unit ?? last));
  const [x, y] = read;
  if (!x?.ok || !y?.ok || !x.value || !y.value) return refuse;
  return got(swapped ? { d: y.value, l: x.value } : { d: x.value, l: y.value });
}

// ── design pressure and temperature ─────────────────────────────────────────────────────────────

export const PRESSURE_UNITS: readonly PressureUnit[] = ['bar', 'kgcm2', 'mpa', 'psi'];
/** MPa per unit; kg/cm² is the technical atmosphere, psi is lbf/in². */
export const MPA_PER: Readonly<Record<PressureUnit | 'kpa', number>> = {
  bar: 0.1,
  kgcm2: 0.0980665,
  mpa: 1,
  psi: 0.006894757293168,
  kpa: 0.001,
};
const ATMOSPHERE_MPA = 0.101325;

/** Pressure of a list cell: shell side (or the only one), tube side, full vacuum. MPa gauge. */
export interface Pressure {
  p?: number;
  tube?: number;
  vacuum?: boolean;
}

/** The pressure unit in a text, and whether it is absolute: `kg/cm²(g)`, `bara`, `MPa abs`. */
export function pressureUnitIn(
  text: string | undefined,
): { unit: PressureUnit | 'kpa'; absolute: boolean } | undefined {
  const s = flat(text ?? '');
  const m = /(kg ?f? ?(?:\/|per)? ?(?:sq ?cm|cm ?2)|ksc|bar|mpa|kpa|psi)[ ,]*\(? ?(abs|a|g)?\b/.exec(s);
  if (!m) return undefined;
  const word = m[1]!;
  const unit = word.startsWith('kg') || word === 'ksc' ? 'kgcm2' : (word as PressureUnit | 'kpa');
  return { unit, absolute: m[2] === 'a' || m[2] === 'abs' };
}

/**
 * `3.5`, `3.5 / FV`, `ATM`, `10 / 15` (shell / tube of an exchanger), `7 kg/cm²g`. Numbers without a unit are in the
 * heading's unit, else in `unit`.
 */
export function readPressure(
  text: string,
  unit: PressureUnit,
  o: { header?: string | undefined; exchanger?: boolean | undefined } = {},
): Read<Pressure> {
  const refuse = fail(tf('list.error.pressure', { text: text.trim() }));
  const given = pressureUnitIn(text) ?? pressureUnitIn(o.header) ?? { unit, absolute: false };
  let s = flat(text);
  const vacuum = /\bf ?\/? ?v\b|full vac(uum)?|\bvac(uum)?\b/.test(s);
  s = s
    .replace(/(kg ?f? ?(?:\/|per)? ?(?:sq ?cm|cm ?2)|ksc|bar|mpa|kpa|psi)[ ,]*\(? ?(abs|a|g)?\b ?\)?/g, ' ')
    .replace(/\bf ?\/? ?v\b|full vac(uum)?|\bvac(uum)?\b/g, ' ')
    .replace(/\batm(os(pheric)?)?\b/g, ' 0 ');
  // The dots went with the abbreviations; numbers are taken from the original text.
  const numbers = numbersIn(text.replace(/cm ?[2²]/gi, ' ').replace(/\batm(os(pheric)?)?\b\.?/gi, ' 0 '));
  if (/[a-z]/.test(s.replace(/\b(int|ext|internal|external|shell|tube|side|ss|ts|and|to|g)\b/g, '')))
    return refuse;
  if (numbers.length === 0)
    return vacuum
      ? got({ vacuum: true })
      : text.trim() === '' || /^[-—]$/.test(text.trim())
        ? got({})
        : refuse;
  const mpa = numbers.map((n) => {
    const v = n * MPA_PER[given.unit];
    return given.absolute ? v - ATMOSPHERE_MPA : v;
  });
  const negative = mpa.some((v) => v < -1e-9);
  const inside = mpa.filter((v) => v >= -1e-9).map((v) => Math.max(0, Math.round(v * 1e6) / 1e6));
  const withVacuum = vacuum || negative ? { vacuum: true } : {};
  if (inside.length === 0) return got(withVacuum);
  if (inside.length === 1) return got({ p: inside[0]!, ...withVacuum });
  if (inside.length === 2 && o.exchanger !== false)
    return got({ p: inside[0]!, tube: inside[1]!, ...withVacuum });
  return refuse;
}

/** Numbers of a cell; `-29` after a space, slash or at the start is negative, `10-15` is a range. */
function numbersIn(text: string): number[] {
  return [...text.matchAll(/(^|[\s/(,;&])([-−+]?\d+(?:\.\d+)?|[-−+]?\.\d+)|(\d+(?:\.\d+)?)/g)]
    .map((m) => Number((m[2] ?? m[3] ?? '').replace('−', '-')))
    .filter((n) => Number.isFinite(n));
}

/**
 * Design temperature: `250`, `250 / -29` (the highest counts), `482 °F`, `200 / 250` (shell / tube of an exchanger).
 * Numbers without a unit are °C, or °F in an imperial project.
 */
export function readTemperature(
  text: string,
  units: UnitSystem,
  o: { header?: string | undefined; exchanger?: boolean | undefined } = {},
): Read<{ t?: number; tube?: number }> {
  const s = text.trim();
  if (s === '' || s === '-' || s === '—') return got({});
  const refuse = fail(tf('list.error.temperature', { text: s }));
  const unitIn = (x: string | undefined) =>
    /(?:°|º|deg\.?|\d|\(|\s|^)\s*([cf])\b/i.exec(x ?? '')?.[1]?.toLowerCase();
  const unit = unitIn(s) ?? unitIn(o.header) ?? (units === 'imperial' ? 'f' : 'c');
  const rest = s.replace(/°|º|deg\.?|max\.?|min\.?|mdmt|shell|tube|side/gi, ' ').replace(/[cf]\b/gi, ' ');
  if (/[a-z]/i.test(rest)) return refuse;
  const numbers = numbersIn(rest).map((n) => (unit === 'f' ? ((n - 32) * 5) / 9 : n));
  if (numbers.length === 0 || numbers.length > 4) return refuse;
  const hot = numbers.filter((n) => n >= 0);
  if (o.exchanger && hot.length === 2) return got({ t: hot[0]!, tube: hot[1]! });
  return got({ t: Math.max(...numbers) });
}

/** `2`, `1+1` (one working, one standby), `1W + 1S`. */
export function readQty(text: string): ParseResult {
  const s = text.trim();
  if (s === '') return { ok: true, value: null };
  if (!/^\d+\s*[a-z]?(\s*\+\s*\d+\s*[a-z]?)*(\s*nos?\.?)?$/i.test(s))
    return { ok: false, message: t('equipment.qtyInvalid') };
  const n = [...s.matchAll(/\d+/g)].reduce((sum, m) => sum + Number(m[0]), 0);
  return n >= 1 ? { ok: true, value: n } : { ok: false, message: t('equipment.qtyInvalid') };
}

// ── the block as a whole ────────────────────────────────────────────────────────────────────────

const UNIT_CELL =
  /^[([]?\s*(mm|cm|m|in|inch|"|#|nb|dn|nps|ft|kg|kgs|t|mt|te|tons?|tonnes?|lbs?|nos?\.?|°? ?[cf]|deg\.? ?[cf]|(kg ?f?\/? ?cm ?[2²]|ksc|bar|mpa|kpa|psi) ?\(?[ag]?\)?)\s*[)\]]?$/i;

/** A second heading row that only gives units is joined to the first, so each column keeps its unit. */
export function joinUnitRow(grid: string[][]): string[][] {
  const [head, units, ...rest] = grid;
  if (!head || !units) return grid;
  const filled = units.filter((c) => c.trim() !== '');
  if (filled.length < 2 || !filled.every((c) => UNIT_CELL.test(c.trim()))) return grid;
  return [
    head.map((h, i) => (units[i]?.trim() ? `${h} (${units[i].trim().replace(/^[([](.*)[)\]]$/, '$1')})` : h)),
    ...rest,
  ];
}
