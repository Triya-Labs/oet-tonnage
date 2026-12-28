// Pieces drawn side by side to one scale. Shapes come in as mm, y up; the layout is in px, y down.
import { describe, expect, it } from 'vitest';
import { layoutPreview, niceLength, type Glyph } from './layout';

const glyph = (label: string, w?: number): Glyph => ({
  id: label,
  label,
  qty: 1,
  negative: false,
  shapes: w === undefined ? [] : [{ type: 'rect', x: -w / 2, y: 0, w, h: 10 }],
  toScale: w !== undefined,
});

describe('layoutPreview', () => {
  it('fits every drawing at one scale and puts tokens after them', () => {
    // Two plates 400 and 200 mm wide, 10 thick; gap 8 % of 400 = 32 mm → 632 mm wide.
    // Width 632 + 2·16 pad + one token (36 + 12) = 712 px → scale 1 px/mm (height is not limiting).
    const l = layoutPreview([glyph('a', 400), glyph('b', 200), glyph('c')], { width: 712, height: 400 });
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
    const l = layoutPreview([glyph('kg')], { width: 300, height: 200 });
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
