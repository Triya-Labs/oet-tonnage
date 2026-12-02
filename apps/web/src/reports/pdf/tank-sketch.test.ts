// Tank elevation in the PDF (ADR-0079): the SVG path strings of `tankSketchView` become vector shapes. A recording
// stub stands in for jsPDF, so the test checks what is drawn and where without parsing a PDF.
import { tankSketch, type TankBody } from '@oet/tonnage-core';
import type { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import { drawTankSketch, parsePath, tankSketchBoxHeight } from './tank-sketch';

describe('parsePath', () => {
  it('reads closed polygons and several subpaths', () => {
    expect(parsePath('M-5 -3 L5 -3 L5 0 L-5 0 Z')).toEqual([
      {
        points: [
          [-5, -3],
          [5, -3],
          [5, 0],
          [-5, 0],
        ],
        closed: true,
      },
    ]);
    const two = parsePath('M0 0 L0 -10 M4 0 L4 -10');
    expect(two).toHaveLength(2);
    expect(two[1]!.closed).toBe(false);
  });
});

const BODY: TankBody = {
  kind: 'tank',
  diameter: 10000,
  courses: [
    { height: 2000, thickness: 10 },
    { height: 2000, thickness: 8 },
    { height: 1500, thickness: 6 },
  ],
  plateLength: 8000,
  bottom: { type: 'flat', sketchThickness: 8, annularWidth: 600, annularThickness: 10 },
  roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
  windGirders: [{ elevation: 3000 }],
  stairs: { type: 'ladder', height: 5500 },
};

function recorder() {
  const calls: { fn: string; args: unknown[] }[] = [];
  const doc = new Proxy(
    {},
    {
      get:
        (_t, fn: string) =>
        (...args: unknown[]) =>
          void calls.push({ fn, args }),
    },
  ) as unknown as jsPDF;
  return { doc, calls };
}

describe('drawTankSketch', () => {
  const sketch = tankSketch(BODY);
  const box = { x: 14, y: 40, width: 182, height: 90 };

  it('draws every shape inside the box, to one uniform scale', () => {
    const { doc, calls } = recorder();
    const scale = drawTankSketch(doc, box, 'T-1', sketch);
    const lines = calls.filter((c) => c.fn === 'lines');
    // 3 courses + bottom plate + 2 annular rings + roof + wind girder × 2 sides + ladder rails (2 subpaths) + cage.
    expect(lines.length).toBeGreaterThanOrEqual(3 + 1 + 2 + 1 + 2 + 1);
    // Scale: the drawing is at most the box wide and high; the tank is 10 m across, so paper mm per mm < 0.02.
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThan(0.02);
    for (const c of lines) {
      const [rel, x0, y0] = c.args as [[number, number][], number, number];
      let x = x0;
      let y = y0;
      for (const [dx, dy] of [[0, 0], ...rel] as [number, number][]) {
        x += dx;
        y += dy;
        expect(x).toBeGreaterThanOrEqual(box.x - 0.01);
        expect(x).toBeLessThanOrEqual(box.x + box.width + 0.01);
        expect(y).toBeGreaterThanOrEqual(box.y - 0.01);
        expect(y).toBeLessThanOrEqual(box.y + box.height + 0.01);
      }
    }
  });

  it('the shell height on paper is the shell height in mm × the scale (to scale)', () => {
    const { doc, calls } = recorder();
    const scale = drawTankSketch(doc, box, 'T-1', sketch);
    // The first drawn polygon is the bottom course (courses first): its height is 2000 mm.
    const first = calls.find((c) => c.fn === 'lines')!;
    const [rel] = first.args as [[number, number][]];
    const ys = rel.reduce<number[]>((acc, [, dy]) => [...acc, acc[acc.length - 1]! + dy], [0]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(2000 * scale, 6);
  });

  it('dashes the marks that have no entered size', () => {
    const { doc, calls } = recorder();
    drawTankSketch(doc, box, 'T-1', sketch);
    const dashed = calls.filter((c) => c.fn === 'setLineDashPattern' && (c.args[0] as number[]).length > 0);
    expect(dashed.length).toBeGreaterThan(0);
  });
});

describe('tankSketchBoxHeight', () => {
  it('follows the drawing aspect and stays within the limits', () => {
    const sketch = tankSketch(BODY);
    const h = tankSketchBoxHeight('T-1', sketch, 182);
    expect(h).toBeGreaterThanOrEqual(50);
    expect(h).toBeLessThanOrEqual(100);
    // A tank four times as wide for the same height is a squat strip: it takes the lower limit.
    const wide = tankSketch({ ...BODY, diameter: 40000 });
    expect(tankSketchBoxHeight('T-1', wide, 182)).toBeLessThan(h);
    expect(tankSketchBoxHeight('T-1', sketch, 182, { min: 120, max: 130 })).toBe(120);
  });
});
