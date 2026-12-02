// Tank elevation sketch geometry, M6 item 12 (docs/KERNEL.md §7.9, ADR-0072). Expected values are derived by hand
// in the comments. Drawing geometry only: no weights.
import { describe, expect, it } from 'vitest';
import { SKETCH_DOME_SEGMENTS, SKETCH_LADDER_OFFSET_MM, tankSketch, type TankBody } from '../../src/index';

/**
 * ID 9988, courses (bottom first) 0–2000 t 10, 2000–4000 t 8, 4000–5500 t 6 → shell 5500.
 * OD radii: 4994 + 10 = 5004, 4994 + 8 = 5002, 4994 + 6 = 5000 (roof edge Rr = 5000).
 */
function tank(over: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 9988,
    courses: [
      { height: 2000, thickness: 10 },
      { height: 2000, thickness: 8 },
      { height: 1500, thickness: 6 },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 6 },
    roof: { type: 'cone-self', thickness: 5, slope: 0.0625 },
    windGirders: [],
    ...over,
  };
}

describe('tankSketch', () => {
  it('stacks the courses with their outside radii', () => {
    const s = tankSketch(tank());
    expect(s.shellHeightMm).toBe(5500);
    expect(s.courses.map((c) => [c.bottomMm, c.topMm, c.outerRadiusMm])).toEqual([
      [0, 2000, 5004],
      [2000, 4000, 5002],
      [4000, 5500, 5000],
    ]);
    expect(s.courses.every((c) => c.innerRadiusMm === 4994)).toBe(true);
  });

  it('takes the bottom outline and annular ring from tankBottom', () => {
    // Db / 2 = lowest OD radius 5004 + 50 projection (ADR-0067) = 5054; sketch plate 6 thick, no ring.
    const s = tankSketch(tank());
    expect(s.bottom).toEqual({ radiusMm: 5054, sketchThicknessMm: 6, double: false });
    // An annular ring 700 wide, 12 thick sits at the edge; a double bottom is flagged.
    expect(
      tankSketch(
        tank({
          bottom: { type: 'double', sketchThickness: 6, annularWidth: 700, annularThickness: 12 },
        }),
      ).bottom,
    ).toEqual({
      radiusMm: 5054,
      sketchThicknessMm: 6,
      annular: { widthMm: 700, thicknessMm: 12 },
      double: true,
    });
  });

  it('draws a cone roof with rise slope × Rr', () => {
    // 0.0625 × 5000 = 312.5 → apex at 5500 + 312.5 = 5812.5.
    const s = tankSketch(tank());
    expect(s.roof.riseMm).toBe(312.5);
    expect(s.roof.schematic).toBe(false);
    expect(s.roof.profile).toEqual([
      { r: 5000, z: 5500 },
      { r: 0, z: 5812.5 },
    ]);
    expect(s.overallHeightMm).toBe(5812.5);
  });

  it('draws a dome as a spherical cap: Rd 13000 over Rr 5000 → rise 1000', () => {
    // base = √(13000² − 5000²) = √(169e6 − 25e6) = √144e6 = 12000; rise = 13000 − 12000 = 1000.
    const s = tankSketch(tank({ roof: { type: 'dome', thickness: 5, domeRadius: 13000 } }));
    expect(s.roof.riseMm).toBe(1000);
    expect(s.roof.profile).toHaveLength(SKETCH_DOME_SEGMENTS + 1);
    expect(s.roof.profile[0]).toEqual({ r: 5000, z: 5500 });
    const apex = s.roof.profile[SKETCH_DOME_SEGMENTS]!;
    expect(apex.r).toBe(0);
    expect(apex.z).toBeCloseTo(5500 + 1000, 9);
    // Mid-point r 2500: z = √(169e6 − 6.25e6) − 12000 = √162.75e6 − 12000 = 12756.9… − 12000 above the edge.
    const mid = s.roof.profile[SKETCH_DOME_SEGMENTS / 2]!;
    expect(mid.r).toBeCloseTo(2500, 9);
    expect(mid.z).toBeCloseTo(5500 + Math.sqrt(162.75e6) - 12000, 9);
    expect(s.overallHeightMm).toBeCloseTo(6500, 9);
  });

  it('draws a flat roof as a line on the shell top', () => {
    const s = tankSketch(tank({ roof: { type: 'flat', thickness: 5 } }));
    expect(s.roof.riseMm).toBe(0);
    expect(s.roof.schematic).toBe(false);
    expect(s.overallHeightMm).toBe(5500);
  });

  it('degrades to a flat stand-in when the cone slope or the dome radius is missing or too small', () => {
    for (const roof of [
      { type: 'cone-self', thickness: 5 },
      { type: 'cone-supported', thickness: 5 },
      { type: 'dome', thickness: 5 },
      { type: 'dome', thickness: 5, domeRadius: 4000 }, // Rd < Rr = 5000
    ] as const) {
      const s = tankSketch(tank({ roof }));
      expect(s.roof.schematic).toBe(true);
      expect(s.roof.riseMm).toBe(0);
      expect(s.overallHeightMm).toBe(5500);
    }
  });

  it('puts the curb angle on the top course and wind girders on their course', () => {
    const s = tankSketch(
      tank({
        curbAngle: { sectionId: 'ISA 65X65X6' },
        windGirders: [{ elevation: 3000 }, { elevation: 4000 }, { elevation: 9000 }],
      }),
    );
    expect(s.curbAngle).toEqual({ zMm: 5500, outerRadiusMm: 5000 });
    // 3000 is on course 2 (2000–4000, OD radius 5002); 4000 is a seam → upper course (radius 5000);
    // 9000 is above the 5500 shell → drawn at the top, flagged.
    expect(s.windGirders).toEqual([
      { index: 0, zMm: 3000, outerRadiusMm: 5002, aboveShell: false },
      { index: 1, zMm: 4000, outerRadiusMm: 5000, aboveShell: false },
      { index: 2, zMm: 5500, outerRadiusMm: 5000, aboveShell: true },
    ]);
    expect(tankSketch(tank()).curbAngle).toBeUndefined();
  });

  it('places a ladder off the shell OD and a spiral stairway on the access builder helix', () => {
    // Ladder: bottom-course OD radius 5004 + 300 drawing offset = 5304; 100 insulation moves it to 5404.
    const ladder = tankSketch(tank({ stairs: { type: 'ladder', height: 5000 } }));
    expect(SKETCH_LADDER_OFFSET_MM).toBe(300);
    expect(ladder.stairs).toEqual({
      type: 'ladder',
      heightMm: 5000,
      radiusMm: 5304,
      turns: 0,
      schematic: false,
    });
    expect(ladder.maxRadiusMm).toBe(5304);
    expect(
      tankSketch(tank({ stairs: { type: 'ladder', height: 5000 } }), { insulationMm: 100 }).stairs!.radiusMm,
    ).toBe(5404);
    // Spiral with rules (synthetic: width 600, rise 200, tread 250): D_i = 10008 + 2 × 50 = 10108,
    // D_c = 10708 → radius 5354; run_c = 5000 × 250 / 200 = 6250, turns = 6250 / (π × 10708) = 0.18579.
    const rules = { widthMm: 600, riseMm: 200, treadMm: 250 };
    const spiral = tankSketch(tank({ stairs: { type: 'spiral', height: 5000 } }), { stairRules: rules });
    expect(spiral.stairs!.radiusMm).toBe(5354);
    expect(spiral.stairs!.turns).toBeCloseTo(6250 / (Math.PI * 10708), 12);
    expect(spiral.stairs!.turns).toBeCloseTo(0.18579, 5);
    expect(spiral.stairs!.schematic).toBe(false);
    // Without rise and tread (no rules loaded, no turns entered) the turns are unknown: a flagged stand-in on D_i.
    const noRules = tankSketch(tank({ stairs: { type: 'spiral', height: 5000 } }));
    expect(noRules.stairs).toEqual({
      type: 'spiral',
      heightMm: 5000,
      radiusMm: 5054,
      turns: 0,
      schematic: true,
    });
    // Entered turns, clearance, width and insulation: D_i = 10008 + 2 × 100 + 2 × 80 = 10368, D_c = 10968,
    // radius 5484; the entered turns win over the rules.
    const entered = tankSketch(
      tank({ stairs: { type: 'spiral', height: 5000, turns: 0.75, clearance: 80, width: 600 } }),
      { insulationMm: 100, stairRules: rules },
    );
    expect(entered.stairs).toEqual({
      type: 'spiral',
      heightMm: 5000,
      radiusMm: 5484,
      turns: 0.75,
      schematic: false,
    });
  });

  it('is deterministic and never throws on a single thin course', () => {
    const body = tank({ courses: [{ height: 1000, thickness: 5 }] });
    expect(tankSketch(body)).toEqual(tankSketch(body));
    expect(tankSketch(body).overallHeightMm).toBeGreaterThan(1000);
  });
});
