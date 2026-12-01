// Profile templates for the revolve primitive (PRD §12.6 line "Revolve": dome with hole, knuckle,
// cone-to-cylinder; ADR-0051). A template turns a few dimensions into the mid-surface [r, z] polyline the kernel
// revolves (KERNEL §1, Pappus over the open polyline × t). Each dimension is a number or an expression of the
// part's inputs; with numbers the points are numbers, with expressions every point that depends on one is an
// expression the kernel resolves per use (so a dome can follow the shell ID it is bound to). Arcs are split into
// chords; no area or mass is computed here.
import { formatExprNumber } from '@oet/tonnage-core';

/** A coordinate: a number, or expression text for the kernel. */
export type Coord = number | string;
export type ProfilePoint = [Coord, Coord];

// ── a tiny expression builder with constant folding ─────────────────────────────────────────────────

/** Precedence of the outermost operator: 0 sum or unary minus, 1 product, 2 power, 3 atom. */
type Prec = 0 | 1 | 2 | 3;
interface Sym {
  s: string;
  p: Prec;
}
type Term = number | Sym;

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A template field as a term: numbers stay numbers, an identifier is an atom, anything else is grouped. */
export function term(v: Coord): Term {
  if (typeof v === 'number') return v;
  const s = v.trim();
  return IDENT.test(s) ? { s, p: 3 } : { s: `(${s})`, p: 3 };
}

const text = (t: Term): string => (typeof t === 'number' ? numText(t) : t.s);
/** Negative literals are grouped so `a - -1` never appears. */
const numText = (n: number): string => (n < 0 ? `(${formatExprNumber(n)})` : formatExprNumber(n));
const at = (t: Term, min: Prec): string => {
  if (typeof t === 'number') return numText(t);
  return t.p >= min ? t.s : `(${t.s})`;
};

export function add(a: Term, b: Term): Term {
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  if (a === 0) return b;
  if (b === 0) return a;
  if (typeof b === 'number' && b < 0) return { s: `${at(a, 0)} - ${formatExprNumber(-b)}`, p: 0 };
  return { s: `${at(a, 0)} + ${at(b, 0)}`, p: 0 };
}

export function sub(a: Term, b: Term): Term {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (b === 0) return a;
  return { s: `${at(a, 0)} - ${at(b, 1)}`, p: 0 };
}

export function mul(a: Term, b: Term): Term {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  if (a === 0 || b === 0) return 0;
  if (a === 1) return b;
  if (b === 1) return a;
  return { s: `${at(a, 1)} * ${at(b, 2)}`, p: 1 };
}

export function div(a: Term, b: Term): Term {
  if (typeof a === 'number' && typeof b === 'number') return a / b;
  if (a === 0) return 0;
  if (b === 1) return a;
  return { s: `${at(a, 1)} / ${at(b, 2)}`, p: 1 };
}

export function sq(a: Term): Term {
  if (typeof a === 'number') return a * a;
  return { s: `${at(a, 3)}^2`, p: 2 };
}

export function sqrt(a: Term): Term {
  if (typeof a === 'number') return Math.sqrt(a);
  return { s: `sqrt(${text(a)})`, p: 3 };
}

export function neg(a: Term): Term {
  if (typeof a === 'number') return -a;
  return { s: `-${at(a, 2)}`, p: 0 };
}

/** Numbers are rounded to 0.001 mm (far below any fabrication tolerance) so the table reads cleanly. */
const round = (n: number): number => {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
};

export const coord = (t: Term): Coord => (typeof t === 'number' ? round(t) : t.s);

// ── templates ────────────────────────────────────────────────────────────────────────────────────

export type TemplateId = 'dome-hole' | 'knuckle' | 'cone-cylinder';

export interface TemplateField {
  name: string;
  /** Default text of the field. */
  start: string;
  /** Whether the field is a chord count (whole number ≥ 1, never an expression). */
  count?: boolean;
}

export interface ProfileTemplate {
  id: TemplateId;
  fields: readonly TemplateField[];
  /**
   * Points from the field values (numbers or expression text). `check` is the same with every field numeric
   * (the defaults' or the resolved test values) for a geometry sanity check; it returns a field name and
   * reason key when the shape cannot exist (e.g. a hole larger than the dome).
   */
  build(values: Readonly<Record<string, Coord>>): ProfilePoint[];
  check(values: Readonly<Record<string, number>>): { field: string; reason: TemplateProblem } | undefined;
}

export type TemplateProblem =
  'positive' | 'notNegative' | 'holeTooBig' | 'rimTooBig' | 'knuckleTooBig' | 'crownTooSmall';

const n = (v: Coord): number => (typeof v === 'number' ? v : Number(v));
const chords = (v: Coord): number => Math.max(1, Math.round(n(v)));

/**
 * Spherical dome with an optional central hole (PRD "internal dome with hole"). Mid-surface sphere radius Rc,
 * rim diameter D at z = 0, hole diameter d (0 = none). Crown up: z(r) = √(Rc² − r²) − √(Rc² − (D/2)²). Points
 * run from the rim to the hole (or the axis); radii are spaced by cos(90°·i/n), closer where the slope is
 * steeper near the rim.
 */
const domeHole: ProfileTemplate = {
  id: 'dome-hole',
  fields: [
    { name: 'Rc', start: '1500' },
    { name: 'D', start: '2000' },
    { name: 'd', start: '400' },
    { name: 'n', start: '12', count: true },
  ],
  build(v) {
    const [Rc, D, d] = [term(v['Rc']!), term(v['D']!), term(v['d']!)];
    const steps = chords(v['n']!);
    const rRim = div(D, 2);
    const rHole = div(d, 2);
    const zRim = sqrt(sub(sq(Rc), sq(rRim)));
    const out: ProfilePoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const g = i === 0 ? 1 : i === steps ? 0 : Number(Math.cos((Math.PI / 2) * (i / steps)).toFixed(6));
      const r = g === 1 ? rRim : g === 0 ? rHole : add(rHole, mul(sub(rRim, rHole), g));
      const z = i === 0 ? 0 : sub(sqrt(sub(sq(Rc), sq(r))), zRim);
      out.push([coord(r), coord(z)]);
    }
    return out;
  },
  check(v) {
    if (!(v['Rc']! > 0)) return { field: 'Rc', reason: 'positive' };
    if (!(v['D']! > 0)) return { field: 'D', reason: 'positive' };
    if (!(v['d']! >= 0)) return { field: 'd', reason: 'notNegative' };
    if (v['D']! / 2 > v['Rc']!) return { field: 'D', reason: 'rimTooBig' };
    if (v['d']! >= v['D']!) return { field: 'd', reason: 'holeTooBig' };
    return undefined;
  },
};

/**
 * Torispherical crown with knuckle (PRD "knuckle"): mid-surface diameter D at the tangent line, crown radius Rc,
 * knuckle radius rk, straight flange sf below the tangent line. With a = D/2 − rk (knuckle centre radius) and
 * c = √((Rc − rk)² − a²) (crown centre below the tangent line), the knuckle and crown meet at
 * r_t = a·Rc/(Rc − rk), z_t = rk·c/(Rc − rk). Knuckle: r = a + √(rk² − z²) for z = z_t·j/n; crown:
 * z = √(Rc² − r²) − c for r = r_t·(1 − k/n). Points run from the flange (or tangent line) up to the axis.
 */
const knuckle: ProfileTemplate = {
  id: 'knuckle',
  fields: [
    { name: 'D', start: '2000' },
    { name: 'Rc', start: '2000' },
    { name: 'rk', start: '200' },
    { name: 'sf', start: '50' },
    { name: 'n', start: '8', count: true },
  ],
  build(v) {
    const [D, Rc, rk, sf] = [term(v['D']!), term(v['Rc']!), term(v['rk']!), term(v['sf']!)];
    const steps = chords(v['n']!);
    const R = div(D, 2);
    const a = sub(R, rk);
    const Rr = sub(Rc, rk);
    const c = sqrt(sub(sq(Rr), sq(a)));
    const rt = div(mul(a, Rc), Rr);
    const zt = div(mul(rk, c), Rr);
    const out: ProfilePoint[] = [];
    if (sf !== 0) out.push([coord(R), coord(neg(sf))]);
    out.push([coord(R), 0]);
    for (let j = 1; j <= steps; j++) {
      const z = j === steps ? zt : mul(zt, Number((j / steps).toFixed(6)));
      out.push([coord(add(a, sqrt(sub(sq(rk), sq(z))))), coord(z)]);
    }
    for (let k = 1; k <= steps; k++) {
      const r = k === steps ? 0 : mul(rt, Number((1 - k / steps).toFixed(6)));
      out.push([coord(r), coord(sub(sqrt(sub(sq(Rc), sq(r))), c))]);
    }
    return out;
  },
  check(v) {
    for (const f of ['D', 'Rc', 'rk'] as const) if (!(v[f]! > 0)) return { field: f, reason: 'positive' };
    if (!(v['sf']! >= 0)) return { field: 'sf', reason: 'notNegative' };
    if (!(v['rk']! < v['D']! / 2)) return { field: 'rk', reason: 'knuckleTooBig' };
    // The crown sphere must reach past the knuckle centre: Rc − rk > D/2 − rk, i.e. Rc > D/2.
    if (!(v['Rc']! > v['D']! / 2)) return { field: 'Rc', reason: 'crownTooSmall' };
    return undefined;
  },
};

/**
 * Cylinder, cone and optional second cylinder (PRD "cone-to-cylinder"): large mid-surface diameter D for
 * length L, a cone of height h down to diameter d, then d for length l. Lengths of 0 are left out.
 */
const coneCylinder: ProfileTemplate = {
  id: 'cone-cylinder',
  fields: [
    { name: 'D', start: '2000' },
    { name: 'L', start: '1000' },
    { name: 'd', start: '1000' },
    { name: 'h', start: '600' },
    { name: 'l', start: '300' },
  ],
  build(v) {
    const [D, L, d, h, l] = [term(v['D']!), term(v['L']!), term(v['d']!), term(v['h']!), term(v['l']!)];
    const out: ProfilePoint[] = [];
    if (L !== 0) out.push([coord(div(D, 2)), 0]);
    out.push([coord(div(D, 2)), coord(L)]);
    out.push([coord(div(d, 2)), coord(add(L, h))]);
    if (l !== 0) out.push([coord(div(d, 2)), coord(add(add(L, h), l))]);
    return out;
  },
  check(v) {
    for (const f of ['D', 'd', 'h'] as const) if (!(v[f]! > 0)) return { field: f, reason: 'positive' };
    for (const f of ['L', 'l'] as const) if (!(v[f]! >= 0)) return { field: f, reason: 'notNegative' };
    return undefined;
  },
};

export const PROFILE_TEMPLATES: readonly ProfileTemplate[] = [domeHole, knuckle, coneCylinder];

export function profileTemplate(id: TemplateId): ProfileTemplate {
  return PROFILE_TEMPLATES.find((t) => t.id === id)!;
}
