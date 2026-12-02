// Centroid formulas for the centre of gravity (docs/KERNEL.md §16.14, ADR-0111): thin surfaces and solids of
// revolution from a meridian polyline, the centroid of a fill along its level axis from a volume function, and the
// circle segment below a level. Pure geometry in mm; no weights.

/** A point of a meridian: axial position z and radius r, mm (structurally `OutlinePoint`, KERNEL §16.8). */
export interface MeridianPoint {
  z: number;
  r: number;
}

/**
 * Area and axial centroid of the thin surface swept by a meridian polyline about the axis (KERNEL §16.14). Each
 * segment a→b is a frustum's lateral surface: A = π·(r_a + r_b)·s with s = √(Δz² + Δr²), centroid
 * z_a + Δz·(r_a + 2·r_b) / (3·(r_a + r_b)) (a disc, Δz = 0, at z_a). Area mm², z mm; `undefined` when the area is 0.
 */
export function surfaceOfRevolutionCentroid(
  pts: readonly MeridianPoint[],
): { areaMm2: number; zMm: number } | undefined {
  let area = 0;
  let moment = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const sum = a.r + b.r;
    if (!(sum > 0)) continue;
    const s = Math.hypot(b.z - a.z, b.r - a.r);
    const A = Math.PI * sum * s;
    if (!(A > 0)) continue;
    area += A;
    moment += A * (a.z + ((b.z - a.z) * (a.r + 2 * b.r)) / (3 * sum));
  }
  return area > 0 ? { areaMm2: area, zMm: moment / area } : undefined;
}

/**
 * Volume and axial centroid of the solid a meridian polyline sweeps about the axis (KERNEL §16.14). Each segment
 * a→b is a frustum: V = π·|Δz|·(r_a² + r_a·r_b + r_b²)/3, centroid z_a + Δz·(r_a² + 2·r_a·r_b + 3·r_b²) /
 * (4·(r_a² + r_a·r_b + r_b²)). Volume mm³, z mm; `undefined` when the volume is 0.
 */
export function solidOfRevolutionCentroid(
  pts: readonly MeridianPoint[],
): { volumeMm3: number; zMm: number } | undefined {
  let vol = 0;
  let moment = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const q = a.r * a.r + a.r * b.r + b.r * b.r;
    const dz = b.z - a.z;
    const V = (Math.PI * Math.abs(dz) * q) / 3;
    if (!(V > 0)) continue;
    vol += V;
    moment += V * (a.z + (dz * (a.r * a.r + 2 * a.r * b.r + 3 * b.r * b.r)) / (4 * q));
  }
  return vol > 0 ? { volumeMm3: vol, zMm: moment / vol } : undefined;
}

// Five-point Gauss–Legendre nodes and weights on [−1, 1] (exact for polynomials up to degree 9).
const GL_X = [0, -0.5384693101056831, 0.5384693101056831, -0.906179845938664, 0.906179845938664];
const GL_W = [
  0.5688888888888889, 0.47862867049936647, 0.47862867049936647, 0.23692688505618908, 0.23692688505618908,
];

/** ∫ f over [a, b] by composite five-point Gauss–Legendre on `n` equal panels. */
export function integrateGL(f: (x: number) => number, a: number, b: number, n = 16): number {
  if (!(b > a)) return 0;
  const h = (b - a) / n;
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const mid = a + (k + 0.5) * h;
    for (let j = 0; j < GL_X.length; j++) sum += GL_W[j]! * f(mid + (GL_X[j]! * h) / 2);
  }
  return (sum * h) / 2;
}

/**
 * Centroid along the level axis of everything below `levelMm` in a space whose volume below a level is
 * `volumeAt` (KERNEL §16.14): by parts, ∫ h dV = L·V(L) − ∫ V(h) dh, so h̄ = L − (∫_min^L V(h) dh) / V(L). Any
 * volume unit; levels mm. `undefined` when V(L) ≤ 0.
 */
export function levelAxisCentroidMm(
  volumeAt: (levelMm: number) => number,
  minMm: number,
  levelMm: number,
): number | undefined {
  const V = volumeAt(levelMm);
  if (!(V > 0) || !(levelMm > minMm)) return undefined;
  return levelMm - integrateGL(volumeAt, minMm, levelMm, 32) / V;
}

/**
 * The part of a circle of radius r below the line y = s (y measured from the centre, up positive), mm (KERNEL
 * §16.14): area r²·acos(−s/r) + s·√(r² − s²) and first moment about the centre −(2/3)·(r² − s²)^{3/2}, so its
 * centroid is moment / area (−4r/3π for a half circle). Whole circle (s ≥ r): area πr², moment 0.
 */
export function circleSegmentBelow(r: number, s: number): { areaMm2: number; momentMm3: number } {
  if (!(r > 0) || s <= -r) return { areaMm2: 0, momentMm3: 0 };
  if (s >= r) return { areaMm2: Math.PI * r * r, momentMm3: 0 };
  const w = Math.sqrt(r * r - s * s);
  return { areaMm2: r * r * Math.acos(-s / r) + s * w, momentMm3: (-2 / 3) * w * w * w };
}
