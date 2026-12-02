// Tank quick-start (ADR-0077): the courses the form makes, its validation and the equipment it builds.
import { TankBodySchema } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  defaultTankQuickStart,
  quickStartCourses,
  tankQuickStartEquipment,
  validateTankQuickStart,
} from './tankQuickstart';

let n = 0;
const ctx = { newId: () => `id-${++n}`, subCategoryId: 'g1' };

describe('tank quick-start', () => {
  it('cuts the shell into equal courses and steps the thickness from the bottom to the top', () => {
    // 12000 ÷ 2400 = 5 courses of 2400; t = 6 + (14 − 6) × (4 − i) ÷ 4 = 14, 12, 10, 8, 6.
    const courses = quickStartCourses(defaultTankQuickStart('T'));
    expect(courses).toEqual([14, 12, 10, 8, 6].map((thickness) => ({ height: 2400, thickness })));
  });

  it('rounds the course count up and thicknesses up to the next mm', () => {
    // 10000 ÷ 3000 → 4 courses of 2500; t = 6 + 7 × (3 − i) ÷ 3 = 13, 10.67, 8.33, 6 → 13, 11, 9, 6.
    const courses = quickStartCourses({
      ...defaultTankQuickStart('T'),
      shellHeight: 10000,
      courseHeight: 3000,
      bottomCourseThickness: 13,
      topCourseThickness: 6,
    });
    expect(courses.map((c) => c.height)).toEqual([2500, 2500, 2500, 2500]);
    expect(courses.map((c) => c.thickness)).toEqual([13, 11, 9, 6]);
  });

  it('one course takes the bottom thickness', () => {
    const c = quickStartCourses({ ...defaultTankQuickStart('T'), shellHeight: 2000, courseHeight: 2400 });
    expect(c).toEqual([{ height: 2000, thickness: 14 }]);
  });

  it('validates', () => {
    const ok = { ...defaultTankQuickStart('T-1') };
    expect(validateTankQuickStart(ok)).toEqual({});
    expect(validateTankQuickStart({ ...ok, tag: ' ' }).tag).toBe('Tag cannot be empty.');
    expect(validateTankQuickStart({ ...ok, insideDiameter: 0 }).insideDiameter).toBe('Must be more than 0.');
    expect(validateTankQuickStart({ ...ok, courseHeight: 13000 }).courseHeight).toBe(
      'Must be at most the shell height (12000 mm).',
    );
    expect(validateTankQuickStart({ ...ok, courseHeight: 100 }).courseHeight).toBe(
      'That would be more than 40 courses.',
    );
  });

  it('builds a tank equipment the model accepts, with the roof’s needed field', () => {
    const cone = tankQuickStartEquipment(defaultTankQuickStart('T-1'), ctx);
    expect(cone.type).toBe('tank');
    expect(cone.tag).toBe('T-1');
    // Field-erected: no shop test, the site test fills the tank.
    expect(cone.hydrotest).toEqual({ shopFill: 'none', siteFill: 'full' });
    expect(TankBodySchema.safeParse(cone.body).success).toBe(true);
    if (cone.body.kind !== 'tank') throw new Error('not a tank');
    expect(cone.body.roof).toEqual({ type: 'cone-self', thickness: 5, slope: 0.0625 });
    expect(cone.body.windGirders).toEqual([]);
    expect(cone.body).not.toHaveProperty('curbAngle');
    const dome = tankQuickStartEquipment({ ...defaultTankQuickStart('T-2'), roofType: 'dome' }, ctx);
    expect(dome.body.kind === 'tank' && dome.body.roof).toEqual({
      type: 'dome',
      thickness: 5,
      domeRadius: 20000,
    });
    const flat = tankQuickStartEquipment({ ...defaultTankQuickStart('T-3'), roofType: 'flat' }, ctx);
    expect(flat.body.kind === 'tank' && flat.body.roof).toEqual({ type: 'flat', thickness: 5 });
  });
});
