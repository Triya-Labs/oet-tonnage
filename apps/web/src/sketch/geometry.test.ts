// Sketch geometry (ADR-0032): mirroring the kernel outline and fitting the view. Coordinates in mm.
import { bodyLayout, type Element } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { SKETCH_MARGIN, TL_OVERHANG, outlinePath, sketchGeometry } from './geometry';

const shell = (id: string, L: number): Element => ({
  id,
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: L,
});

describe('sketch geometry', () => {
  it('mirrors an outline about a vertical axis, z up the page', () => {
    // Shell r 510 from z 0 to 2000 → right side (510, 0)…(510, −2000), back down the left side.
    expect(
      outlinePath(
        [
          { z: 0, r: 510 },
          { z: 2000, r: 510 },
        ],
        true,
      ),
    ).toBe('M510 0 L510 -2000 L-510 -2000 L-510 0 Z');
  });

  it('mirrors about a horizontal axis, z along the page', () => {
    expect(
      outlinePath(
        [
          { z: 0, r: 510 },
          { z: 2000, r: 510 },
        ],
        false,
      ),
    ).toBe('M0 -510 L2000 -510 L2000 510 L0 510 Z');
  });

  it('fits a column with skirt and heads: view box, tangent lines and dimensions', () => {
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [
        { id: 's', type: 'skirt', diameterBasis: 'OD', diameter: 1020, thickness: 10, length: 1500 },
        {
          id: 'h1',
          type: 'head-ellip',
          diameterBasis: 'ID',
          diameter: 1000,
          thickness: 10,
          straightFlange: 50,
        },
        shell('c', 4000),
        {
          id: 'h2',
          type: 'head-ellip',
          diameterBasis: 'ID',
          diameter: 1000,
          thickness: 10,
          straightFlange: 50,
        },
      ],
    });
    const g = sketchGeometry(layout);
    // Extent: skirt −1500 … top apex 4100 + 250 + 10 = 4360 → overall 5860; TL–TL = 4000 + 2 × 50 = 4100.
    expect(g.overall).toBe(5860);
    expect(g.tlToTl).toBe(4100);
    // Tangent lines at y = 0 and y = −4100, half width 510 × 1.25 = 637.5.
    expect(TL_OVERHANG).toBe(0.25);
    expect(g.tangentLines).toEqual([
      { x1: -637.5, y1: 0, x2: 637.5, y2: 0 },
      { x1: -637.5, y1: -4100, x2: 637.5, y2: -4100 },
    ]);
    // Margin = 0.06 × 5860 = 351.6: x from −637.5 − 351.6 = −989.1, width 1275 + 703.2 = 1978.2;
    // y from −4360 − 351.6 = −4711.6, height 5860 + 703.2 = 6563.2.
    expect(SKETCH_MARGIN).toBe(0.06);
    expect(g.viewBox).toBe('-989.1 -4711.6 1978.2 6563.2');
    expect(g.shapes.map((s) => [s.elementId, s.role])).toEqual([
      ['s', 'support'],
      ['h1', 'pressure'],
      ['c', 'pressure'],
      ['h2', 'pressure'],
    ]);
    // Skirt: r 510 from y 1500 (z −1500) to 0.
    expect(g.shapes[0]!.d).toBe('M510 1500 L510 0 L-510 0 L-510 1500 Z');
  });

  it('an empty layout still has a valid view box', () => {
    const g = sketchGeometry(bodyLayout({ orientation: 'horizontal', elements: [] }));
    expect(g.shapes).toEqual([]);
    expect(g.tlToTl).toBeUndefined();
    expect(g.viewBox).toBe('-0.1 -0.1 0.1 0.1');
  });
});
