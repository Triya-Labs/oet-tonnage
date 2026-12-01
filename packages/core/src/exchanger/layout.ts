// Tube layout generator and count estimator (docs/KERNEL.md §6.2, ADR-0056). Pure geometry on the
// tubesheet face: origin on the shell axis, y up (towards the inlet nozzle and impingement plate), mm.
// The generator places tube centres on the pitch lattice inside the centre limit (OTL − OD), outside the
// pass-partition lanes and below the impingement plate; the area formula is its test oracle and the
// fallback for layouts too large to enumerate.
import type { Diagnostic } from '../model/lines';

export type TubeLayoutDeg = 30 | 45 | 60 | 90;

/** Inputs of the layout (all lengths mm). */
export interface TubeLayoutInput {
  /** Outer tube limit: diameter of the circle the outermost tubes' outer surfaces touch. */
  otlMm: number;
  tubeOdMm: number;
  /** Centre-to-centre tube pitch. */
  pitchMm: number;
  /** TEMA layout angle: 30 triangular, 60 rotated triangular, 90 square, 45 rotated square. */
  layoutDeg: TubeLayoutDeg;
  passes: number;
  uTube: boolean;
  /** Clear width of a pass-partition lane between tube outer surfaces. */
  laneWidthMm: number;
  /** U-tubes: smallest bend centre-line radius; default `minBendRadiusFactor` × OD. */
  minBendRadiusMm?: number;
  /** Impingement plate lying across the top of the bundle, its top corners on the OTL circle. */
  impingement?: { widthMm: number; thicknessMm: number };
}

/** Product defaults (ADR-0056, under review in a `needs-human` issue). */
export const DEFAULT_TUBE_LAYOUT = {
  /** Clear pass-partition lane between tube surfaces, mm. */
  laneWidthMm: 16,
  /** Smallest U-bend centre-line radius as a multiple of tube OD. */
  minBendRadiusFactor: 1.5,
  /** Above this many holes (by the formula) the estimator uses the formula instead of enumerating. */
  maxLayoutHoles: 50_000,
} as const;

/** A lane: tube centres closer than `halfWidthMm` to its centre line are excluded. */
export interface TubeLane {
  /** `h`: the line y = offset; `v`: the line x = offset. */
  axis: 'h' | 'v';
  offsetMm: number;
  halfWidthMm: number;
  /** `u-bend`: the centre lane U-tubes bend across. */
  role: 'pass' | 'u-bend';
}

export interface TubeHole {
  x: number;
  y: number;
  /** Index into `compartmentHoles`. */
  compartment: number;
}

export interface TubeLayout {
  /** Hole centres, mm (preview data). */
  holes: TubeHole[];
  /** Tubesheet holes. */
  holeCount: number;
  /** Tubes: holes for straight tubes, holes / 2 for U-tubes. */
  tubeCount: number;
  /** Holes per lane-bounded compartment: top band first, each band left → right. */
  compartmentHoles: number[];
  lanes: TubeLane[];
  /** Centre limit diameter = OTL − OD, mm. */
  ctlMm: number;
  otlMm: number;
  /** Tube centres above this y are removed for the impingement plate, mm. */
  impingementCutMm?: number;
  uTube?: {
    /** Holes per leg side (= U-tubes). */
    legHoles: number;
    minBendRadiusMm: number;
    maxBendRadiusMm: number;
    meanBendRadiusMm: number;
    /** Σ π·R over all U-tubes (centre line of the bends), mm. */
    bendLengthTotalMm: number;
  };
}

const EPS = 1e-9;

interface Lattice {
  /** `h`: rows run along x, spaced along y; `v`: rows run along y. */
  rows: 'h' | 'v';
  /** Spacing along a row. */
  a: number;
  /** Spacing between rows. */
  b: number;
  /** Odd rows shifted by a/2. */
  shifted: boolean;
}

/** Lattice of a TEMA layout angle (TEMA RCB-2.4, flow vertical): unit cell a·b = p²·(√3/2 or 1). */
function lattice(layoutDeg: TubeLayoutDeg, p: number): Lattice {
  switch (layoutDeg) {
    case 30:
      return { rows: 'h', a: p, b: (p * Math.sqrt(3)) / 2, shifted: true };
    case 60:
      return { rows: 'v', a: p, b: (p * Math.sqrt(3)) / 2, shifted: true };
    case 45:
      return { rows: 'h', a: p * Math.SQRT2, b: (p * Math.SQRT2) / 2, shifted: true };
    case 90:
      return { rows: 'h', a: p, b: p, shifted: false };
  }
}

function minBendRadius(input: TubeLayoutInput): number {
  return input.minBendRadiusMm ?? DEFAULT_TUBE_LAYOUT.minBendRadiusFactor * input.tubeOdMm;
}

/**
 * Offsets d₁ > d₂ > … of the k − 1 chords that cut a circle of radius r into k bands of equal area (KERNEL §6.2):
 * segmentArea(r, dᵢ) = i·πr²/k, by bisection; mirrored so the set is symmetric (k even → 0 in the middle). mm.
 */
export function equalAreaOffsets(r: number, k: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < k; i++) {
    if (2 * i === k) {
      out.push(0);
      continue;
    }
    if (2 * i > k) {
      out.push(-out[k - 1 - i]!);
      continue;
    }
    const target = (i * Math.PI * r * r) / k;
    let lo = 0;
    let hi = r;
    for (let it = 0; it < 80; it++) {
      const m = (lo + hi) / 2;
      if (segmentArea(r, m) > target) lo = m;
      else hi = m;
    }
    out.push(clean((lo + hi) / 2));
  }
  return out;
}

/**
 * Pass-partition lanes (KERNEL §6.2, ADR-0056, ADR-0065). Rc = (OTL − OD)/2.
 * - 1 pass: none.
 * - 2 passes, and U-tubes with any even count: a horizontal centre lane plus passes/2 − 1 vertical lanes at
 *   x = −Rc + i·2Rc/(passes/2) (U-tubes bend across the centre lane).
 * - Straight tubes, even passes ≥ 4: passes/2 − 1 horizontal lanes that cut the centre circle into passes/2
 *   bands of equal area (`equalAreaOffsets`), plus a vertical centre lane: 4 = quadrants, 6 = 3 × 2, 8 = 4 × 2.
 * - Odd passes (straight tubes only): passes − 1 vertical lanes at x = −Rc + i·2Rc/passes.
 * Half width (centre exclusion) = lane/2 + OD/2; the U-bend lane's is max(lane/2 + OD/2, min bend radius).
 * Horizontal lanes come first, top to bottom. mm.
 */
export function tubeLanes(input: TubeLayoutInput): TubeLane[] {
  const rc = (input.otlMm - input.tubeOdMm) / 2;
  const half = input.laneWidthMm / 2 + input.tubeOdMm / 2;
  const n = input.passes;
  const lanes: TubeLane[] = [];
  if (n <= 1) return lanes;
  const vertical = (bands: number) => {
    for (let i = 1; i < bands; i++) {
      lanes.push({ axis: 'v', offsetMm: -rc + (i * 2 * rc) / bands, halfWidthMm: half, role: 'pass' });
    }
  };
  if (n % 2 === 0 && (input.uTube || n === 2)) {
    lanes.push(
      input.uTube
        ? { axis: 'h', offsetMm: 0, halfWidthMm: Math.max(half, minBendRadius(input)), role: 'u-bend' }
        : { axis: 'h', offsetMm: 0, halfWidthMm: half, role: 'pass' },
    );
    vertical(n / 2);
  } else if (n % 2 === 0) {
    for (const y of equalAreaOffsets(rc, n / 2)) {
      lanes.push({ axis: 'h', offsetMm: y, halfWidthMm: half, role: 'pass' });
    }
    lanes.push({ axis: 'v', offsetMm: 0, halfWidthMm: half, role: 'pass' });
  } else {
    vertical(n);
  }
  return lanes;
}

/** Impingement cut (KERNEL §6.2): plate top on the chord of width w of the OTL circle; centre above → out. */
function impingementCut(input: TubeLayoutInput): number | undefined {
  const imp = input.impingement;
  if (!imp) return undefined;
  const r = input.otlMm / 2;
  const w = Math.min(imp.widthMm, input.otlMm) / 2;
  return Math.sqrt(r * r - w * w) - imp.thicknessMm - input.tubeOdMm / 2;
}

/**
 * Input checks of `tubeLayout` (KERNEL §6.2), error diagnostics: `exchanger.passes-invalid`,
 * `exchanger.u-tube-passes` (odd passes), `exchanger.pitch-too-small` (pitch ≤ OD), `exchanger.otl-too-small`.
 */
export function tubeLayoutDiagnostic(input: TubeLayoutInput): Diagnostic | undefined {
  const d = (code: string, message: string, path: string): Diagnostic => ({
    severity: 'error',
    code,
    message,
    path,
  });
  if (!Number.isInteger(input.passes) || input.passes < 1)
    return d('exchanger.passes-invalid', `Tube passes must be a whole number ≥ 1.`, 'body.tubes.passes');
  if (input.uTube && input.passes % 2 !== 0)
    return d(
      'exchanger.u-tube-passes',
      `U-tubes need an even number of passes (got ${input.passes}).`,
      'body.tubes.passes',
    );
  if (!(input.pitchMm > input.tubeOdMm))
    return d(
      'exchanger.pitch-too-small',
      `Tube pitch ${input.pitchMm} mm must be larger than the tube OD ${input.tubeOdMm} mm.`,
      'body.tubes.pitch',
    );
  if (!(input.otlMm > input.tubeOdMm))
    return d(
      'exchanger.otl-too-small',
      `The outer tube limit ${input.otlMm} mm leaves no room for a ${input.tubeOdMm} mm tube.`,
      'body.tubes.od',
    );
  return undefined;
}

/** Positions with an index along one axis between optional bounds (KERNEL §6.2 anchoring). */
function positions(lo: number, hi: number, step: number, limit: number, offset: number): number[] {
  const out: number[] = [];
  const loF = Number.isFinite(lo);
  const hiF = Number.isFinite(hi);
  const min = Math.max(lo, -limit);
  const max = Math.min(hi, limit);
  if (!loF && !hiF) {
    // Centred on the axis: offset + k·step, k ∈ ℤ.
    const k0 = Math.ceil((-limit - offset) / step - EPS);
    for (let k = k0; offset + k * step <= limit + EPS; k++) out.push(offset + k * step);
  } else if (loF) {
    // Anchored at the low edge (also when bounded both sides: that packs the most tubes into the band).
    for (let v = lo + offset; v <= max + EPS; v += step) out.push(v);
  } else {
    for (let v = hi - offset; v >= min - EPS; v -= step) out.push(v);
  }
  return out;
}

/** Row index positions along the row-spacing axis with their parity (|k| from the anchor). */
function rowPositions(lo: number, hi: number, step: number, limit: number): { v: number; odd: boolean }[] {
  const raw = positions(lo, hi, step, limit, 0);
  if (!Number.isFinite(lo) && !Number.isFinite(hi))
    return raw.map((v) => ({ v, odd: Math.round(Math.abs(v) / step) % 2 === 1 }));
  return raw.map((v, i) => ({ v, odd: i % 2 === 1 }));
}

/**
 * Tube layout inside the OTL (KERNEL §6.2, ADR-0056). Each lane-bounded compartment carries its own pitch
 * lattice, anchored at the lane edges it touches (the first row a lane half width from the lane centre line),
 * centred on the axis where unbounded, at the low edge of a band bounded on both sides. A centre is kept when
 * x² + y² ≤ Rc², Rc = (OTL − OD)/2, and y ≤ the impingement cut. U-tubes keep only paired legs
 * (x, y) ↔ (x, −y) across the bend lane; bend radius = |y|. Lengths mm. Invalid input → `diagnostic`.
 */
export function tubeLayout(
  input: TubeLayoutInput,
): { ok: true; value: TubeLayout } | { ok: false; diagnostic: Diagnostic } {
  const bad = tubeLayoutDiagnostic(input);
  if (bad) return { ok: false, diagnostic: bad };
  const rc = (input.otlMm - input.tubeOdMm) / 2;
  const lat = lattice(input.layoutDeg, input.pitchMm);
  const lanes = tubeLanes(input);
  const cut = impingementCut(input);

  // Bands between lanes: y top → bottom, x left → right.
  const hLanes = lanes.filter((l) => l.axis === 'h').sort((p, q) => q.offsetMm - p.offsetMm);
  const yBands: [number, number][] = [];
  let top = Infinity;
  for (const l of hLanes) {
    yBands.push([l.offsetMm + l.halfWidthMm, top]);
    top = l.offsetMm - l.halfWidthMm;
  }
  yBands.push([-Infinity, top]);
  const vLanes = lanes.filter((l) => l.axis === 'v').sort((p, q) => p.offsetMm - q.offsetMm);
  const xBands: [number, number][] = [];
  let left = -Infinity;
  for (const l of vLanes) {
    xBands.push([left, l.offsetMm - l.halfWidthMm]);
    left = l.offsetMm + l.halfWidthMm;
  }
  xBands.push([left, Infinity]);

  const holes: TubeHole[] = [];
  const rc2 = rc * rc + EPS;
  let compartment = 0;
  for (const [yLo, yHi] of yBands) {
    for (const [xLo, xHi] of xBands) {
      if (xHi >= xLo) {
        // (s, r): along-row and row-spacing coordinates of this lattice.
        const [rLo, rHi, sLo, sHi] = lat.rows === 'h' ? [yLo, yHi, xLo, xHi] : [xLo, xHi, yLo, yHi];
        for (const row of rowPositions(rLo, rHi, lat.b, rc)) {
          const off = lat.shifted && row.odd ? lat.a / 2 : 0;
          for (const s of positions(sLo, sHi, lat.a, rc, off)) {
            const [x, y] = lat.rows === 'h' ? [s, row.v] : [row.v, s];
            if (x * x + y * y > rc2) continue;
            if (cut !== undefined && y > cut + EPS) continue;
            holes.push({ x: clean(x), y: clean(y), compartment });
          }
        }
      }
      compartment++;
    }
  }

  let kept = holes;
  let uTube: TubeLayout['uTube'];
  if (input.uTube) {
    const k = (x: number, y: number) => `${Math.round(x * 1e6)}|${Math.round(y * 1e6)}`;
    const all = new Set(holes.map((h) => k(h.x, h.y)));
    kept = holes.filter((h) => all.has(k(h.x, -h.y)));
    const radii = kept.filter((h) => h.y > 0).map((h) => h.y);
    const sum = radii.reduce((acc, r) => acc + r, 0);
    uTube = {
      legHoles: radii.length,
      minBendRadiusMm: radii.length ? Math.min(...radii) : 0,
      maxBendRadiusMm: radii.length ? Math.max(...radii) : 0,
      meanBendRadiusMm: radii.length ? sum / radii.length : 0,
      bendLengthTotalMm: Math.PI * sum,
    };
  }
  const compartmentHoles = new Array<number>(compartment).fill(0);
  for (const h of kept) compartmentHoles[h.compartment]!++;
  return {
    ok: true,
    value: {
      holes: kept,
      holeCount: kept.length,
      tubeCount: input.uTube ? kept.length / 2 : kept.length,
      compartmentHoles,
      lanes,
      ctlMm: input.otlMm - input.tubeOdMm,
      otlMm: input.otlMm,
      ...(cut === undefined ? {} : { impingementCutMm: cut }),
      ...(uTube ? { uTube } : {}),
    },
  };
}

function clean(v: number): number {
  const r = Math.round(v * 1e9) / 1e9;
  return r === 0 ? 0 : r;
}

/** Circle segment area beyond a chord at distance d from the centre, radius r. */
function segmentArea(r: number, d: number): number {
  if (d >= r) return 0;
  if (d <= -r) return Math.PI * r * r;
  return r * r * Math.acos(d / r) - d * Math.sqrt(r * r - d * d);
}

/**
 * Area-method tube count (KERNEL §6.2): holes = C·(π·Rc² − Σ chord·w_eff + Σ crossings w_h·w_v − impingement
 * segment) / (a·b), with Rc = (OTL − OD)/2, cell a·b = p²·√3/2 (30°, 60°) or p² (45°, 90°), chord =
 * 2√(Rc² − offset²), w_eff = max(0, 2·half width − lattice period across the lane) (the first row sits on
 * the lane edge), plus period/4 on a lane for each neighbouring band bounded by parallel lanes on both sides
 * (anchored at one edge only). `tubeCount` rounds down: straight tubes to a multiple of passes, U-tubes to ⌊holes/2⌋.
 * `calibration` C (default 1). The generator's test oracle and its fallback for very large layouts. mm.
 */
export function tubeCountFormula(
  input: TubeLayoutInput,
  calibration = 1,
): { holes: number; tubeCount: number } {
  const rc = (input.otlMm - input.tubeOdMm) / 2;
  const lat = lattice(input.layoutDeg, input.pitchMm);
  const lanes = tubeLanes(input);
  const period = (l: TubeLane) => (l.axis === lat.rows ? lat.b : lat.shifted ? lat.a / 2 : lat.a);
  // A band between two parallel lanes is anchored at one edge only: on average it packs half a period less
  // along its length, booked as period/4 on each lane bounding it.
  const sameAxis = (l: TubeLane) =>
    lanes.filter((m) => m.axis === l.axis).sort((p, q) => p.offsetMm - q.offsetMm);
  const bounded = (l: TubeLane) => {
    const list = sameAxis(l);
    const i = list.indexOf(l);
    return (i > 0 ? 1 : 0) + (i < list.length - 1 ? 1 : 0);
  };
  const weff = (l: TubeLane) => Math.max(0, 2 * l.halfWidthMm - period(l)) + (bounded(l) * period(l)) / 4;
  let area = Math.PI * rc * rc;
  for (const l of lanes) {
    if (Math.abs(l.offsetMm) < rc) area -= 2 * Math.sqrt(rc * rc - l.offsetMm ** 2) * weff(l);
  }
  for (const h of lanes.filter((l) => l.axis === 'h'))
    for (const v of lanes.filter((l) => l.axis === 'v'))
      if (h.offsetMm ** 2 + v.offsetMm ** 2 < rc * rc) area += weff(h) * weff(v);
  const cut = impingementCut(input);
  if (cut !== undefined) area -= segmentArea(rc, cut);
  const holes = (calibration * Math.max(0, area)) / (lat.a * lat.b);
  const n = Math.max(1, input.passes);
  const tubeCount = input.uTube ? Math.floor(holes / 2) : Math.floor(holes / n) * n;
  return { holes, tubeCount };
}
