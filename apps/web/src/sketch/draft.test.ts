// Drafting layer (ADR-0104): dimensions, balloons, CG mark and the label rule. Coordinates in mm, derived by hand.
import { bodyLayout, type Element, type NozzleRow } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { cgMark, hDim, labelBoxes, overlaps, placeBalloons, textWidth, vDim, vesselDraft } from './draft';
import { sketchFittings } from './fittings';

const head = (id: string): Element => ({
  id,
  type: 'head-hemi',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
});
const shell: Element = {
  id: 'sh',
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 3000,
};
// Hemispherical heads on a 3000 mm shell, ID 1000, t 10: TLs at 0 and 3000, ends at −510 and 3510 (outside R 510).
const drum = (orientation: 'horizontal' | 'vertical') =>
  bodyLayout({ orientation, elements: [head('h1'), shell, head('h2')] });
const nozzle = (id: string, over: Partial<NozzleRow> = {}): NozzleRow => ({
  id,
  mark: id.toUpperCase(),
  qty: 1,
  nps: 6,
  cls: 150,
  flangeType: 'WN',
  schedule: '40',
  blind: false,
  davit: false,
  ...over,
});
const fit = (layout: ReturnType<typeof drum>, nozzles: NozzleRow[]) =>
  sketchFittings(layout, { nozzles, supports: [], projectionTable: [{ maxNps: 12, projectionMm: 200 }] });
const text = (kind: string, v: number) => `${kind} ${v}`;

describe('dimension geometry', () => {
  it('a horizontal dimension: line between the ends, extension lines past it, arrowheads at the ends', () => {
    // ls 100: line at y 800 from x 0 to 3000; extension lines from y 600 down to 800 + 0.5·100 = 850; text 30 above.
    const d = hDim('tl', 3000, 'TL', 0, 3000, 800, [600, 600], 100);
    expect(d.line).toEqual({ x1: 0, y1: 800, x2: 3000, y2: 800 });
    expect(d.ext).toBe('M0 600 L0 850 M3000 600 L3000 850');
    expect(d.label).toEqual({ x: 1500, y: 770, rotate: 0, fontSize: 110 });
    // Arrow length 0.8 ls = 80, half width 0.17 · 80 = 13.6: tip at the end, base 80 inside.
    expect(d.arrows.startsWith('M0 800 L80 813.6 L80 786.4 Z')).toBe(true);
    expect(d.box.maxX - d.box.minX).toBeCloseTo(textWidth('TL', 110), 6);
  });
  it('a vertical dimension rotates its text −90° and sits left of the line', () => {
    const d = vDim('id', 1000, 'ID', -500, 500, 4000, [3000, 3000], 100);
    expect(d.line).toEqual({ x1: 4000, y1: -500, x2: 4000, y2: 500 });
    expect(d.ext).toBe('M3000 -500 L4050 -500 M3000 500 L4050 500');
    expect(d.label).toEqual({ x: 3970, y: 0, rotate: -90, fontSize: 110 });
    expect(d.box.maxX).toBeLessThan(4000);
  });
  it('the arrowheads shrink on a short dimension', () => {
    const d = hDim('tl', 30, 'x', 0, 30, 50, [0, 0], 100);
    // Length min(80, 30/3) = 10.
    expect(d.arrows.startsWith('M0 50 L10 51.7 L10 48.3 Z')).toBe(true);
  });
});

describe('vesselDraft', () => {
  it('horizontal: TL–TL and overall stacked below, ID to the right, all outside the drawing', () => {
    const layout = drum('horizontal');
    const f = fit(layout, []);
    // ls = 0.035 · 4020 = 140.7; tangent-line half length 1.25 · 510 = 637.5; first line 2.2 ls = 309.54 below.
    expect(f.labelSize).toBeCloseTo(140.7, 6);
    const dr = vesselDraft({ layout, fittings: f, insideDiameterMm: 1000, text });
    expect(dr.dims.map((d) => d.kind)).toEqual(['tl', 'overall', 'id']);
    const [tl, overall, id] = dr.dims;
    expect(tl!.valueMm).toBe(3000);
    expect(overall!.valueMm).toBe(4020);
    expect(tl!.line.y1).toBeCloseTo(637.5 + 309.54, 1);
    expect(overall!.line.y1).toBeCloseTo(637.5 + 309.54 + 393.96, 1); // 2.8 ls further
    expect(tl!.line).toMatchObject({ x1: 0, x2: 3000 });
    expect(overall!.line).toMatchObject({ x1: -510, x2: 3510 });
    expect(id!.line.x1).toBeCloseTo(3510 + 309.54, 1);
    expect(id!.line).toMatchObject({ y1: -500, y2: 500 });
    expect(id!.label.rotate).toBe(-90);
    expect(dr.bounds.maxY).toBeGreaterThan(overall!.line.y1);
    expect(dr.bounds.maxX).toBeGreaterThan(id!.line.x1);
  });
  it('vertical: TL–TL and overall left (y = −z), ID above', () => {
    const layout = drum('vertical');
    const dr = vesselDraft({ layout, fittings: fit(layout, []), insideDiameterMm: 1000, text });
    const [tl, overall, id] = dr.dims;
    expect(tl!.line).toMatchObject({ y1: -3000, y2: 0 });
    expect(overall!.line).toMatchObject({ y1: -3510, y2: 510 });
    expect(tl!.line.x1).toBeCloseTo(-637.5 - 309.54, 1);
    expect(overall!.line.x1).toBeLessThan(tl!.line.x1);
    expect(id!.line).toMatchObject({ x1: -500, x2: 500 });
    expect(id!.line.y1).toBeLessThan(-3510);
  });
  it('leaves out the TL–TL dimension without two tangent lines and the ID without a diameter', () => {
    const layout = bodyLayout({ orientation: 'horizontal', elements: [shell] });
    const dr = vesselDraft({ layout, fittings: fit(layout, []), text });
    expect(dr.dims.map((d) => d.kind)).toEqual(['overall']);
  });
  it('the dimensions clear the nozzle balloons (they stack outside everything drawn)', () => {
    const layout = drum('horizontal');
    const f = fit(layout, [nozzle('n1', { elevation: 1500, orientationDeg: 180, projection: 600 })]);
    const dr = vesselDraft({ layout, fittings: f, insideDiameterMm: 1000, text });
    const b = dr.balloons[0]!;
    expect(dr.dims[0]!.line.y1).toBeGreaterThan(b.box.maxY);
  });
  it('draws the CG only when given one, on the axis at its position, and keeps it in the bounds', () => {
    const layout = drum('horizontal');
    const f = fit(layout, []);
    expect(vesselDraft({ layout, fittings: f, text }).cg).toBeUndefined();
    const dr = vesselDraft({ layout, fittings: f, cgMm: 1800, text });
    expect(dr.cg).toMatchObject({ cx: 1800, cy: 0 });
    expect(dr.cg!.r).toBeCloseTo(0.6 * f.labelSize, 1);
  });
  it('offsets the CG across the axis: horizontal +across is down the page, vertical +across is to the right', () => {
    const h = drum('horizontal');
    expect(
      vesselDraft({ layout: h, fittings: fit(h, []), cgMm: 1800, cgAcrossMm: 250, text }).cg,
    ).toMatchObject({
      cx: 1800,
      cy: 250,
    });
    // Vertical: z up the page is −y; across is x.
    const v = drum('vertical');
    expect(
      vesselDraft({ layout: v, fittings: fit(v, []), cgMm: 1800, cgAcrossMm: -120, text }).cg,
    ).toMatchObject({
      cx: -120,
      cy: -1800,
    });
  });
});

describe('cg mark', () => {
  it('is a circle with a cross and two filled quadrants', () => {
    const m = cgMark(100, -50, 10);
    expect(m.d).toContain('M90 -50 A10 10 0 1 0 110 -50');
    expect(m.d).toContain('M85 -50 L115 -50 M100 -65 L100 -35');
    expect(m.fill.split('Z').filter(Boolean)).toHaveLength(2);
    expect(m.box).toEqual({ minX: 85, minY: -65, maxX: 115, maxY: -35 });
  });
});

describe('balloons', () => {
  const layout = drum('horizontal');
  it('sit just beyond their tick, in the direction of the tick, with a leader to the rim', () => {
    // N1 at z 1500 pointing up (0°): tip (1500, −510 − 200) = (1500, −710). ls 140.7, r = max(0.95 ls, 0.62·ls·2/2 + 0.35 ls) = 0.97 ls.
    const f = fit(layout, [nozzle('n1', { elevation: 1500, orientationDeg: 0 })]);
    const [b] = placeBalloons(f.nozzles, f.labelSize, []);
    const r = 0.97 * f.labelSize;
    expect(b!.r).toBeCloseTo(r, 0);
    expect(b!.cx).toBe(1500);
    expect(b!.cy).toBeCloseTo(-710 - 0.5 * f.labelSize - r, 0);
    expect(b!.leader.startsWith('M1500 -710 L1500 ')).toBe(true);
    expect(b!.nudged).toBe(false);
    expect(b!.hidden).toBe(false);
  });
  it('a second nozzle at the same place moves aside; the first stays where it was', () => {
    const f = fit(layout, [
      nozzle('n1', { elevation: 1500, orientationDeg: 0 }),
      nozzle('n2', { elevation: 1500, orientationDeg: 0, mark: 'N2' }),
    ]);
    const [a, b] = placeBalloons(f.nozzles, f.labelSize, []);
    const alone = placeBalloons(f.nozzles.slice(0, 1), f.labelSize, [])[0]!;
    expect(a).toEqual(alone);
    expect(b!.nudged).toBe(true);
    expect(overlaps(a!.box, b!.box)).toBe(false);
  });
  it('moves out of the way of an obstacle, and is hidden when nothing is free (never overlaps)', () => {
    const f = fit(layout, [nozzle('n1', { elevation: 1500, orientationDeg: 0 })]);
    const first = placeBalloons(f.nozzles, f.labelSize, [])[0]!;
    const moved = placeBalloons(f.nozzles, f.labelSize, [first.box])[0]!;
    expect(moved.nudged).toBe(true);
    expect(overlaps(moved.box, first.box)).toBe(false);
    const wall = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: -750 };
    const hidden = placeBalloons(f.nozzles, f.labelSize, [wall])[0]!;
    expect(hidden.hidden).toBe(true);
    expect(labelBoxes({ balloons: [hidden], dims: [] })).toEqual([]);
  });
  it('is stable: the same input gives the same output', () => {
    const rows = ['n1', 'n2', 'n3'].map((id) => nozzle(id, { elevation: 1500, orientationDeg: 0 }));
    const f = fit(layout, rows);
    expect(placeBalloons(f.nozzles, f.labelSize, [])).toEqual(placeBalloons(f.nozzles, f.labelSize, []));
  });
});
