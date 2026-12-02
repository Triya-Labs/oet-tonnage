// Heads (KERNEL §2, ADR-0020): finished geometry, inside volume, blank size and ordered thickness of
// hemispherical, 2:1 ellipsoidal, torispherical and flat heads; partial volumes for vertical and horizontal
// vessels; and a whole-vessel compartment (heads + straight flanges + shells + cones) that `buckets/` uses for
// liquids and test water. Inputs in mm, areas in m², volumes in m³. Pure; bad input becomes Diagnostics.
import type { Diagnostic } from '../model/lines';
import { circleSegmentBelow, integrateGL } from './centroid';
import { fmtDim, fmtSig } from './format';

/** Head element types (DATA-MODEL §3 `ElementType`). */
export const HEAD_TYPES = ['head-hemi', 'head-ellip', 'head-tori', 'head-flat'] as const;
export type HeadType = (typeof HEAD_TYPES)[number];

/** One head as entered on an element. Dimensions in mm. */
export interface HeadInput {
  type: HeadType;
  /** Inside diameter (basis ID, the default) or outside diameter (basis OD), mm. */
  diameter: number;
  basis?: 'ID' | 'OD' | undefined;
  /** Nominal thickness incl. corrosion allowance, mm. */
  thickness: number;
  /** Straight flange length, mm (default 0). Added as a cylinder at the head diameter. */
  straightFlange?: number | undefined;
  /** Torispherical inside crown radius Rc, mm (default D). */
  crownRadius?: number | undefined;
  /** Torispherical inside knuckle radius rk, mm (default 0.06·D). */
  knuckleRadius?: number | undefined;
}

/**
 * Head-blank approximation factors (KERNEL §2). Published head-forming practice varies by former (PRD §25
 * risk table), so these are options; the M2 `heads.blank` dataset is meant to supply project values.
 */
export interface HeadBlankFactors {
  /** Forming thinning allowance, fraction: ordered t = t / (1 − thinningPct) for dished heads (default 0.10). */
  thinningPct: number;
  /** 2:1 ellipsoidal: Db = ellipFactor·D + 2·sf + extra (default 1.24). */
  ellipFactor: number;
  /** Torispherical: Db = D + D/toriDivisor + 2·sf + toriKnuckleFactor·rk + extra (defaults 42, 2/3). */
  toriDivisor: number;
  toriKnuckleFactor: number;
  /** Trim allowance added to every blank diameter, mm (default 0). */
  extraMm: number;
}

/** KERNEL §2 defaults. Hemispherical blanks: area = finished mid-surface area × (1 + thinningPct). */
export const DEFAULT_HEAD_BLANK: Readonly<HeadBlankFactors> = Object.freeze({
  thinningPct: 0.1,
  ellipFactor: 1.24,
  toriDivisor: 42,
  toriKnuckleFactor: 2 / 3,
  extraMm: 0,
});

export interface HeadOptions {
  /** Element id put on diagnostics. */
  sourceId?: string | undefined;
  /** Overrides of `DEFAULT_HEAD_BLANK`. */
  blank?: Partial<HeadBlankFactors> | undefined;
  /** Ordered plate thicknesses, mm ascending (`settings.plateSeriesMm`); without it the thinned t is not rounded. */
  plateSeriesMm?: readonly number[] | undefined;
}

/** Measures of the dish or of the straight flange. */
export interface HeadMeasures {
  /** Inside surface, m². */
  areaInsideM2: number;
  /** Outside surface (inside offset by t), m². */
  areaOutsideM2: number;
  /** Mid-surface (inside offset by t/2), m²: the area the finished mass is computed from. */
  areaMidM2: number;
  /** Inside (liquid) volume, m³. */
  volumeM3: number;
  /** Material volume between inside and outside surfaces, m³ (finished mass = × ρ). */
  solidVolumeM3: number;
}

/** `headGeometry` result. All zero when the input is invalid (see `diagnostics`). */
export interface HeadGeometry {
  type: HeadType;
  insideDiameterMm: number;
  thicknessMm: number;
  straightFlangeMm: number;
  /** Resolved torispherical radii (defaults applied), mm. */
  crownRadiusMm?: number;
  knuckleRadiusMm?: number;
  /** Inside depth of the dish from the tangent line to the apex, excl. straight flange, mm. */
  depthMm: number;
  /** Outside depth of the dish (depth + t), mm. */
  outsideDepthMm: number;
  dish: HeadMeasures;
  straightFlange: HeadMeasures;
  /** Dish + straight flange. */
  areaInsideM2: number;
  areaOutsideM2: number;
  volumeM3: number;
  solidVolumeM3: number;
  /** Blank (circular plate) diameter, mm; approximate. */
  blankDiameterMm: number;
  /** Plate thickness to order, mm: thinned and rounded up to the plate series. */
  orderedThicknessMm: number;
  /** π/4·Db²·t_ordered, m³ (ordered mass = × ρ). */
  blankSolidVolumeM3: number;
  /** One-line, calculator-checkable statement (KERNEL §11). */
  basis: string;
  diagnostics: Diagnostic[];
}

const MM2 = 1e-6;
const MM3 = 1e-9;
const PI = Math.PI;

// ── Gauss–Legendre quadrature (deterministic; nodes computed once by Newton iteration) ────────────────

const GL_N = 20;
const GL_PANELS = 8;
const GL: { x: number[]; w: number[] } = (() => {
  const x: number[] = [];
  const w: number[] = [];
  for (let i = 1; i <= GL_N; i++) {
    let z = Math.cos((PI * (i - 0.25)) / (GL_N + 0.5));
    let dp = 0;
    for (let it = 0; it < 100; it++) {
      let p0 = 1;
      let p1 = z;
      for (let k = 2; k <= GL_N; k++) {
        const p2 = ((2 * k - 1) * z * p1 - (k - 1) * p0) / k;
        p0 = p1;
        p1 = p2;
      }
      dp = (GL_N * (z * p1 - p0)) / (z * z - 1);
      const dz = p1 / dp;
      z -= dz;
      if (Math.abs(dz) < 1e-16) break;
    }
    x.push(z);
    w.push(2 / ((1 - z * z) * dp * dp));
  }
  return { x, w };
})();

/** ∫ f over [a, b] by composite 20-point Gauss–Legendre on 8 panels. */
function integrate(f: (x: number) => number, a: number, b: number): number {
  if (!(b > a)) return 0;
  const step = (b - a) / GL_PANELS;
  let sum = 0;
  for (let p = 0; p < GL_PANELS; p++) {
    const mid = a + (p + 0.5) * step;
    const half = step / 2;
    for (let i = 0; i < GL_N; i++) sum += GL.w[i]! * f(mid + half * GL.x[i]!) * half;
  }
  return sum;
}

// ── Shapes (inside surface of the dish, z measured from the apex, 0 … h) ─────────────────────────────

type Shape =
  | { kind: 'sphere'; R: number; h: number }
  | { kind: 'ellipsoid'; a: number; b: number; h: number }
  | {
      kind: 'tori';
      R: number;
      h: number;
      Rc: number;
      rk: number;
      c: number;
      sinA: number;
      cosA: number;
      zk: number;
    }
  | { kind: 'flat'; R: number; h: 0 };

function toriShape(R: number, Rc: number, rk: number): Shape {
  const c = R - rk;
  const sinA = Rc - rk > 0 ? Math.min(1, c / (Rc - rk)) : 0;
  const cosA = Math.sqrt(Math.max(0, 1 - sinA * sinA));
  const h = Rc - (Rc - rk) * cosA;
  const zk = Rc * (1 - cosA);
  return { kind: 'tori', R, h, Rc, rk, c, sinA, cosA, zk };
}

function shapeOf(type: HeadType, D: number, Rc: number, rk: number): Shape {
  const R = D / 2;
  switch (type) {
    case 'head-hemi':
      return { kind: 'sphere', R, h: R };
    case 'head-ellip':
      return { kind: 'ellipsoid', a: R, b: D / 4, h: D / 4 };
    case 'head-tori':
      return toriShape(R, Rc, rk);
    case 'head-flat':
      return { kind: 'flat', R, h: 0 };
  }
}

function shapeOfGeometry(g: HeadGeometry): Shape | undefined {
  if (!(g.insideDiameterMm > 0)) return undefined;
  return shapeOf(g.type, g.insideDiameterMm, g.crownRadiusMm ?? 0, g.knuckleRadiusMm ?? 0);
}

/** ∫ over the knuckle of r² dw with r = c + √(rk² − w²), w = z − h from w1 to w2 (both ≤ 0), mm³/π. */
function knuckleR2Integral(c: number, rk: number, w1: number, w2: number): number {
  const F = (w: number): number =>
    (w * Math.sqrt(Math.max(0, rk * rk - w * w)) + rk * rk * Math.asin(Math.max(-1, Math.min(1, w / rk)))) /
    2;
  return (c * c + rk * rk) * (w2 - w1) - (w2 ** 3 - w1 ** 3) / 3 + 2 * c * (F(w2) - F(w1));
}

/** Inside volume of the dish from the apex up to height z (0 ≤ z ≤ h), mm³. */
function capVolumeMm3(s: Shape, zIn: number): number {
  const z = Math.max(0, Math.min(s.h, zIn));
  if (z === 0) return 0;
  switch (s.kind) {
    case 'sphere':
      return (PI * z * z * (3 * s.R - z)) / 3;
    case 'ellipsoid':
      return (PI * s.a * s.a * z * z * (3 * s.b - z)) / (3 * s.b * s.b);
    case 'tori': {
      if (z <= s.zk) return (PI * z * z * (3 * s.Rc - z)) / 3;
      const crown = (PI * s.zk * s.zk * (3 * s.Rc - s.zk)) / 3;
      return crown + PI * knuckleR2Integral(s.c, s.rk, s.zk - s.h, z - s.h);
    }
    case 'flat':
      return 0;
  }
}

/** Inside radius of the dish at height z from the apex, mm. */
function radiusAt(s: Shape, z: number): number {
  switch (s.kind) {
    case 'sphere':
      return Math.sqrt(Math.max(0, 2 * s.R * z - z * z));
    case 'ellipsoid':
      return s.a * Math.sqrt(Math.max(0, (2 * z) / s.b - (z * z) / (s.b * s.b)));
    case 'tori':
      if (z <= s.zk) return Math.sqrt(Math.max(0, 2 * s.Rc * z - z * z));
      return s.c + Math.sqrt(Math.max(0, s.rk * s.rk - (z - s.h) ** 2));
    case 'flat':
      return s.R;
  }
}

/** Height from the apex at which the inside radius is r (0 ≤ r ≤ R), mm. */
function heightAtRadius(s: Shape, r: number): number {
  switch (s.kind) {
    case 'sphere':
      return s.R - Math.sqrt(Math.max(0, s.R * s.R - r * r));
    case 'ellipsoid':
      return s.b * (1 - Math.sqrt(Math.max(0, 1 - (r * r) / (s.a * s.a))));
    case 'tori':
      if (r <= s.Rc * s.sinA) return s.Rc - Math.sqrt(Math.max(0, s.Rc * s.Rc - r * r));
      return s.h - Math.sqrt(Math.max(0, s.rk * s.rk - (r - s.c) ** 2));
    case 'flat':
      return 0;
  }
}

/** Area of the surface offset by u from the inside surface of the dish, mm² (u = 0: inside, t: outside). */
function offsetAreaMm2(s: Shape, u: number): number {
  switch (s.kind) {
    case 'sphere':
      return 2 * PI * (s.R + u) ** 2;
    case 'flat':
      return PI * s.R * s.R;
    case 'tori': {
      const alpha = Math.asin(s.sinA);
      const crown = 2 * PI * (s.Rc + u) ** 2 * (1 - s.cosA);
      const knuckle = 2 * PI * (s.rk + u) * (s.c * (PI / 2 - alpha) + (s.rk + u) * s.cosA);
      return crown + knuckle;
    }
    case 'ellipsoid': {
      // Meridian P(θ) = (a·cos θ, b·sin θ), θ = 0 at the tangent line; outward unit normal (b·cos θ, a·sin θ)/w,
      // w = √(b²cos²θ + a²sin²θ). Offset curve: r = a·cos θ + u·b·cos θ/w, speed = w + u·a·b/w².
      const { a, b } = s;
      return integrate(
        (th) => {
          const cos = Math.cos(th);
          const sin = Math.sin(th);
          const w = Math.sqrt(b * b * cos * cos + a * a * sin * sin);
          return 2 * PI * (a * cos + (u * b * cos) / w) * (w + (u * a * b) / (w * w));
        },
        0,
        PI / 2,
      );
    }
  }
}

/**
 * Area of the dish surface offset by `uMm` from the inside surface, mm². Quadratic in u (Steiner):
 * A(u) = A₀ + 2·M·u + 2π·u² for every dished head. Exposed for tests; 0 for an invalid head.
 */
export function headOffsetAreaMm2(g: HeadGeometry, uMm: number): number {
  const s = shapeOfGeometry(g);
  return s ? offsetAreaMm2(s, uMm) : 0;
}

// ── headGeometry ──────────────────────────────────────────────────────────────────────────────────────

const TYPE_LABEL: Record<HeadType, string> = {
  'head-hemi': 'hemispherical head',
  'head-ellip': '2:1 ellipsoidal head',
  'head-tori': 'torispherical head',
  'head-flat': 'flat head',
};

const ZERO: HeadMeasures = Object.freeze({
  areaInsideM2: 0,
  areaOutsideM2: 0,
  areaMidM2: 0,
  volumeM3: 0,
  solidVolumeM3: 0,
}) as HeadMeasures;

/** Collects input problems for one head or stack segment. */
class Check {
  readonly diagnostics: Diagnostic[] = [];
  constructor(
    private readonly sourceId: string | undefined,
    private readonly prefix: string,
    private readonly what: string,
  ) {}

  fail(code: string, path: string, message: string, severity: Diagnostic['severity'] = 'error'): void {
    this.diagnostics.push({
      severity,
      code,
      message: `${this.what}: ${message}`,
      ...(this.sourceId === undefined ? {} : { sourceId: this.sourceId }),
      path: this.prefix + path,
    });
  }

  /** A finite, non-negative number; `undefined` when absent (and optional) or after reporting a problem. */
  num(name: string, v: unknown, optional = false): number | undefined {
    if (v === undefined) {
      if (!optional) this.fail('geometry.param-missing', name, `${name} is missing.`);
      return undefined;
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.fail('geometry.param-invalid', name, `${name} must be a finite number.`);
      return undefined;
    }
    if (v < 0) {
      this.fail('geometry.param-negative', name, `${name} must not be negative (got ${v}).`);
      return undefined;
    }
    return v;
  }

  get hasErrors(): boolean {
    return this.diagnostics.some((d) => d.severity === 'error');
  }
}

/** Smallest plate in the series ≥ t (with a 10⁻⁹ mm slack); `undefined` when t is above the series. */
function roundUpToSeries(t: number, series: readonly number[]): number | undefined {
  for (const p of series) if (p >= t - 1e-9) return p;
  return undefined;
}

/**
 * Finished geometry, inside volume and blank of one head (KERNEL §2, ADR-0020). Dimensions in mm; areas m²,
 * volumes m³. The finished material volume is exact for the inside surface offset by t (Simpson on the
 * quadratic A(u)); the straight flange is a cylinder of length sf at the head diameter. The blank diameter
 * and ordered thickness are approximations (flagged in the basis). Invalid input → zeros + diagnostics.
 */
export function headGeometry(input: HeadInput, options: HeadOptions = {}): HeadGeometry {
  const type = input.type;
  const chk = new Check(options.sourceId, '', HEAD_TYPES.includes(type) ? TYPE_LABEL[type] : 'head');
  if (!HEAD_TYPES.includes(type)) {
    chk.fail(
      'geometry.param-invalid',
      'type',
      `type must be one of ${HEAD_TYPES.join(', ')} (got "${String(type)}").`,
    );
  }
  const dIn = chk.num('diameter', input.diameter);
  const t = chk.num('thickness', input.thickness);
  const sf = chk.num('straightFlange', input.straightFlange, true) ?? 0;
  const isTori = type === 'head-tori';
  const rcIn = isTori ? chk.num('crownRadius', input.crownRadius, true) : undefined;
  const rkIn = isTori ? chk.num('knuckleRadius', input.knuckleRadius, true) : undefined;
  const basis = input.basis ?? 'ID';
  if (basis !== 'ID' && basis !== 'OD') {
    chk.fail('geometry.param-invalid', 'basis', `basis must be "ID" or "OD" (got "${String(basis)}").`);
  }

  const blank: HeadBlankFactors = { ...DEFAULT_HEAD_BLANK, ...options.blank };
  if (!(blank.thinningPct >= 0 && blank.thinningPct < 1)) {
    chk.fail(
      'geometry.param-invalid',
      'blank.thinningPct',
      `thinning must be a fraction 0 … < 1 (got ${blank.thinningPct}).`,
    );
  }

  let D = 0;
  if (t !== undefined && t === 0)
    chk.fail('geometry.invalid', 'thickness', 'thickness must be greater than 0.');
  if (dIn !== undefined && t !== undefined) {
    D = basis === 'OD' ? dIn - 2 * t : dIn;
    if (!(D > 0)) {
      chk.fail(
        'geometry.invalid',
        'diameter',
        `inside diameter must be greater than 0 (OD ${fmtDim(dIn)} ≤ 2·t).`,
      );
    }
  }
  const R = D / 2;
  const Rc = isTori ? (rcIn ?? D) : 0;
  const rk = isTori ? (rkIn ?? 0.06 * D) : 0;
  if (isTori && D > 0) {
    if (rcIn !== undefined && Rc < R) {
      chk.fail(
        'geometry.invalid',
        'crownRadius',
        `crown radius ${fmtDim(Rc)} is smaller than D/2 = ${fmtDim(R)}.`,
      );
    }
    if (rkIn !== undefined && rk > R) {
      chk.fail(
        'geometry.invalid',
        'knuckleRadius',
        `knuckle radius ${fmtDim(rk)} is larger than D/2 = ${fmtDim(R)}.`,
      );
    }
  }

  const empty = (): HeadGeometry => ({
    type,
    insideDiameterMm: 0,
    thicknessMm: t ?? 0,
    straightFlangeMm: sf,
    depthMm: 0,
    outsideDepthMm: 0,
    dish: { ...ZERO },
    straightFlange: { ...ZERO },
    areaInsideM2: 0,
    areaOutsideM2: 0,
    volumeM3: 0,
    solidVolumeM3: 0,
    blankDiameterMm: 0,
    orderedThicknessMm: 0,
    blankSolidVolumeM3: 0,
    basis: `${TYPE_LABEL[type] ?? 'head'}: invalid input`,
    diagnostics: chk.diagnostics,
  });
  if (chk.hasErrors || t === undefined || dIn === undefined) return empty();

  const s = shapeOf(type, D, Rc, rk);
  const A0 = offsetAreaMm2(s, 0);
  const Am = offsetAreaMm2(s, t / 2);
  const At = offsetAreaMm2(s, t);
  const dish: HeadMeasures = {
    areaInsideM2: A0 * MM2,
    areaOutsideM2: At * MM2,
    areaMidM2: Am * MM2,
    volumeM3: capVolumeMm3(s, s.h) * MM3,
    solidVolumeM3: ((t * (A0 + 4 * Am + At)) / 6) * MM3,
  };
  const flange: HeadMeasures = {
    areaInsideM2: PI * D * sf * MM2,
    areaOutsideM2: PI * (D + 2 * t) * sf * MM2,
    areaMidM2: PI * (D + t) * sf * MM2,
    volumeM3: PI * R * R * sf * MM3,
    solidVolumeM3: PI * (D + t) * sf * t * MM3,
  };

  // Blank diameter (KERNEL §2 approximations) and ordered thickness.
  let blankD: number;
  let blankRule: string;
  switch (type) {
    case 'head-hemi':
      blankD =
        Math.sqrt(((4 / PI) * (dish.areaMidM2 + flange.areaMidM2) * (1 + blank.thinningPct)) / MM2) +
        blank.extraMm;
      blankRule = 'area = mid area × (1 + thinning)';
      break;
    case 'head-ellip':
      blankD = blank.ellipFactor * D + 2 * sf + blank.extraMm;
      blankRule = `${fmtDim(blank.ellipFactor)}·D + 2·sf`;
      break;
    case 'head-tori':
      blankD = D + D / blank.toriDivisor + 2 * sf + blank.toriKnuckleFactor * rk + blank.extraMm;
      blankRule = `D + D/${fmtDim(blank.toriDivisor)} + 2·sf + ${fmtSig(blank.toriKnuckleFactor, 3)}·rk`;
      break;
    case 'head-flat':
      blankD = D + 2 * sf + blank.extraMm;
      blankRule = 'D + 2·sf';
      break;
  }
  if (blank.extraMm !== 0) blankRule += ` + ${fmtDim(blank.extraMm)}`;
  const thin = type === 'head-flat' ? 0 : blank.thinningPct;
  const tThin = t / (1 - thin);
  let tOrdered = tThin;
  if (options.plateSeriesMm && options.plateSeriesMm.length > 0) {
    const p = roundUpToSeries(tThin, options.plateSeriesMm);
    if (p === undefined) {
      chk.fail(
        'geometry.plate-series-exceeded',
        'thickness',
        `ordered thickness ${fmtSig(tThin)} mm is above the plate series; not rounded.`,
        'warning',
      );
    } else tOrdered = p;
  }

  const radii = isTori ? ` (Rc ${fmtDim(Rc)}, rk ${fmtDim(rk)})` : '';
  const sfText = sf > 0 ? `, sf ${fmtDim(sf)}` : '';
  const thinText = thin > 0 ? `, t/${fmtSig(1 - thin)}` : '';
  const basisText =
    `${TYPE_LABEL[type]}${radii} ${basis} ${fmtDim(dIn)} × t ${fmtDim(t)}${sfText} mm: ` +
    `depth ${fmtSig(s.h)} mm, mid area ${fmtSig(dish.areaMidM2 + flange.areaMidM2)} m², ` +
    `solid ${fmtSig(dish.solidVolumeM3 + flange.solidVolumeM3)} m³; inside volume ${fmtSig(dish.volumeM3 + flange.volumeM3)} m³; ` +
    `blank Ø${fmtSig(blankD)} × t ${fmtSig(tOrdered)} mm approx. (${blankRule}${thinText})`;

  return {
    type,
    insideDiameterMm: D,
    thicknessMm: t,
    straightFlangeMm: sf,
    ...(isTori ? { crownRadiusMm: Rc, knuckleRadiusMm: rk } : {}),
    depthMm: s.h,
    outsideDepthMm: s.h + t,
    dish,
    straightFlange: flange,
    areaInsideM2: dish.areaInsideM2 + flange.areaInsideM2,
    areaOutsideM2: dish.areaOutsideM2 + flange.areaOutsideM2,
    volumeM3: dish.volumeM3 + flange.volumeM3,
    solidVolumeM3: dish.solidVolumeM3 + flange.solidVolumeM3,
    blankDiameterMm: blankD,
    orderedThicknessMm: tOrdered,
    blankSolidVolumeM3: (PI / 4) * blankD * blankD * tOrdered * MM3,
    basis: basisText,
    diagnostics: chk.diagnostics,
  };
}

// ── Partial volumes ───────────────────────────────────────────────────────────────────────────────────

/**
 * Inside volume of a dish with its axis vertical, filled from the apex to height `zMm` above it, m³
 * (KERNEL §2): sphere cap π·z²(3R − z)/3, ellipsoid segment π·a²·z²(3b − z)/(3b²), torispherical crown cap
 * then exact knuckle integral. Clamped to 0 … depth; excludes the straight flange. For a top head filled to
 * ζ above its tangent line use `volumeM3 − headVolumeFromApexM3(g, depth − ζ)`.
 */
export function headVolumeFromApexM3(g: HeadGeometry, zMm: number): number {
  const s = shapeOfGeometry(g);
  return s ? capVolumeMm3(s, zMm) * MM3 : 0;
}

/**
 * Area of a circle of radius `rMm` below a horizontal line `levelMm` above its lowest point, mm²:
 * r²·acos(−s/r) + s·√(r² − s²) with s = level − r. Clamped to 0 … πr².
 */
export function circleSegmentAreaMm2(rMm: number, levelMm: number): number {
  return segmentBelow(rMm, levelMm - rMm);
}

/** Area of a circle of radius r below the line at signed height s from its centre, mm². */
function segmentBelow(r: number, s: number): number {
  if (!(r > 0) || s <= -r) return 0;
  if (s >= r) return PI * r * r;
  return r * r * Math.acos(-s / r) + s * Math.sqrt(r * r - s * s);
}

/**
 * Inside volume below a level of a frustum lying with its axis horizontal and its bottom line level (an
 * eccentric, flat-bottom cone such as a kettle reboiler's, KERNEL §2.1), m³. End radii `r1Mm`, `r2Mm` (inside),
 * length `lengthMm`, level `levelMm` from the bottom line. Cross-sections are circles of radius r(x), linear in
 * x, standing on the bottom line, so V = L/(r2 − r1)·∫ A(r, y) dr with A the circle segment below y. Closed form:
 * G(r) = πr³/3 while the circle is under the level (r ≤ y/2), else F(r) = (r³/3)·acos(1 − y/r) − w^{5/2}/(12y²)
 * + (2/9)·w^{3/2} + y²·w^{1/2}/12 with w = 2yr − y² (G is continuous at r = y/2). Equal radii: A(r, y)·L.
 * Its full volume equals the right frustum's, πL(r1² + r1·r2 + r2²)/3 (Cavalieri).
 */
export function horizontalFrustumVolumeM3(
  r1Mm: number,
  r2Mm: number,
  lengthMm: number,
  levelMm: number,
): number {
  const y = levelMm;
  if (!(lengthMm > 0) || !(y > 0) || !(r1Mm > 0) || !(r2Mm > 0)) return 0;
  if (Math.abs(r2Mm - r1Mm) <= 1e-9 * Math.max(r1Mm, r2Mm)) {
    return segmentBelow(r1Mm, y - r1Mm) * lengthMm * MM3;
  }
  const G = (r: number): number => {
    if (r <= y / 2) return (PI * r * r * r) / 3;
    const w = 2 * y * r - y * y;
    const sw = Math.sqrt(w);
    return (
      ((r * r * r) / 3) * Math.acos(1 - y / r) -
      (w * w * sw) / (12 * y * y) +
      (2 / 9) * w * sw +
      (y * y * sw) / 12
    );
  };
  return (lengthMm / (r2Mm - r1Mm)) * (G(r2Mm) - G(r1Mm)) * MM3;
}

/**
 * Inside volume below a level of a frustum lying with its axis horizontal, concentric (a reducer in a horizontal
 * vessel, KERNEL §2.1, ADR-0099), m³. End radii `r1Mm`, `r2Mm` (inside), length `lengthMm`, level `levelMm` from
 * the bottom of the larger end (the axis is at R = max(r1, r2); s = level − R). Cross-sections are circles of
 * radius r(x), linear in x, centred on the axis, so V = L/(r2 − r1)·∫ A(r, s) dr with A = r²·acos(−s/r) + s·√(r² − s²)
 * the circle segment below the level. Closed form: G(r) = πr³/3 (s > 0) or 0 (s ≤ 0) while the circle is wholly
 * below or above the level (r ≤ |s|), else (r³/3)·acos(−s/r) + (2s/3)·r·√w − (s³/3)·ln((r + √w)/|s|) with
 * w = r² − s² (the log term vanishes at s = 0; G is continuous at r = |s|). Equal radii: A(r, s)·L. Full (level
 * ≥ 2R): the right frustum's πL(r1² + r1·r2 + r2²)/3.
 */
export function horizontalConcentricFrustumVolumeM3(
  r1Mm: number,
  r2Mm: number,
  lengthMm: number,
  levelMm: number,
): number {
  if (!(lengthMm > 0) || !(r1Mm > 0) || !(r2Mm > 0) || !(levelMm > 0)) return 0;
  const R = Math.max(r1Mm, r2Mm);
  const s = Math.min(levelMm, 2 * R) - R;
  if (Math.abs(r2Mm - r1Mm) <= 1e-9 * R) return segmentBelow(r1Mm, s) * lengthMm * MM3;
  const as = Math.abs(s);
  const G = (r: number): number => {
    if (r <= as) return s > 0 ? (PI * r * r * r) / 3 : 0;
    const sw = Math.sqrt(r * r - s * s);
    let v = ((r * r * r) / 3) * Math.acos(-s / r) + ((2 * s) / 3) * r * sw;
    if (s !== 0) v -= ((s * s * s) / 3) * Math.log((r + sw) / as);
    return v;
  };
  return (lengthMm / (r2Mm - r1Mm)) * (G(r2Mm) - G(r1Mm)) * MM3;
}

/**
 * Inside volume of a dish with its axis horizontal, below a level `levelMm` measured from the bottom of the
 * inside diameter (0 … D), m³ (KERNEL §2). Hemisphere: π·y²(3R − y)/6; 2:1 ellipsoid: that × h/R;
 * torispherical: ∫₀ʰ segment(r(z), y − R) dz by Gauss–Legendre, split where r(z) = |y − R| with a z = z_b + v²
 * substitution so the square-root edge integrates exactly (error far below the 0.1 % KERNEL §2 asks).
 */
export function headHorizontalVolumeM3(g: HeadGeometry, levelMm: number): number {
  const s = shapeOfGeometry(g);
  if (!s || s.kind === 'flat') return 0;
  const R = g.insideDiameterMm / 2;
  if (levelMm <= 0) return 0;
  if (levelMm >= 2 * R) return capVolumeMm3(s, s.h) * MM3;
  const y = levelMm;
  if (s.kind === 'sphere') return ((PI * y * y * (3 * R - y)) / 6) * MM3;
  if (s.kind === 'ellipsoid') return (s.h / R) * ((PI * y * y * (3 * R - y)) / 6) * MM3;

  const off = y - R;
  const zb = heightAtRadius(s, Math.abs(off));
  // Near the apex (z < z_b) the whole cross-section is above (off < 0) or below (off > 0) the level.
  let v = off > 0 ? capVolumeMm3(s, zb) : 0;
  const f = (z: number): number => segmentBelow(radiusAt(s, z), off);
  const breaks = [zb];
  if (s.zk > zb && s.zk < s.h) breaks.push(s.zk);
  breaks.push(s.h);
  // First interval with z = z_b + u², dz = 2u du.
  const first = breaks[1]!;
  v += integrate((u) => f(zb + u * u) * 2 * u, 0, Math.sqrt(Math.max(0, first - zb)));
  for (let i = 1; i + 1 < breaks.length; i++) v += integrate(f, breaks[i]!, breaks[i + 1]!);
  return v * MM3;
}

/** Inside radius of a stack piece at axial position x (within the piece), mm. */
function pieceRadius(p: Piece, x: number): number {
  switch (p.kind) {
    case 'cyl':
      return p.r;
    case 'cone': {
      const len = p.to - p.from;
      return len > 0 ? p.r1 + ((p.r2 - p.r1) * (x - p.from)) / len : Math.max(p.r1, p.r2);
    }
    case 'dish-bottom':
      return radiusAt(p.s, x - p.from);
    case 'dish-top':
      return radiusAt(p.s, p.to - x);
  }
}

/**
 * Centroid of a stack's inside space below `level` (KERNEL §16.14, ADR-0111), by slices across the axis integrated
 * along it (composite Gauss–Legendre per piece). Vertical: each slice a full disc πr² up to the level. Horizontal:
 * each slice the circle segment below the level (`circleSegmentBelow`), its circle centred on the axis of the largest
 * ID, or with `flat` standing on the bottom line (centre r above it); `upMm` is measured from the axis of the largest
 * ID (R_max above the bottom). The volumes are the slices', so the centroid is a ratio of moments: well within 0.1 % of
 * the length of the exact head and cone shapes. Axial mm in the stack's coordinate; `undefined` when empty.
 */
function stackCentroid(
  pieces: readonly Piece[],
  horizontal: boolean,
  flat: boolean,
  level: number,
): { axialMm: number; upMm: number } | undefined {
  let R = 0;
  for (const p of pieces) {
    if (p.kind === 'cyl') R = Math.max(R, p.r);
    else if (p.kind === 'cone') R = Math.max(R, p.r1, p.r2);
    else R = Math.max(R, p.g.insideDiameterMm / 2);
  }
  let vol = 0;
  let mx = 0;
  let my = 0;
  for (const p of pieces) {
    const to = horizontal ? p.to : Math.min(p.to, level);
    if (!(to > p.from)) continue;
    // Centre of a slice's circle above the bottom line: on the common axis, or its own radius on a flat bottom.
    const own = p.kind === 'cyl' ? p.r : p.kind === 'cone' ? 0 : p.g.insideDiameterMm / 2;
    const area = (x: number): { a: number; m: number } => {
      const r = pieceRadius(p, x);
      if (!horizontal) return { a: PI * r * r, m: 0 };
      const centre = flat ? (p.kind === 'cone' ? r : own) : R;
      const seg = circleSegmentBelow(r, level - centre);
      return { a: seg.areaMm2, m: seg.momentMm3 + (centre - R) * seg.areaMm2 };
    };
    vol += integrateGL((x) => area(x).a, p.from, to);
    mx += integrateGL((x) => x * area(x).a, p.from, to);
    my += integrateGL((x) => area(x).m, p.from, to);
  }
  return vol > 0 ? { axialMm: mx / vol, upMm: my / vol } : undefined;
}

// ── Whole-vessel compartment ──────────────────────────────────────────────────────────────────────────

/** One element of an axisymmetric vessel stack, bottom→top (vertical) or left→right (horizontal). */
export type StackSegment =
  | { kind: 'head'; head: HeadInput }
  | { kind: 'cylinder'; diameter: number; basis?: 'ID' | 'OD' | undefined; thickness: number; length: number }
  | {
      kind: 'cone';
      /** Diameter at the start (bottom / left) end, mm. */
      diameter: number;
      /** Diameter at the end (top / right) end, mm. */
      diameter2: number;
      basis?: 'ID' | 'OD' | undefined;
      thickness: number;
      length: number;
    };

export interface VesselStack {
  orientation: 'vertical' | 'horizontal';
  /**
   * Horizontal only. `axis` (default): every element on one axis (concentric), meeting at each joint (a change of
   * diameter is a cone, ADR-0099); levels from the bottom of the largest ID. `flat`: the elements may differ in
   * diameter freely; every element stands on one bottom line (an eccentric, flat-bottom stack such as a kettle
   * reboiler's shell side) and levels run from that line to the largest ID.
   */
  bottom?: 'axis' | 'flat' | undefined;
  segments: readonly StackSegment[];
  /** Shown in liquid diagnostics (default `whole vessel`). */
  label?: string | undefined;
}

/** Structurally a `buckets/` `Compartment`. */
export interface VesselCompartment {
  label?: string | undefined;
  fullVolumeM3: number;
  levelRangeMm: { min: number; max: number };
  volumeAtLevelM3: (levelMm: number) => number;
  /**
   * Centroid of the inside space below a level (KERNEL §16.14, ADR-0111), in the stack's own axial coordinate (the
   * first segment's tangent line or start at 0, as the pieces are laid out) and `upMm` above the axis of the largest
   * ID (horizontal; vertical 0), mm. `undefined` when nothing is below the level.
   */
  centroidAtLevelMm: (levelMm: number) => { axialMm: number; upMm: number } | undefined;
}

export interface VesselCompartmentResult {
  /** Undefined when any segment has an error. */
  compartment?: VesselCompartment;
  /** Head geometry per head segment, by segment index. */
  heads: Record<number, HeadGeometry>;
  diagnostics: Diagnostic[];
}

type Piece =
  | { kind: 'dish-bottom' | 'dish-top'; from: number; to: number; g: HeadGeometry; s: Shape }
  | { kind: 'cyl'; from: number; to: number; r: number }
  | { kind: 'cone'; from: number; to: number; r1: number; r2: number };

/**
 * Liquid compartment of a whole vessel (KERNEL §2 partial volumes, §8.1 `Compartment`). A head's straight flange
 * is a cylinder on the shell side of its dish. The first segment, if a head, faces down (left); any later head faces
 * up (right): straight flange, then dish. A head between other segments divides the stack (ADR-0099, info
 * `geometry.stack-divider`): its dish closes the space before it, the next segment starts at its outside apex
 * (depth + t), and its metal holds nothing; the compartment is every space below the level, so a full fill fills both.
 * Vertical: level from the bottom tangent line (range −h_bottom … top apex), dishes, cylinders and cones exactly.
 * Horizontal (`axis`): one axis, levels from the bottom of the largest ID (0 … D_max); each element at its own level
 * y − (R_max − r): circle segment × length, `headHorizontalVolumeM3`, cones `horizontalConcentricFrustumVolumeM3`;
 * adjacent elements must meet at one inside diameter. `bottom: 'flat'`: diameters may differ, every element stands
 * on one bottom line, cones are `horizontalFrustumVolumeM3`, levels 0 … the largest ID. Problems →
 * `geometry.stack-invalid` / param diagnostics, no compartment.
 */
export function vesselCompartment(
  stack: VesselStack,
  options: { sourceId?: string | undefined; head?: HeadOptions | undefined } = {},
): VesselCompartmentResult {
  const diagnostics: Diagnostic[] = [];
  const heads: Record<number, HeadGeometry> = {};
  const fail = (path: string, message: string): void => {
    diagnostics.push({
      severity: 'error',
      code: 'geometry.stack-invalid',
      message: `vessel stack: ${message}`,
      ...(options.sourceId === undefined ? {} : { sourceId: options.sourceId }),
      path,
    });
  };
  const segs = stack.segments;
  if (segs.length === 0) {
    fail('segments', 'no segments.');
    return { heads, diagnostics };
  }
  const horizontal = stack.orientation === 'horizontal';
  const flat = horizontal && stack.bottom === 'flat';
  const pieces: Piece[] = [];
  let at = 0;
  // Horizontal, one axis: the inside diameter at the end of the previous element, to check each joint.
  let endD: number | undefined;
  const checkD = (i: number, startD: number, nextEndD: number): void => {
    if (!horizontal || flat) return;
    if (endD !== undefined && Math.abs(startD - endD) > 1e-6 * endD) {
      fail(
        `segments.${i}`,
        `a horizontal vessel's elements must meet at one inside diameter (${fmtDim(startD)} ≠ ${fmtDim(endD)}); a change of diameter needs a cone.`,
      );
    }
    endD = nextEndD;
  };

  segs.forEach((seg, i) => {
    const prefix = `segments.${i}.`;
    if (seg.kind === 'head') {
      const g = headGeometry(seg.head, { ...options.head, sourceId: options.sourceId });
      heads[i] = g;
      for (const d of g.diagnostics) diagnostics.push({ ...d, path: `${prefix}head.${d.path ?? ''}` });
      if (g.diagnostics.some((d) => d.severity === 'error')) return;
      const isFirst = i === 0;
      const isLast = i === segs.length - 1 && i > 0;
      checkD(i, g.insideDiameterMm, g.insideDiameterMm);
      const s = shapeOfGeometry(g)!;
      const r = g.insideDiameterMm / 2;
      if (isFirst) {
        // A flat bottom has no depth: start at +0, not −0 (a level range printed as "−0 … H").
        pieces.push({ kind: 'dish-bottom', from: g.depthMm > 0 ? -g.depthMm : 0, to: 0, g, s });
        pieces.push({ kind: 'cyl', from: 0, to: g.straightFlangeMm, r });
        at = g.straightFlangeMm;
      } else {
        pieces.push({ kind: 'cyl', from: at, to: at + g.straightFlangeMm, r });
        at += g.straightFlangeMm;
        pieces.push({ kind: 'dish-top', from: at, to: at + g.depthMm, g, s });
        at += g.depthMm;
        if (!isLast) {
          // A divider (ADR-0099): the next segment starts at the outside apex, as in the body layout (KERNEL §16.8).
          at += g.thicknessMm;
          diagnostics.push({
            severity: 'info',
            code: 'geometry.stack-divider',
            message:
              `vessel stack: the head divides the vessel; its dish closes the space before it and the next element ` +
              `starts at its outside apex (${fmtDim(g.depthMm + g.thicknessMm)} mm past its tangent line). Liquids ` +
              `and test water count every space below the level.`,
            ...(options.sourceId === undefined ? {} : { sourceId: options.sourceId }),
            path: `segments.${i}`,
          });
        }
      }
      return;
    }
    const chk = new Check(options.sourceId, prefix, `vessel stack ${seg.kind}`);
    const d1 = chk.num('diameter', seg.diameter);
    const d2 = seg.kind === 'cone' ? chk.num('diameter2', seg.diameter2) : d1;
    const t = chk.num('thickness', seg.thickness);
    const len = chk.num('length', seg.length);
    const basis = seg.basis ?? 'ID';
    diagnostics.push(...chk.diagnostics);
    if (chk.hasErrors || d1 === undefined || d2 === undefined || t === undefined || len === undefined) return;
    const id1 = basis === 'OD' ? d1 - 2 * t : d1;
    const id2 = basis === 'OD' ? d2 - 2 * t : d2;
    if (!(id1 > 0) || !(id2 > 0)) {
      fail(`${prefix}diameter`, 'inside diameter must be greater than 0.');
      return;
    }
    checkD(i, id1, id2);
    if (seg.kind === 'cone') pieces.push({ kind: 'cone', from: at, to: at + len, r1: id1 / 2, r2: id2 / 2 });
    else pieces.push({ kind: 'cyl', from: at, to: at + len, r: id1 / 2 });
    at += len;
  });

  if (diagnostics.some((d) => d.severity === 'error')) return { heads, diagnostics };

  let volumeAtLevelM3: (level: number) => number;
  let levelRangeMm: { min: number; max: number };
  if (horizontal) {
    // Flat bottom: every element on the bottom line (offset 0). One axis: an element of radius r sits R − r up.
    let D = 0;
    for (const p of pieces) {
      if (p.kind === 'cyl') D = Math.max(D, 2 * p.r);
      else if (p.kind === 'cone') D = Math.max(D, 2 * p.r1, 2 * p.r2);
      else D = Math.max(D, p.g.insideDiameterMm);
    }
    const R = D / 2;
    const lift = (r: number): number => (flat ? 0 : R - r);
    levelRangeMm = { min: 0, max: D };
    volumeAtLevelM3 = (level) => {
      const y = Math.max(0, Math.min(D, level));
      let v = 0;
      for (const p of pieces) {
        const len = p.to - p.from;
        if (p.kind === 'cyl') v += segmentBelow(p.r, y - lift(p.r) - p.r) * len * MM3;
        else if (p.kind === 'cone') {
          const own = y - lift(Math.max(p.r1, p.r2));
          v += flat
            ? horizontalFrustumVolumeM3(p.r1, p.r2, len, own)
            : horizontalConcentricFrustumVolumeM3(p.r1, p.r2, len, own);
        } else v += headHorizontalVolumeM3(p.g, y - lift(p.g.insideDiameterMm / 2));
      }
      return v;
    };
  } else {
    levelRangeMm = { min: pieces[0]!.from, max: pieces[pieces.length - 1]!.to };
    volumeAtLevelM3 = (level) => {
      let v = 0;
      for (const p of pieces) {
        const x = Math.max(0, Math.min(p.to - p.from, level - p.from));
        switch (p.kind) {
          case 'dish-bottom':
            v += capVolumeMm3(p.s, x);
            break;
          case 'dish-top':
            v += capVolumeMm3(p.s, p.s.h) - capVolumeMm3(p.s, p.s.h - x);
            break;
          case 'cyl':
            v += PI * p.r * p.r * x;
            break;
          case 'cone': {
            const len = p.to - p.from;
            const rx = len > 0 ? p.r1 + ((p.r2 - p.r1) * x) / len : p.r1;
            v += (PI * x * (p.r1 * p.r1 + p.r1 * rx + rx * rx)) / 3;
            break;
          }
        }
      }
      return v * MM3;
    };
  }
  return {
    compartment: {
      label: stack.label ?? 'whole vessel',
      fullVolumeM3: volumeAtLevelM3(levelRangeMm.max),
      levelRangeMm,
      volumeAtLevelM3,
      centroidAtLevelMm: (level) => stackCentroid(pieces, horizontal, flat, level),
    },
    heads,
    diagnostics,
  };
}
