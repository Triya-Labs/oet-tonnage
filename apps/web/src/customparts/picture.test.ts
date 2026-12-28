// Drawings of the pieces: every shape that has a form is drawn in the box with the sizes it was given.
import { describe, expect, it } from 'vitest';
import type { Primitive } from '@oet/tonnage-core';
import { SHAPES } from './shapes';
import { emptyPart, startPiece } from './sheet';
import { pictureOf, placePicture } from './picture';

const EMPTY = emptyPart('own.t', 'metric');
const BY_TABLE = ['section', 'pipe', 'known', 'per-length', 'per-area', 'filling'];

describe('pictureOf', () => {
  it('draws every shape with sizes of its own inside the box', () => {
    for (const s of SHAPES) {
      // Without a shell the starting sizes are plain numbers.
      const piece = startPiece(EMPTY, s.key, {}, 'ISMC 200') as unknown as Primitive;
      const pic = pictureOf(piece);
      if (BY_TABLE.includes(s.key)) {
        expect(pic, s.key).toBeUndefined();
        continue;
      }
      expect(pic, s.key).toBeDefined();
      expect(pic!.dims.length, s.key).toBeGreaterThan(0);
      const placed = placePicture(pic!, 360, 260);
      for (const d of placed.dims)
        for (const v of [d.x1, d.x2, d.y1, d.y2]) {
          expect(v, s.key).toBeGreaterThanOrEqual(0);
          expect(v, s.key).toBeLessThanOrEqual(360);
        }
    }
  });
  it('draws nothing for sizes that make no shape', () => {
    const p = (kind: Primitive['kind'], params: Primitive['params']): Primitive =>
      ({ id: 'a', kind, params, qty: 1 }) as Primitive;
    expect(pictureOf(p('annulus', { od: 100, id: 200, t: 5 }))).toBeUndefined();
    expect(pictureOf(p('plate-circle', { d: 'Shell_ID', t: 5 }))).toBeUndefined();
    expect(pictureOf(p('sphere-zone', { R: 100, d_bot: 400, d_top: 50, t: 5 }))).toBeUndefined();
  });
  it('dimensions what the boxes say', () => {
    const dome = pictureOf({
      id: 'a',
      kind: 'sphere-zone',
      params: { R: 8000, d_bot: 4000, d_top: 2000, t: 12 },
      qty: 1,
    } as Primitive)!;
    // √(8000² − 1000²) − √(8000² − 2000²) = 191.3 mm high.
    expect(dome.dims.map((d) => [d.label, Math.round(d.mm)])).toEqual([
      ['customPart.f.od', 4000],
      ['customPart.f.hole', 2000],
      ['customPart.f.height', 191],
    ]);
  });
});
