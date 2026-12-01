// units/: parsing typed or pasted values into SI (docs/KERNEL.md §13.4, DATA-MODEL §9).
// Never throws: bad input returns { ok: false, code, message } for the UI to show inline.

import type { UnitSystem } from '../model/scalars';
import { UNIT_FACTORS, dimensionOf, fromDisplay, type Dimension, type Quantity } from './quantities';

export type UnitParseErrorCode = 'empty' | 'syntax' | 'unit' | 'ambiguous-unit';

export type UnitParseResult =
  { ok: true; value: number } | { ok: false; code: UnitParseErrorCode; message: string };

const F = UNIT_FACTORS;

/**
 * Unit spellings accepted on input, per dimension, with the factor to the dimension's SI storage unit.
 * Keys are normalised: lower case, no spaces, `²`/`³`/`^2`/`^3` written as `2`/`3`.
 */
const UNIT_ALIASES: Record<Dimension, Record<string, number>> = {
  length: {
    mm: 1,
    cm: 10,
    m: 1000,
    in: F.inch,
    inch: F.inch,
    inches: F.inch,
    '"': F.inch,
    ft: F.foot,
    foot: F.foot,
    feet: F.foot,
    "'": F.foot,
  },
  area: {
    m2: 1,
    sqm: 1,
    mm2: 1e-6,
    ft2: F.squareFoot,
    sqft: F.squareFoot,
    in2: (F.inch / 1000) ** 2,
    sqin: (F.inch / 1000) ** 2,
  },
  volume: {
    m3: 1,
    l: 0.001,
    litre: 0.001,
    litres: 0.001,
    liter: 0.001,
    liters: 0.001,
    ft3: F.cubicFoot,
    cuft: F.cubicFoot,
  },
  density: {
    'kg/m3': 1,
    'g/cm3': 1000,
    'lb/ft3': F.poundPerCubicFoot,
    pcf: F.poundPerCubicFoot,
  },
  linearMass: {
    'kg/m': 1,
    'lb/ft': F.poundPerFoot,
    plf: F.poundPerFoot,
  },
  arealMass: {
    'kg/m2': 1,
    'lb/ft2': F.poundPerSquareFoot,
    psf: F.poundPerSquareFoot,
  },
  mass: {
    kg: 1,
    t: 1000,
    tonne: 1000,
    tonnes: 1000,
    lb: F.pound,
    lbs: F.pound,
    shtn: F.shortTon,
    shortton: F.shortTon,
    shorttons: F.shortTon,
  },
};

/** Spellings refused because they name different amounts in different conventions. */
const AMBIGUOUS: Partial<Record<Dimension, Record<string, string>>> = {
  mass: {
    ton: '"ton" can mean 1000 kg, 907.18 kg (short) or 1016.05 kg (long): type t, sh tn or kg',
    tons: '"tons" can mean 1000 kg, 907.18 kg (short) or 1016.05 kg (long): type t, sh tn or kg',
  },
  volume: {
    gal: 'US and imperial gallons differ by 20 %: type L, m³ or ft³',
    gallon: 'US and imperial gallons differ by 20 %: type L, m³ or ft³',
    gallons: 'US and imperial gallons differ by 20 %: type L, m³ or ft³',
  },
};

const DIMENSION_NAMES: Record<Dimension, string> = {
  length: 'length',
  area: 'area',
  volume: 'volume',
  density: 'density',
  linearMass: 'mass per length',
  arealMass: 'mass per area',
  mass: 'mass',
};

// Whole numbers: plain digits, or groups of three after a 1–3 digit lead, separated by a comma,
// space, no-break space, thin space or narrow no-break space.
const INT = String.raw`(?:\d{1,3}(?:[, \u00a0\u2009\u202f]\d{3})+|\d+)`;
const DECIMAL = String.raw`(?:${INT}(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?`;
const FRACTION = String.raw`\d+\/\d+`;
const MIXED = String.raw`${INT}(?:[ -]|\s+)${FRACTION}`;
// A magnitude: mixed number, simple fraction or decimal (in that order of preference).
const MAG = String.raw`(?:${MIXED}|${FRACTION}|${DECIMAL})`;

const NUMBER_WITH_UNIT = new RegExp(String.raw`^([-+]?)\s*(${MAG})\s*([a-z'"].*)?$`, 'i');
const FEET_INCHES = new RegExp(
  String.raw`^([-+]?)\s*(${DECIMAL})\s*(?:'|ft|feet|foot)\s*-?\s*(?:(${MAG})\s*(?:"|in|inch|inches)?)?$`,
  'i',
);

function normalise(text: string): string {
  return text
    .replace(/[−–‐]/g, '-') // minus sign, en dash, hyphen → ASCII hyphen-minus
    .replace(/[′’]/g, "'") // prime, right single quote → foot mark
    .replace(/[″”]/g, '"') // double prime, right double quote → inch mark
    .trim();
}

function normaliseUnit(unit: string): string {
  return unit
    .toLowerCase()
    .replace(/\^?²|\^2/g, '2')
    .replace(/\^?³|\^3/g, '3')
    .replace(/\s+/g, '');
}

/** Value of a magnitude token (mixed, fraction or decimal), or NaN. */
function magnitude(token: string): number {
  const t = token.trim();
  const mixed = new RegExp(String.raw`^(${INT})(?:[ -]|\s+)(\d+)\/(\d+)$`).exec(t);
  if (mixed) {
    const den = Number(mixed[3]);
    return den === 0 ? Number.NaN : wholeNumber(mixed[1] ?? '') + Number(mixed[2]) / den;
  }
  const frac = /^(\d+)\/(\d+)$/.exec(t);
  if (frac) {
    const den = Number(frac[2]);
    return den === 0 ? Number.NaN : Number(frac[1]) / den;
  }
  return Number(t.replace(/[, \u00a0\u2009\u202f]/g, ''));
}

function wholeNumber(token: string): number {
  return Number(token.replace(/[, \u00a0\u2009\u202f]/g, ''));
}

function syntaxError(text: string): UnitParseResult {
  const message = /^\s*[-+]?\d+,\d{1,2}(?!\d)/.test(text)
    ? `"${text}" is not a number: use a decimal point (12.5), commas only group thousands (1,500)`
    : `"${text}" is not a number`;
  return { ok: false, code: 'syntax', message };
}

function finite(value: number, text: string): UnitParseResult {
  return Number.isFinite(value) ? { ok: true, value } : syntaxError(text);
}

/**
 * Parse a typed or pasted value into its SI storage unit (KERNEL §13.4).
 *
 * A bare number is read in the display unit of `quantity` for `unitSystem` (mm or in, m² or ft², …,
 * t or sh tn for summaries). An explicit unit of the same dimension wins over the system (`25 mm`
 * in an imperial project is 25 mm). Lengths also accept feet-inches (`12' 6 1/2"`). Numbers accept
 * a sign (incl. `−`), decimals with a point, exponents, fractions and mixed numbers (`1 1/2`,
 * `1-1/2`), and thousands separators in groups of three; a decimal comma is refused rather than
 * guessed. Locale-free, pure, never throws.
 *
 * @returns `{ ok: true, value }` with value in mm, m², m³, kg/m³, kg/m, kg/m² or kg; otherwise an
 *   error code (`empty`, `syntax`, `unit`, `ambiguous-unit`) and a message for the user.
 */
export function parse(text: string, quantity: Quantity, unitSystem: UnitSystem): UnitParseResult {
  const s = normalise(text);
  if (s === '') return { ok: false, code: 'empty', message: 'Enter a value' };
  const dimension = dimensionOf(quantity);

  if (dimension === 'length') {
    const fi = FEET_INCHES.exec(s);
    if (fi) {
      const feet = magnitude(fi[2] ?? '');
      const inches = fi[3] === undefined ? 0 : magnitude(fi[3]);
      const sign = fi[1] === '-' ? -1 : 1;
      return finite(sign * (feet * F.foot + inches * F.inch), s);
    }
  }

  const m = NUMBER_WITH_UNIT.exec(s);
  if (!m) return syntaxError(s);
  const sign = m[1] === '-' ? -1 : 1;
  const amount = sign * magnitude(m[2] ?? '');
  if (!Number.isFinite(amount)) return syntaxError(s);

  const rawUnit = m[3]?.trim();
  if (!rawUnit) return finite(fromDisplay(amount, quantity, unitSystem), s);

  const unit = normaliseUnit(rawUnit);
  const factor = UNIT_ALIASES[dimension][unit];
  if (factor !== undefined) return finite(amount * factor, s);

  const ambiguous = AMBIGUOUS[dimension]?.[unit];
  if (ambiguous) return { ok: false, code: 'ambiguous-unit', message: ambiguous };

  const other = (Object.keys(UNIT_ALIASES) as Dimension[]).find((d) => UNIT_ALIASES[d][unit] !== undefined);
  const message = other
    ? `"${rawUnit}" is a ${DIMENSION_NAMES[other]} unit, not a ${DIMENSION_NAMES[dimension]} unit`
    : `Unknown unit "${rawUnit}" for ${DIMENSION_NAMES[dimension]}`;
  return { ok: false, code: 'unit', message };
}
