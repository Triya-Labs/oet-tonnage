// Storage sphere template (ADR-0083): defaults from the kernel rule, validation and the equipment it builds.
import { EquipmentSchema } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  defaultSphereQuickStart,
  sphereQuickStartEquipment,
  sphereSupportDefaults,
  validateSphereQuickStart,
} from './sphereQuickstart';

let n = 0;
const ctx = {
  newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
};

describe('sphere quick-start', () => {
  it('opens on the sphere-storage case: 12 000 × 40, 8 columns, equator 6040 + 2500 = 8540', () => {
    // OD 12 080: π × 12 080 / 5000 = 7.59 → 8 columns (KERNEL §4.1 template rule)
    expect(defaultSphereQuickStart('EQ-2')).toEqual({
      tag: 'EQ-2',
      insideDiameter: 12000,
      thickness: 40,
      columnCount: 8,
      equatorHeight: 8540,
      columnSection: 'ISHB 450',
      bracingSection: 'ISA 100X100X10',
    });
  });

  it('follows the shell size: ID 20 000 × 50 → OD 20 100, π × 20 100 / 5000 = 12.63 → 14 columns, equator 12 550', () => {
    expect(sphereSupportDefaults(20000, 50)).toEqual({ columnCount: 14, equatorHeight: 12550 });
    expect(sphereSupportDefaults(0, 0)).toEqual({});
  });

  it('needs a tag, positive sizes, 3 … 64 whole columns and a column section', () => {
    const ok = defaultSphereQuickStart('TK-1');
    expect(validateSphereQuickStart(ok)).toEqual({});
    expect(validateSphereQuickStart({ ...ok, tag: ' ' }).tag).toBe('Tag cannot be empty.');
    expect(validateSphereQuickStart({ ...ok, insideDiameter: 0 }).insideDiameter).toBeDefined();
    expect(validateSphereQuickStart({ ...ok, columnCount: 2 }).columnCount).toBe(
      'Enter a whole number of columns from 3 to 64.',
    );
    expect(validateSphereQuickStart({ ...ok, columnCount: 6.5 }).columnCount).toBeDefined();
    expect(validateSphereQuickStart({ ...ok, columnSection: ' ' }).columnSection).toBeDefined();
    // A blank bracing section is allowed: no bracing.
    expect(validateSphereQuickStart({ ...ok, bracingSection: '' })).toEqual({});
  });

  it('builds a valid sphere: one sphere shell, columns, bracing, field-erected test', () => {
    const e = sphereQuickStartEquipment(defaultSphereQuickStart('TK-501'), ctx);
    expect(EquipmentSchema.safeParse(e).success).toBe(true);
    expect(e.type).toBe('sphere');
    expect(e.hydrotest).toEqual({ shopFill: 'none', siteFill: 'full' });
    expect(e.body.kind).toBe('vessel');
    if (e.body.kind !== 'vessel') return;
    expect(e.body.orientation).toBe('vertical');
    expect(e.body.elements).toHaveLength(1);
    expect(e.body.elements[0]).toMatchObject({
      type: 'sphere-shell',
      diameterBasis: 'ID',
      diameter: 12000,
      thickness: 40,
    });
    expect(e.body.sphere).toEqual({
      equatorHeight: 8540,
      columns: { sectionId: 'ISHB 450', count: 8 },
      bracing: { sectionId: 'ISA 100X100X10' },
    });
  });

  it('a blank bracing section leaves the bracing out', () => {
    const e = sphereQuickStartEquipment({ ...defaultSphereQuickStart('TK-2'), bracingSection: ' ' }, ctx);
    expect(e.body.kind === 'vessel' && e.body.sphere?.bracing).toBeUndefined();
  });
});
