// Vessel presets (ADR-0081): stack, KO drum and filter housing open the vessel form with their own defaults and build
// plain vessels — no new body, no new physics.
import { EquipmentSchema } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { defaultQuickStart, quickStartEquipment, validateQuickStart } from './quickstart';
import { VESSEL_PRESETS, vesselPresetInput } from './vesselPresets';

let n = 0;
const ctx = {
  newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
  projectPlateSpecId: 'sa-516-70',
  partVersion: () => '1.0.0',
  insulation: undefined,
};

describe('vessel presets', () => {
  it('replace only the form defaults the preset states', () => {
    const base = defaultQuickStart('vertical' as const, 'V-1');
    const stack = vesselPresetInput(VESSEL_PRESETS.stack, 'V-1');
    expect(stack).toEqual({ ...base, ...VESSEL_PRESETS.stack.defaults });
    expect(stack.tag).toBe('V-1');
    expect(stack.plateSpecId).toBe('');
  });

  it.each(Object.values(VESSEL_PRESETS))('$id opens on a form that can be created as it is', (preset) => {
    const input = vesselPresetInput(preset, 'V-1');
    expect(validateQuickStart(input)).toEqual({});
    const eq = quickStartEquipment(input, ctx);
    expect(EquipmentSchema.safeParse(eq).success).toBe(true);
    expect(eq.type).toBe(
      preset.defaults.orientation === 'vertical' ? 'vessel-vertical' : 'vessel-horizontal',
    );
    expect(eq.body.kind).toBe('vessel');
  });

  it('are a tall skirted stack, a horizontal KO drum on saddles and a small vertical filter housing on legs', () => {
    expect(VESSEL_PRESETS.stack.defaults).toMatchObject({
      orientation: 'vertical',
      support: 'skirt',
      tlToTl: 30000,
    });
    expect(VESSEL_PRESETS['ko-drum'].defaults).toMatchObject({
      orientation: 'horizontal',
      support: 'saddles',
    });
    expect(VESSEL_PRESETS['filter-housing'].defaults).toMatchObject({
      orientation: 'vertical',
      support: 'legs',
      insideDiameter: 600,
    });
  });
});
