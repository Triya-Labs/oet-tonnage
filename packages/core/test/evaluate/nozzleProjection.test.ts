// Projection measured from the centreline (docs/KERNEL.md §3.1, ADR-0141). Expected values by hand in the comments.
import { describe, expect, it } from 'vitest';
import { nozzleOffsetMm, type Body, type Element } from '../../src/index';

const elements: Element[] = [
  { id: 'h1', type: 'head-ellip', diameterBasis: 'ID', diameter: 2000, thickness: 12, straightFlange: 50 },
  { id: 's1', type: 'shell', diameterBasis: 'ID', diameter: 2000, thickness: 10, length: 4000 },
  {
    id: 'c1',
    type: 'cone',
    diameterBasis: 'ID',
    diameter: 2000,
    diameter2: 3000,
    thickness: 10,
    length: 1000,
  },
  { id: 's2', type: 'shell', diameterBasis: 'OD', diameter: 3000, thickness: 14, length: 3000 },
  { id: 'h2', type: 'head-hemi', diameterBasis: 'ID', diameter: 2972, thickness: 14 },
];
const vessel: Body = { kind: 'vessel', orientation: 'vertical', elements } as Body;

describe('nozzleOffsetMm', () => {
  it('a shell gives its outside radius; without an element the first shell', () => {
    // 2000/2 + 10 = 1010
    expect(nozzleOffsetMm(vessel, {})).toEqual({ from: 'centreline', mm: 1010 });
    expect(nozzleOffsetMm(vessel, { elementId: 's1' })).toEqual({ from: 'centreline', mm: 1010 });
    // OD basis: 3000/2 = 1500
    expect(nozzleOffsetMm(vessel, { elementId: 's2' })).toEqual({ from: 'centreline', mm: 1500 });
    // An elevation beyond the element does not move the nozzle off it.
    expect(nozzleOffsetMm(vessel, { elementId: 's1', elevation: 99000 })?.mm).toBe(1010);
  });

  it('a head is measured from its tangent line', () => {
    // 2:1 ellipsoidal, ID 2000: depth 500 + t 12 + straight flange 50 = 562
    const e = nozzleOffsetMm(vessel, { elementId: 'h1' });
    expect(e?.from).toBe('tangent');
    expect(e?.mm).toBeCloseTo(562, 6);
    // Hemispherical, ID 2972: depth 1486 + t 14 = 1500
    expect(nozzleOffsetMm(vessel, { elementId: 'h2' })?.mm).toBeCloseTo(1500, 6);
  });

  it('a cone gives the radius at the elevation', () => {
    const at = (elevation?: number) =>
      nozzleOffsetMm(vessel, { elementId: 'c1', ...(elevation !== undefined && { elevation }) })!.mm;
    // The middle of the cone lies halfway between its two ends; higher up it is wider.
    // Datum: tangent line of the first head; shell from 50 to 4050, cone 4050 to 5050.
    expect(at()).toBeCloseTo((at(4050) + at(5050)) / 2, 6);
    expect(at(5050) - at(4050)).toBeCloseTo(500, 6); // (3000 − 2000)/2
  });

  it('a tank gives the course at the elevation; its roof has no centreline to measure from', () => {
    const tank = {
      kind: 'tank',
      diameter: 10000,
      courses: [
        { height: 2000, thickness: 8 },
        { height: 2000, thickness: 6 },
      ],
      roof: { type: 'cone', thickness: 5, slope: 0.1 },
      bottom: { type: 'flat', plateThickness: 6, sketchThickness: 8 },
    } as unknown as Body;
    expect(nozzleOffsetMm(tank, { elevation: 500 })).toEqual({ from: 'centreline', mm: 5008 });
    expect(nozzleOffsetMm(tank, { elevation: 3000 })).toEqual({ from: 'centreline', mm: 5006 });
    expect(nozzleOffsetMm(tank, { elevation: 4500 })).toBeUndefined();
  });

  it('gives nothing without a diameter or a shell', () => {
    const open = { ...vessel, elements: [{ ...elements[1]!, diameter: 0 }] } as Body;
    expect(nozzleOffsetMm(open, {})).toBeUndefined();
    expect(nozzleOffsetMm({ ...vessel, elements: [] } as Body, {})).toBeUndefined();
  });
});
