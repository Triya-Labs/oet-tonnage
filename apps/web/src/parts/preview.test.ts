// Schematic preview geometry (ADR-0050). Coordinates in mm, y up; the layout in px, y down.
import type { Primitive } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { layoutPreview, niceLength, primitiveGlyph } from './preview';

const prim = (kind: Primitive['kind'], params: Primitive['params'], qty = 1): Primitive => ({
  id: 'preview:a',
  kind,
  params,
  qty,
});

describe('primitiveGlyph', () => {
  it('a plate is w × h in plan and w × t in elevation', () => {
    const p = prim('plate-rect', { w: 200, h: 100, t: 10 });
    expect(primitiveGlyph(p, 'plan').shapes).toEqual([{ type: 'rect', x: 0, y: 0, w: 200, h: 100 }]);
    expect(primitiveGlyph(p, 'elevation').shapes).toEqual([{ type: 'rect', x: 0, y: 0, w: 200, h: 10 }]);
    expect(primitiveGlyph(p, 'plan')).toMatchObject({ label: 'a', toScale: true, negative: false });
  });

  it('a cylinder on ID has walls outside d; on OD inside it', () => {
    // ID 200, t 10: walls from x = −110 to −100 and 100 to 110.
    const id = primitiveGlyph(prim('cylinder', { d: 200, L: 300, t: 10 }), 'elevation').shapes;
    expect(id).toEqual([
      { type: 'rect', x: -110, y: 0, w: 10, h: 300 },
      { type: 'rect', x: 100, y: 0, w: 10, h: 300 },
    ]);
    // OD 200, t 10: ID 180, walls −100…−90 and 90…100.
    const od = primitiveGlyph(prim('cylinder', { d: 200, L: 300, t: 10, basis: 'OD' }), 'plan').shapes;
    expect(od).toEqual([
      { type: 'circle', cx: 0, cy: 0, r: 100 },
      { type: 'circle', cx: 0, cy: 0, r: 90 },
    ]);
  });

  it('a cone given by half-angle gets its height: (300 − 100)/2 / tan 45° = 100', () => {
    const g = primitiveGlyph(prim('cone', { d1: 300, d2: 100, halfAngle: 45, t: 10 }), 'elevation');
    const right = g.shapes[1]!;
    expect(right.type).toBe('poly');
    if (right.type === 'poly') {
      expect(right.points[1]![0]).toBe(50);
      expect(right.points[1]![1]).toBeCloseTo(100, 9);
    }
  });

  it('a hole is flagged; an unresolved param or a rate kind is not drawn to scale', () => {
    expect(primitiveGlyph(prim('plate-circle', { d: 50, t: 10 }, -2), 'plan').negative).toBe(true);
    expect(primitiveGlyph(prim('plate-rect', { w: '0.3*DD', h: 1, t: 1 }), 'plan').toScale).toBe(false);
    expect(primitiveGlyph(prim('fixed', { kg: 14 }), 'plan')).toMatchObject({ toScale: false, shapes: [] });
  });

  it('a revolve is mirrored about the axis; plan shows its outer and inner radius', () => {
    const p = prim('revolve', {
      profile: [
        [100, 0],
        [200, 0],
        [200, 50],
      ],
      t: 10,
    });
    const el = primitiveGlyph(p, 'elevation').shapes;
    expect(el[1]).toEqual({
      type: 'poly',
      closed: false,
      points: [
        [-100, 0],
        [-200, 0],
        [-200, 50],
      ],
    });
    expect(primitiveGlyph(p, 'plan').shapes).toEqual([
      { type: 'circle', cx: 0, cy: 0, r: 200 },
      { type: 'circle', cx: 0, cy: 0, r: 100 },
    ]);
  });
});

describe('layoutPreview', () => {
  it('fits every drawing at one scale and puts tokens after them', () => {
    // Two plates 400 and 200 mm wide in elevation (t 10); gap 8 % of 400 = 32 mm → 632 mm wide.
    // Width 632 + 2·16 pad + one token (36 + 12) = 712 px → scale 1 px/mm (height is not limiting).
    const glyphs = [
      primitiveGlyph({ ...prim('plate-rect', { w: 400, h: 1, t: 10 }), id: 'preview:a' }, 'elevation'),
      primitiveGlyph({ ...prim('plate-rect', { w: 200, h: 1, t: 10 }), id: 'preview:b' }, 'elevation'),
      primitiveGlyph({ ...prim('fixed', { kg: 1 }), id: 'preview:c' }, 'elevation'),
    ];
    const l = layoutPreview(glyphs, { width: 712, height: 400 });
    expect(l.scale).toBeCloseTo(1, 9);
    expect(l.placed.map((p) => p.glyph.label)).toEqual(['a', 'b', 'c']);
    expect(l.placed[0]!.shapes[0]).toMatchObject({ x: 16, w: 400 });
    expect(l.placed[1]!.shapes[0]).toMatchObject({ x: 16 + 400 + 32, w: 200 });
    // The token starts 12 px after the last drawing.
    expect(l.placed[2]!.x).toBeCloseTo(16 + 632 + 32 + 12, 9);
    // Scale bar: a quarter of the width (178 mm) rounded down to 1-2-5 → 100 mm.
    expect(l.scaleBar).toEqual({ mm: 100, px: 100 });
  });

  it('nothing to scale → scale 0 and no scale bar', () => {
    const l = layoutPreview([primitiveGlyph(prim('fixed', { kg: 1 }), 'plan')], { width: 300, height: 200 });
    expect(l.scale).toBe(0);
    expect(l.scaleBar).toBeUndefined();
  });

  it('niceLength rounds down to 1, 2 or 5 × 10ⁿ', () => {
    expect(niceLength(178)).toBe(100);
    expect(niceLength(250)).toBe(200);
    expect(niceLength(0.7)).toBeCloseTo(0.5, 12);
    expect(niceLength(0)).toBe(0);
  });
});
