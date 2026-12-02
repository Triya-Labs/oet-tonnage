// Hairpin / double-pipe template (ADR-0087): defaults, validation and the equipment it builds (three runs over the
// piping list, both sides in liquids). Weights are the kernel's: the built equipment is evaluated against the
// hairpin-double-pipe reference case.
import { EquipmentSchema } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import {
  defaultHairpinQuickStart,
  hairpinQuickStartEquipment,
  HAIRPIN_INNER_REACH_MM,
  HAIRPIN_STUB_MM,
  validateHairpinQuickStart,
} from './hairpinQuickstart';

let n = 0;
const ctx = {
  newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
};

describe('hairpin quick-start', () => {
  it('opens on the hairpin-double-pipe case: NPS 2 SCH 40 in NPS 4 SCH 40, 6 m legs, class 150, water both sides', () => {
    expect(defaultHairpinQuickStart('EQ-3')).toEqual({
      tag: 'EQ-3',
      legLength: 6000,
      innerNps: 2,
      innerSchedule: '40',
      outerNps: 4,
      outerSchedule: '40',
      nozzleNps: 2,
      flangeClass: 150,
      closureThickness: 10,
      tubeDensity: 1000,
      shellDensity: 1000,
    });
  });

  it('needs a tag, positive sizes, schedules, a whole class and an outer pipe larger than the inner', () => {
    const ok = defaultHairpinQuickStart('E-1');
    expect(validateHairpinQuickStart(ok)).toEqual({});
    expect(validateHairpinQuickStart({ ...ok, tag: '' }).tag).toBe('Tag cannot be empty.');
    expect(validateHairpinQuickStart({ ...ok, legLength: 0 }).legLength).toBe('Must be more than 0.');
    expect(validateHairpinQuickStart({ ...ok, innerSchedule: ' ' }).innerSchedule).toBeDefined();
    expect(validateHairpinQuickStart({ ...ok, flangeClass: 150.5 }).flangeClass).toBeDefined();
    expect(validateHairpinQuickStart({ ...ok, tubeDensity: -1 }).tubeDensity).toBeDefined();
    expect(validateHairpinQuickStart({ ...ok, tubeDensity: 0 })).toEqual({});
    expect(validateHairpinQuickStart({ ...ok, outerNps: 2 }).outerNps).toBe(
      'The outer pipe must be larger than the inner pipe.',
    );
  });

  it('builds a valid hairpin: vessel body with no elements, three runs, both sides, both tests', () => {
    const e = hairpinQuickStartEquipment(defaultHairpinQuickStart('E-401'), ctx);
    expect(EquipmentSchema.safeParse(e).success).toBe(true);
    expect(e.type).toBe('hairpin');
    expect(e.body).toEqual({ kind: 'vessel', orientation: 'horizontal', elements: [] });
    expect(e.liquids).toEqual([
      { side: 'tube', density: 1000 },
      { side: 'shell', density: 1000 },
    ]);
    expect(e.hydrotest).toEqual({ shopFill: 'full', siteFill: 'full' });
    const [inner, outer, nozzles] = e.piping;
    // inner: 2 × (6000 + 2 × 150) = 12 600; outer 2 × 6000 = 12 000; nozzles 4 × 150 = 600 (the reference case)
    expect(inner).toMatchObject({
      kind: 'run',
      nps: 2,
      schedule: '40',
      length: 2 * (6000 + 2 * HAIRPIN_INNER_REACH_MM),
      fittings: { returnBend: 1, flange: 2, flangePair: 2 },
      flange: { cls: 150, type: 'WN' },
      side: 'tube',
    });
    expect(inner!.kind === 'run' && inner!.length).toBe(12600);
    expect(outer).toMatchObject({
      kind: 'run',
      nps: 4,
      length: 12000,
      annulusOf: inner!.id,
      closures: { count: 4, thickness: 10 },
      side: 'shell',
    });
    expect(nozzles).toMatchObject({
      kind: 'run',
      nps: 2,
      length: 4 * HAIRPIN_STUB_MM,
      fittings: { returnBend: 1, flange: 2 },
      side: 'shell',
    });
    for (const p of e.piping) expect(p).toMatchObject({ location: 'external', shopFitted: true });
  });
});
