// Closed-form geometry behind the KERNEL §1 primitives. Inputs in mm (and kg/m³ for density); each function
// states its output unit. Pure, no validation: `primitives.ts` checks inputs and reports Diagnostics.

/** A 2-D point `[x, y]` (polygon, extrude) or `[r, z]` (revolve), mm. */
export type Point = readonly [number, number];

/**
 * Mass per metre of a round pipe or tube, kg/m: π·ρ·(OD − t)·t·10⁻⁶ with OD, t in mm and ρ in kg/m³.
 * At ρ = 7850 this is ASME B36.10M's plain-end mass 0.0246615·(OD − t)·t (KERNEL §1 "Pipe/tube kg/m").
 */
export function pipeKgPerM(odMm: number, wallMm: number, densityKgM3: number): number {
  return Math.PI * densityKgM3 * (odMm - wallMm) * wallMm * 1e-6;
}

/** Twice the signed shoelace area of a closed polygon, mm² (positive when counter-clockwise). */
function shoelace2(points: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[(i + 1) % points.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return s;
}

/**
 * Area of the closed polygon through `points` by the shoelace formula, mm² (KERNEL §1 `plate-polygon`,
 * `extrude`). Orientation-independent; a repeated closing point adds nothing.
 */
export function polygonAreaMm2(points: readonly Point[]): number {
  return Math.abs(shoelace2(points)) / 2;
}

/** Perimeter of the closed polygon through `points`, including the closing segment, mm (KERNEL §1 `extrude`). */
export function polygonPerimeterMm(points: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[(i + 1) % points.length]!;
    s += Math.hypot(x1 - x0, y1 - y0);
  }
  return s;
}

/** Slant length of a cone frustum, mm: √(h² + ((d1 − d2)/2)²) (KERNEL §1 `cone`). */
export function coneSlantMm(d1Mm: number, d2Mm: number, hMm: number): number {
  return Math.hypot(hMm, (d1Mm - d2Mm) / 2);
}

/**
 * Height above the centre of a sphere of radius R at which a chord of diameter d sits, mm:
 * z = √(R² − (d/2)²) (KERNEL §1 `sphere-zone`). Caller ensures d ≤ 2R.
 */
export function sphereChordHeightMm(rMm: number, chordMm: number): number {
  return Math.sqrt(Math.max(0, rMm * rMm - (chordMm / 2) ** 2));
}

/** Developed length of a helix, mm: n·√((π·Dm)² + p²) (KERNEL §1 `torus`). */
export function helixLengthMm(meanDiaMm: number, pitchMm: number, turns: number): number {
  return turns * Math.hypot(Math.PI * meanDiaMm, pitchMm);
}

/**
 * Surface swept by revolving an open `[r, z]` polyline about the z axis through `sweepDeg`, mm², by Pappus:
 * (sweep/360)·2π·Σ r̄ᵢ·ℓᵢ over the segments (KERNEL §1 `revolve`).
 */
export function revolveSurfaceAreaMm2(profile: readonly Point[], sweepDeg: number): number {
  let s = 0;
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, z0] = profile[i]!;
    const [r1, z1] = profile[i + 1]!;
    s += ((r0 + r1) / 2) * Math.hypot(r1 - r0, z1 - z0);
  }
  return (sweepDeg / 360) * 2 * Math.PI * s;
}

/**
 * Volume swept by revolving the closed `[r, z]` polygon about the z axis through `sweepDeg`, mm³, by Pappus:
 * (sweep/360)·2π·∬ r dA, with ∬ r dA = |Σ (rᵢ + rᵢ₊₁)(rᵢ·zᵢ₊₁ − rᵢ₊₁·zᵢ)| / 6 (= A·r̄_centroid).
 */
export function revolveSolidVolumeMm3(profile: readonly Point[], sweepDeg: number): number {
  let s = 0;
  for (let i = 0; i < profile.length; i++) {
    const [r0, z0] = profile[i]!;
    const [r1, z1] = profile[(i + 1) % profile.length]!;
    s += (r0 + r1) * (r0 * z1 - r1 * z0);
  }
  return (sweepDeg / 360) * 2 * Math.PI * (Math.abs(s) / 6);
}

/**
 * Area of a circle of diameter d with a segment of height `cut` taken off, mm² (KERNEL §1 `plate-circle` with `cut`):
 * π·R² − (R²·acos((R − cut)/R) − (R − cut)·√(R² − (R − cut)²)). Caller ensures 0 ≤ cut ≤ d.
 */
export function cutCircleAreaMm2(dMm: number, cutMm: number): number {
  const R = dMm / 2;
  if (R === 0) return 0;
  const s = R - cutMm;
  return Math.PI * R * R - (R * R * Math.acos(s / R) - s * Math.sqrt(Math.max(0, R * R - s * s)));
}

/**
 * One turn of a flat spiral blade (helicoid) between two diameters at a pitch, mm² (KERNEL §1 `helicoid`):
 * ∫ √((2πr)² + p²) dr from r_i to r_o = π·[r·√(r² + c²) + c²·asinh(r/c)] with c = p/2π; a flat ring at p = 0.
 */
export function helicoidTurnAreaMm2(odMm: number, idMm: number, pitchMm: number): number {
  const c = pitchMm / (2 * Math.PI);
  const f = (r: number): number => r * Math.hypot(r, c) + (c === 0 ? 0 : c * c * Math.asinh(r / c));
  return Math.PI * (f(odMm / 2) - f(idMm / 2));
}
