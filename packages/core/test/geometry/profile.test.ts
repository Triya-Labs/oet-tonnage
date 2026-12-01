// Profile shape checks (KERNEL §1.2, ADR-0052). Each case is drawn by hand on squared paper; the comments give
// the points and where the crossing is.
import { describe, expect, it } from 'vitest';
import { profileIssues, segmentsIntersect, type Point } from '../../src/index';

const closed = { closed: true };
const open = { closed: false };

describe('segmentsIntersect', () => {
  it('finds a proper crossing and ignores parallel or disjoint segments', () => {
    // (0,0)–(10,10) and (0,10)–(10,0) cross at (5,5).
    expect(segmentsIntersect([0, 0], [10, 10], [0, 10], [10, 0])).toBe(true);
    // Parallel, 1 apart.
    expect(segmentsIntersect([0, 0], [10, 0], [0, 1], [10, 1])).toBe(false);
    // On one line but 5 apart: (0,0)–(5,0) and (10,0)–(20,0).
    expect(segmentsIntersect([0, 0], [5, 0], [10, 0], [20, 0])).toBe(false);
  });

  it('counts touching and collinear overlap as meeting', () => {
    // T-junction: (5,0) lies on (0,0)–(10,0).
    expect(segmentsIntersect([0, 0], [10, 0], [5, 0], [5, 10])).toBe(true);
    // Overlap (5..10 on the x axis).
    expect(segmentsIntersect([0, 0], [10, 0], [5, 0], [20, 0])).toBe(true);
  });
});

describe('profileIssues', () => {
  it('passes a plain rectangle and an open dome-like polyline', () => {
    const rect: Point[] = [
      [0, 0],
      [100, 0],
      [100, 50],
      [0, 50],
    ];
    expect(profileIssues(rect, closed)).toEqual([]);
    // Explicitly closed (last = first) is not a repeated point.
    expect(profileIssues([...rect, [0, 0]], closed)).toEqual([]);
    const dome: Point[] = [
      [500, 0],
      [400, 80],
      [200, 140],
      [0, 160],
    ];
    expect(profileIssues(dome, open)).toEqual([]);
  });

  it('reports a figure-eight (bow tie) once, between segments 0 and 2', () => {
    // (0,0) → (10,10) → (10,0) → (0,10) → back to (0,0): segment 0 (0,0)–(10,10) crosses segment 2
    // (10,0)–(0,10) at (5,5); no other non-neighbour pair meets. Its shoelace area would cancel to 0.
    const bowTie: Point[] = [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ];
    expect(profileIssues(bowTie, closed)).toEqual([{ code: 'profile.self-intersecting', segments: [0, 2] }]);
  });

  it('only counts the closing segment when the profile is closed', () => {
    // Open: (0,0) → (10,0) → (10,10) → (5,-5). Segment 2 lies on z = 3r − 20 (through (10,10) and (5,-5)),
    // which meets z = 0 at r = 20/3 ≈ 6.67, inside segment 0 (r 0..10) → one crossing.
    const hook: Point[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [5, -5],
    ];
    expect(profileIssues(hook, open)).toEqual([{ code: 'profile.self-intersecting', segments: [0, 2] }]);
    // A C shape is fine open; closed, the segment from (10,10) back to (10,0) makes it a square, also fine.
    const c: Point[] = [
      [10, 0],
      [0, 0],
      [0, 10],
      [10, 10],
    ];
    expect(profileIssues(c, open)).toEqual([]);
    expect(profileIssues(c, closed)).toEqual([]);
  });

  it('reports a repeated point and a fold back', () => {
    // Point 2 repeats point 1 (a zero-length segment).
    expect(
      profileIssues(
        [
          [0, 0],
          [10, 0],
          [10, 0],
          [10, 10],
        ],
        open,
      ),
    ).toEqual([{ code: 'profile.repeated-point', point: 2 }]);
    // (0,0) → (10,0) → (5,0): the second segment runs back along the first.
    expect(
      profileIssues(
        [
          [0, 0],
          [10, 0],
          [5, 0],
        ],
        open,
      ),
    ).toEqual([{ code: 'profile.self-intersecting', segments: [0, 1] }]);
  });

  it('caps the number of crossings reported', () => {
    // A zig-zag folded back over itself 10 times: (0,0),(10,1),(0,2),(10,3)… closed back to (0,0) crosses
    // every rung; only the first 5 are listed by default, 2 when asked.
    const zig: Point[] = Array.from({ length: 12 }, (_, i) => [i % 2 === 0 ? 0 : 10, i] as Point);
    expect(profileIssues(zig, closed).length).toBe(5);
    expect(profileIssues(zig, { closed: true, maxCrossings: 2 }).length).toBe(2);
  });
});
