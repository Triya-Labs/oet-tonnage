// Custom equipment template (ADR-0081): the form's validation and the equipment it builds.
import { EquipmentSchema } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  customQuickStartEquipment,
  defaultCustomQuickStart,
  validateCustomQuickStart,
} from './customQuickstart';

let n = 0;
const ctx = {
  newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
};

describe('custom quick-start', () => {
  it('opens empty on Datasheet', () => {
    expect(defaultCustomQuickStart('EQ-4')).toEqual({
      tag: 'EQ-4',
      description: '',
      lump: {},
      maturity: 'datasheet',
      notes: '',
    });
  });

  it('needs a tag and at least one bucket weight, and no negative weight', () => {
    const ok = { ...defaultCustomQuickStart('AC-1'), lump: { fabrication: 14200 } };
    expect(validateCustomQuickStart(ok)).toEqual({});
    expect(validateCustomQuickStart({ ...ok, tag: ' ' }).tag).toBe('Tag cannot be empty.');
    expect(validateCustomQuickStart(defaultCustomQuickStart('AC-1')).lump).toBe(
      'Enter a weight for at least one bucket.',
    );
    expect(validateCustomQuickStart({ ...ok, lump: { empty: -1 } })['lump.empty']).toBe(
      'Cannot be negative.',
    );
    // 0 is a weight (a bucket the user states as nothing), not a blank.
    expect(validateCustomQuickStart({ ...ok, lump: { operating: 0 } })).toEqual({});
  });

  it('builds a valid custom equipment with only the buckets given', () => {
    const eq = customQuickStartEquipment(
      {
        tag: ' AC-101 ',
        description: ' Air cooler, 4 bays ',
        lump: { fabrication: 14200, empty: 14200, operating: 15650 },
        maturity: 'preliminary',
        notes: 'Vendor budget quote rev 0',
      },
      ctx,
    );
    expect(EquipmentSchema.safeParse(eq).success).toBe(true);
    expect(eq).toMatchObject({
      tag: 'AC-101',
      type: 'custom',
      maturity: 'preliminary',
      notes: 'Vendor budget quote rev 0',
      subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
      body: {
        kind: 'custom',
        description: 'Air cooler, 4 bays',
        lump: { fabrication: 14200, empty: 14200, operating: 15650 },
      },
    });
    expect(Object.keys((eq.body as { lump: object }).lump)).toEqual(['fabrication', 'empty', 'operating']);
  });

  it('leaves out an empty description and notes', () => {
    const eq = customQuickStartEquipment(
      { ...defaultCustomQuickStart('X-1'), lump: { fabrication: 1 } },
      ctx,
    );
    expect(eq.notes).toBeUndefined();
    expect('description' in eq.body).toBe(false);
  });
});
