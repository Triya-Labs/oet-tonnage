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
          stairs: { type: 'ladder', height: 3000 },
        }),
      ),
    );
    expect(v.shapes.filter((s) => s.id === 'eq1:wind-girder:0')).toHaveLength(2);
    expect(v.shapes.filter((s) => s.kind === 'curb-angle')).toHaveLength(2);
    expect(v.shapes.filter((s) => s.id === 'eq1:stairs').map((s) => s.kind)).toEqual(['ladder', 'cage']);
    expect(v.shapes.filter((s) => s.kind === 'wind-girder').every((s) => s.schematic)).toBe(true);
  });

  it('flags a roof without a slope as a stand-in', () => {
    const v = tankSketchView(EQ, tankSketch(body({ roof: { type: 'cone-self', thickness: 5 } })));
    expect(v.shapes.find((s) => s.kind === 'roof')!.schematic).toBe(true);
  });

  it('draws a spiral as one polyline, or a straight stand-in when its turns are unknown', () => {
    const stairs = { type: 'spiral', height: 3000 } as const;
    // Rules (synthetic): width 60, rise 200, tread 250. D_i = 1020 + 2 × 50 = 1120, D_c = 1180, run_c = 3000 ×
    // 250 / 200 = 3750, turns = 3750 / (π × 1180) = 1.0115; segments = ceil(1.0115 × 48) = 49 → 50 points.
    const rules = { widthMm: 60, riseMm: 200, treadMm: 250 };
    const spiral = tankSketchView(EQ, tankSketch(body({ stairs }), { stairRules: rules })).shapes.find(
      (s) => s.kind === 'stairs',
    )!;
    expect(spiral.schematic).toBe(false);
    expect(spiral.d.split(' L')).toHaveLength(50);
    // No rules, no turns: a straight dashed line up the right side at D_i / 2 = 560.
    const standIn = tankSketchView(EQ, tankSketch(body({ stairs }))).shapes.find((s) => s.kind === 'stairs')!;
    expect(standIn.schematic).toBe(true);
    expect(standIn.d).toBe('M560 0 L560 -3000');
  });
});
