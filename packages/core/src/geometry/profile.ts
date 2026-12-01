// Shape checks for point profiles (plate-polygon, extrude, revolve; docs/KERNEL.md §1.2, ADR-0052). The
// formulas in `formulas.ts` are silent about a profile that crosses itself: the shoelace area of a figure-eight
// cancels, and Pappus counts a doubled-back stretch twice. These checks let the part editor say so before the
// numbers are trusted. Pure, no mass: the caller shows the findings next to the drawn profile.
import type { Point } from './formulas';

export type ProfileIssue =
  /** Point `point` is the same as the one before it (a zero-length segment). */
  | { code: 'profile.repeated-point'; point: number }
  /** Segment `segments[0]` (from point i to i+1; the closing one is n−1 → 0) crosses or overlaps `segments[1]`. */
  | { code: 'profile.self-intersecting'; segments: [number, number] };

export interface ProfileCheckOptions {
  /** Read as a closed polygon (plate-polygon, extrude, solid revolve): adds the segment back to point 0. */
  closed: boolean;
  /** Stop after this many crossings (a scribbled profile would otherwise list n² of them). Default 5. */
  maxCrossings?: number;
}

/** Coordinates closer than this (mm) count as the same point: far below any drawing or weight precision. */
const SAME = 1e-9;

const same = (a: Point, b: Point): boolean => Math.abs(a[0] - b[0]) <= SAME && Math.abs(a[1] - b[1]) <= SAME;

/** z-component of (b − a) × (c − a). */
const cross = (a: Point, b: Point, c: Point): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Sign with a tolerance scaled to the segment sizes, so float noise on collinear points reads as 0. */
function orient(a: Point, b: Point, c: Point): -1 | 0 | 1 {
  const v = cross(a, b, c);
  const scale = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - a[0], c[1] - a[1]), 1);
  if (Math.abs(v) <= 1e-12 * scale) return 0;
  return v > 0 ? 1 : -1;
}

/** `c` collinear with a–b lies within the a–b bounding box. */
const within = (a: Point, b: Point, c: Point): boolean =>
  Math.min(a[0], b[0]) - SAME <= c[0] &&
  c[0] <= Math.max(a[0], b[0]) + SAME &&
  Math.min(a[1], b[1]) - SAME <= c[1] &&
  c[1] <= Math.max(a[1], b[1]) + SAME;

/** Whether closed segments p1–p2 and q1–q2 share any point. */
export function segmentsIntersect(p1: Point, p2: Point, q1: Point, q2: Point): boolean {
  const d1 = orient(q1, q2, p1);
  const d2 = orient(q1, q2, p2);
  const d3 = orient(p1, p2, q1);
  const d4 = orient(p1, p2, q2);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  return (
    (d1 === 0 && within(q1, q2, p1)) ||
    (d2 === 0 && within(q1, q2, p2)) ||
    (d3 === 0 && within(p1, p2, q1)) ||
    (d4 === 0 && within(p1, p2, q2))
  );
}

/**
 * Repeated points and self-crossings of a profile. Neighbouring segments meet at their shared point by
 * construction; they are reported only when they fold back over each other (a 180° turn). A closed profile
 * whose last point repeats the first is taken as explicitly closed, not as a repeated point.
 */
export function profileIssues(points: readonly Point[], opts: ProfileCheckOptions): ProfileIssue[] {
  const out: ProfileIssue[] = [];
  let pts = points;
  if (opts.closed && pts.length > 2 && same(pts[0]!, pts[pts.length - 1]!)) pts = pts.slice(0, -1);
  const n = pts.length;
  for (let i = 1; i < n; i++)
    if (same(pts[i - 1]!, pts[i]!)) out.push({ code: 'profile.repeated-point', point: i });
  if (opts.closed && n > 2 && same(pts[n - 1]!, pts[0]!))
    out.push({ code: 'profile.repeated-point', point: 0 });

  // Segments, skipping zero-length ones (already reported); index i runs from point i to the next point.
  const segs: { i: number; a: Point; b: Point }[] = [];
  const last = opts.closed && n > 2 ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    if (!same(a, b)) segs.push({ i, a, b });
  }
  const max = opts.maxCrossings ?? 5;
  let crossings = 0;
  const m = segs.length;
  for (let x = 0; x < m && crossings < max; x++) {
    for (let y = x + 1; y < m && crossings < max; y++) {
      const s = segs[x]!;
      const u = segs[y]!;
      const adjacent = same(s.b, u.a) || same(u.b, s.a);
      if (adjacent) {
        // Shared end point: a problem only when the two run back along each other.
        const [pivot, p, q] = same(s.b, u.a) ? [s.b, s.a, u.b] : [s.a, s.b, u.a];
        const back =
          orient(pivot, p, q) === 0 &&
          (p[0] - pivot[0]) * (q[0] - pivot[0]) + (p[1] - pivot[1]) * (q[1] - pivot[1]) > 0;
        if (back) {
          out.push({ code: 'profile.self-intersecting', segments: [s.i, u.i] });
          crossings++;
        }
        continue;
      }
      if (segmentsIntersect(s.a, s.b, u.a, u.b)) {
        out.push({ code: 'profile.self-intersecting', segments: [s.i, u.i] });
        crossings++;
      }
    }
  }
  return out;
}
