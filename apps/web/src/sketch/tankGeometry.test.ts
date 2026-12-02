// Tank sketch → SVG (ADR-0072): mirroring the kernel's elevation geometry about the axis. Coordinates in mm.
import { tankSketch, type TankBody } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { roofPath, tankSketchView } from './tankGeometry';

const EQ = 'eq1';

/** ID 1000, one course 0–3000 t 10 (OD radius 510), cone roof slope 0.1 (rise 51). */
function body(over: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 1000,
    courses: [{ height: 3000, thickness: 10 }],
    plateLength: 6000,
    bottom: { type: 'flat', sketchThickness: 6 },
    roof: { type: 'cone-self', thickness: 5, slope: 0.1 },
    windGirders: [],
    ...over,
  };
}

describe('tank sketch view', () => {
  it('mirrors a roof profile about the axis, z up the page', () => {
    expect(
      roofPath([
        { r: 510, z: 3000 },
        { r: 0, z: 3051 },
      ]),
    ).toBe('M510 -3000 L0 -3051 L0 -3051 L-510 -3000 Z');
  });

  it('draws a course as a rectangle of its OD radius, tagged with its line id', () => {
    const v = tankSketchView(EQ, tankSketch(body()));
    const course = v.shapes.find((s) => s.kind === 'course')!;
    expect(course.id).toBe('eq1:course:0');
    expect(course.d).toBe('M-510 -3000 L510 -3000 L510 0 L-510 0 Z');
    // Bottom plate: radius 510 + 50 = 560, 6 thick below z = 0.
    expect(v.shapes.find((s) => s.kind === 'bottom')!.d).toBe('M-560 0 L560 0 L560 6 L-560 6 Z');
  });

  it('fits the view to the widest mark and the overall height, with a margin', () => {
    // Overall 3051, bottom −6; widest 560 plus 1.5 glyph. glyph = 0.018 × max(3051, 1120) = 54.918.
    const v = tankSketchView(EQ, tankSketch(body()));
    const [minX, minY, w, h] = v.viewBox.split(' ').map(Number) as [number, number, number, number];
    expect(minX).toBeLessThan(-560);
    expect(minY).toBeLessThan(-3051);
    expect(minX + w).toBeGreaterThan(560);
    expect(minY + h).toBeGreaterThan(6);
    expect(v.glyph).toBeCloseTo(54.9, 1);
  });

  it('ties girders and the stairway to their line ids, both sides for rings', () => {
    const v = tankSketchView(
      EQ,
      tankSketch(
        body({
          curbAngle: { sectionId: 'x' },
          windGirders: [{ elevation: 1500 }],
          stairs: { type: 'ladder', kgPerM: 14, height: 3000 },
        }),
      ),
    );
    expect(v.shapes.filter((s) => s.id === 'eq1:wind-girder:0')).toHaveLength(2);
    expect(v.shapes.filter((s) => s.kind === 'curb-angle')).toHaveLength(2);
    expect(v.shapes.filter((s) => s.id === 'eq1:stairs').map((s) => s.kind)).toEqual(['ladder', 'cage']);
    expect(v.shapes.filter((s) => s.kind === 'wind-girder').every((s) => s.schematic)).toBe(true);
  });

  it('flags a roof without a slope as a stand-in and draws a spiral as one polyline', () => {
    const v = tankSketchView(
      EQ,
      tankSketch(
        body({
          roof: { type: 'cone-self', thickness: 5 },
          stairs: { type: 'spiral', kgPerM: 40, height: 3000 },
        }),
      ),
    );
    expect(v.shapes.find((s) => s.kind === 'roof')!.schematic).toBe(true);
    const spiral = v.shapes.find((s) => s.kind === 'stairs')!;
    expect(spiral.d.startsWith('M')).toBe(true);
    // D_h = 1020 + 2 × 50 = 1120; turns = 3000 / (π × 1120) = 0.8526; segments = ceil(0.8526 × 48) = 41 → 42 points.
    expect(spiral.d.split(' L')).toHaveLength(42);
  });
});
