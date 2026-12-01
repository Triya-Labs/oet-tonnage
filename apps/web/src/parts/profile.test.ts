// Profile editor model (ADR-0052): rows ↔ points, coordinate cells, checks and the drawing's fit.
import type { PartPrimitive, Primitive } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { parseCell, validateCell } from '../components/table/columns';
import {
  coordinateColumns,
  nextRow,
  profileDrawing,
  profileFindings,
  profileRows,
  profileShape,
  resolvedPoints,
  withProfileRows,
  type ProfileRow,
} from './profile';

const revolve = (params: PartPrimitive['params']): PartPrimitive => ({
  id: 'dome',
  kind: 'revolve',
  qty: 1,
  params,
});

describe('profileShape', () => {
  it('reads a revolve with t as an open mid-surface line and without t as a closed section', () => {
    expect(profileShape(revolve({ profile: [], t: 10 }))).toMatchObject({
      param: 'profile',
      axes: ['r', 'z'],
      closed: false,
      minPoints: 2,
    });
    expect(profileShape(revolve({ profile: [] }))).toMatchObject({ closed: true, minPoints: 3 });
    expect(profileShape({ kind: 'extrude', params: {} })).toMatchObject({
      param: 'profile',
      axes: ['x', 'y'],
      closed: true,
    });
    expect(profileShape({ kind: 'plate-polygon', params: {} })).toMatchObject({ param: 'points' });
    expect(profileShape({ kind: 'cylinder', params: {} })).toBeUndefined();
  });
});

describe('rows', () => {
  it('round-trips points, numbers and expressions alike', () => {
    const p = revolve({
      profile: [
        [100, 0],
        ['R + t/2', 'h'],
      ],
      t: 10,
    });
    const rows = profileRows(p, 'profile');
    expect(rows).toEqual([
      { id: 'p1', a: 100, b: 0 },
      { id: 'p2', a: 'R + t/2', b: 'h' },
    ]);
    expect(withProfileRows(p, 'profile', [...rows, { id: 'x', a: 0, b: 5 }]).params['profile']).toEqual([
      [100, 0],
      ['R + t/2', 'h'],
      [0, 5],
    ]);
  });

  it('adds a new row 100 mm up from the last', () => {
    expect(nextRow([], 'n')).toEqual({ id: 'n', a: 0, b: 0 });
    expect(nextRow([{ id: 'p1', a: 50, b: 20 }], 'n')).toEqual({ id: 'n', a: 50, b: 120 });
    expect(nextRow([{ id: 'p1', a: 'R', b: 'h' }], 'n')).toEqual({ id: 'n', a: 'R', b: 'h + 100' });
  });
});

describe('coordinate columns', () => {
  const shape = profileShape(revolve({ profile: [], t: 10 }))!;
  const rows: ProfileRow[] = [
    { id: 'p1', a: 100, b: 0 },
    { id: 'p2', a: 'R + 5', b: 20 },
  ];
  const cols = coordinateColumns({
    shape,
    names: ['R'],
    resolved: [
      [100, 0],
      [505.04, 20],
    ],
    rows,
  });
  const col = (id: string) => cols.find((c) => c.id === id)!;

  it('names the axes and numbers the points', () => {
    expect(cols.map((c) => c.header)).toEqual(['#', 'r', 'z', 'Value']);
    expect(col('n').get(rows[1]!)).toBe(2);
  });

  it('parses numbers as numbers and anything else as an expression', () => {
    expect(parseCell(col('a'), '250', rows[0]!)).toEqual({ ok: true, value: 250 });
    expect(parseCell(col('a'), ' R + 10 ', rows[0]!)).toEqual({ ok: true, value: 'R + 10' });
    expect(parseCell(col('b'), '−5', rows[0]!)).toEqual({ ok: true, value: -5 });
  });

  it('refuses an empty cell, an unknown name and a negative radius', () => {
    const v = (field: 'a' | 'b', value: number | string | null) =>
      validateCell(col(field), { ...rows[0]!, [field]: value } as ProfileRow, rows);
    expect(v('a', null)).toBeTruthy();
    expect(v('a', 'Q + 1')).toMatch(/Q/);
    expect(v('a', -1)).toMatch(/negative/);
    expect(v('b', -1)).toBeUndefined();
    expect(v('a', 'R * 2')).toBeUndefined();
  });

  it('shows the resolved value to 0.1 mm', () => {
    expect(col('value').get(rows[1]!)).toBe('505, 20');
    expect(col('value').basis!(rows[1]!)).toMatch(/R \+ 5/);
    expect(col('value').basis!(rows[0]!)).toBeUndefined();
  });
});

describe('resolvedPoints', () => {
  it('takes the kernel expansion and marks unresolved points', () => {
    const expanded = {
      id: 'preview:dome',
      kind: 'revolve',
      qty: 1,
      params: {
        profile: [
          [1, 2],
          ['R', 3],
        ],
      },
    } as unknown as Primitive;
    expect(resolvedPoints(expanded, 'profile')).toEqual([[1, 2], undefined]);
    expect(resolvedPoints(undefined, 'profile')).toEqual([]);
  });
});

describe('profileFindings', () => {
  const closed = profileShape({ kind: 'extrude', params: {} })!;
  const rows = (n: number): ProfileRow[] =>
    Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, a: 0, b: 0 }));

  it('says how the profile is read', () => {
    expect(profileFindings(closed, rows(0), [])[0]).toMatchObject({ severity: 'info' });
  });

  it('flags too few points, unresolved points and a crossing', () => {
    expect(
      profileFindings(closed, rows(2), [
        [0, 0],
        [1, 0],
      ]).map((f) => f.text),
    ).toContainEqual(expect.stringMatching(/at least 3/));
    const unresolved = profileFindings(closed, rows(3), [[0, 0], undefined, [1, 1]]);
    expect(unresolved[1]).toMatchObject({ severity: 'warning', points: [2] });
    // Bow tie (0,0) (10,10) (10,0) (0,10): segment 1–2 crosses 3–4.
    const bow = profileFindings(closed, rows(4), [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ]);
    expect(bow[1]).toMatchObject({ severity: 'warning', points: [1, 2, 3, 4] });
    expect(bow[1]!.text).toMatch(/1–2.*3–4/);
  });

  it('flags a repeated point and a negative radius on a revolve', () => {
    const thin = profileShape(revolve({ profile: [], t: 5 }))!;
    const f = profileFindings(thin, rows(3), [
      [10, 0],
      [10, 0],
      [-5, 10],
    ]);
    expect(f.map((x) => x.points)).toEqual([[], [3], [1, 2]]);
  });
});

describe('profileDrawing', () => {
  it('fits a 100 × 50 rectangle into 300 × 200 px with 10 px pad, y down', () => {
    // Inner box 280 × (200 − 20 − 18) = 280 × 162 → scale min(280/100, 162/50) = 2.8 px/mm; drawn 280 × 140.
    // Height cropped to 140 + 20 + 18 = 178, so oy = 10. Point (0,0) → (10, 150); (100, 50) → (290, 10).
    const shape = profileShape({ kind: 'extrude', params: {} })!;
    const d = profileDrawing(
      [
        [0, 0],
        [100, 0],
        [100, 50],
        [0, 50],
      ],
      shape,
      { width: 300, height: 200, pad: 10 },
    )!;
    expect(d.scale).toBeCloseTo(2.8, 9);
    expect(d.height).toBeCloseTo(178, 9);
    expect(d.vertices[0]).toMatchObject({ n: 1, x: 10, y: 150, label: true });
    expect(d.vertices[2]).toMatchObject({ x: 290, y: 10 });
    expect(d.closed).toBe(true);
    expect(d.mirror).toBeUndefined();
    // Scale bar: a quarter of 280 px is 25 mm → nice length 20 mm = 56 px.
    expect(d.scaleBar).toEqual({ mm: 20, px: 56 });
  });

  it('keeps a flat profile at the minimum height and skips crowded labels', () => {
    // r 0..500 in 5 mm steps, z rising 0.1 mm per step. With the mirror the box is 1000 × 10 mm; into 300 × 200,
    // pad 10: scale min(280/1000, 162/10) = 0.28 px/mm → 2.8 px tall → height 120 (the minimum).
    // 5 mm steps are 1.4 px apart: a label every 10 steps (14 px) is drawn.
    const shape = profileShape(revolve({ profile: [], t: 5 }))!;
    const pts = Array.from({ length: 101 }, (_, i) => [i * 5, i / 10] as const);
    const d = profileDrawing(pts, shape, { width: 300, height: 200, pad: 10 })!;
    expect(d.height).toBe(120);
    expect(d.vertices.filter((v) => v.label).map((v) => v.n)).toEqual([
      1, 11, 21, 31, 41, 51, 61, 71, 81, 91, 101,
    ]);
  });

  it('draws a revolve about its axis with the mirror half', () => {
    // r 0..100 → box −100..100 wide; axis at the middle.
    const shape = profileShape(revolve({ profile: [], t: 5 }))!;
    const d = profileDrawing(
      [
        [100, 0],
        [50, 40],
      ],
      shape,
      { width: 300, height: 200, pad: 10 },
    )!;
    expect(d.axis!.x).toBeCloseTo(150, 9);
    expect(d.mirror).toBeDefined();
  });

  it('draws nothing for an unresolved or degenerate profile', () => {
    const shape = profileShape({ kind: 'extrude', params: {} })!;
    expect(profileDrawing([[0, 0], undefined], shape, { width: 300, height: 200, pad: 10 })).toBeUndefined();
    expect(
      profileDrawing(
        [
          [5, 5],
          [5, 5],
        ],
        shape,
        { width: 300, height: 200, pad: 10 },
      ),
    ).toBeUndefined();
  });
});
