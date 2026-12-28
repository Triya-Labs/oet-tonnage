// MTO groupings (docs/KERNEL.md §19.2). Expected sums are worked by hand from test/outputs/fixtures.ts.
import { describe, expect, it } from 'vitest';
import { equipmentMto, mergeMto, stockSize, type Equipment } from '../../src/index';
import { SMALL_BODY, line, smallResult } from './fixtures';

const BODY = SMALL_BODY as unknown as Equipment['body'];
const SCRAP = { plate: 0.1, pipe: 0.05 };

describe('equipmentMto', () => {
  const mto = equipmentMto({ body: BODY }, smallResult(), { scrapPct: SCRAP });

  it('family × form rows: signed finished and ordered sums, scrap on ordered', () => {
    // cs|plate: finished 3600 + 800 + 15 − 4 = 4411; ordered 3600 + 1000 + 15 − 4 = 4611;
    //   scrap 4611 × 0.10 = 461.1; procurement 4611 + 461.1 = 5072.1
    // cs|forging: 11.8, no scrap entry → 0; cs|pipe: 20, scrap 20 × 0.05 = 1 → 21
    // order: family cs, then forms in PRD §14 order plate, forging, pipe
    expect(mto.byFamily.map((r) => [r.familyId, r.form])).toEqual([
      ['cs', 'plate'],
      ['cs', 'forging'],
      ['cs', 'pipe'],
    ]);
    const [plate, forging, pipe] = mto.byFamily;
    expect(plate!.finishedKg).toBeCloseTo(4411, 9);
    expect(plate!.orderedKg).toBeCloseTo(4611, 9);
    expect(plate!.scrapKg).toBeCloseTo(461.1, 9);
    expect(plate!.procurementKg).toBeCloseTo(5072.1, 9);
    expect(forging).toMatchObject({ finishedKg: 11.8, orderedKg: 11.8, scrapKg: 0, procurementKg: 11.8 });
    expect(pipe!.scrapKg).toBeCloseTo(1, 12);
    expect(pipe!.procurementKg).toBeCloseTo(21, 12);
  });

  it('spec × form × size rows: plate by thickness (head from its element), pipe by NPS and schedule', () => {
    // sorted by spec name: "SA-105" < "SA-106 Gr.B" < "SA-516-70"; plates t 12 before t 14
    // SA-516-70 t 12: 3600 + 15 − 4 = 3611 (ordered the same); t 14 (head E2): 800, ordered 1000, scrap 100
    expect(mto.bySpec.map((r) => [r.specName, r.form, r.thicknessMm, r.nps, r.schedule])).toEqual([
      ['SA-105', 'forging', undefined, undefined, undefined],
      ['SA-106 Gr.B', 'pipe', undefined, 6, '40'],
      ['SA-516-70', 'plate', 12, undefined, undefined],
      ['SA-516-70', 'plate', 14, undefined, undefined],
    ]);
    expect(mto.bySpec[1]!.lengthM).toBeCloseTo(0.7, 12);
    expect(mto.bySpec[2]!.finishedKg).toBeCloseTo(3611, 9);
    expect(mto.bySpec[2]!.orderedKg).toBeCloseTo(3611, 9);
    expect(mto.bySpec[3]).toMatchObject({ finishedKg: 800, orderedKg: 1000 });
    expect(mto.bySpec[3]!.scrapKg).toBeCloseTo(100, 9);
    expect(mto.bySpec[2]!.lengthM).toBeUndefined();
  });

  it('primitives without a material are unassigned; liquids and test water are left out', () => {
    // insulation 300 kg has no material; test water 30000 kg is excluded entirely
    expect(mto.unassignedKg).toBe(300);
  });

  it('multiplier scales every mass (equipment qty in a roll-up)', () => {
    const x2 = equipmentMto({ body: BODY }, smallResult(), { scrapPct: SCRAP, multiplier: 2 });
    // 2 × 5072.1 = 10144.2; 2 × 0.7 m = 1.4 m; 2 × 300 = 600
    expect(x2.byFamily[0]!.procurementKg).toBeCloseTo(10144.2, 9);
    expect(x2.bySpec[1]!.lengthM).toBeCloseTo(1.4, 12);
    expect(x2.unassignedKg).toBe(600);
  });

  it('anchor bolts are not in the MTO', () => {
    const r = smallResult();
    r.lines[0] = { ...r.lines[0]!, category: 'anchor-bolt' };
    const m = equipmentMto({ body: BODY }, r);
    // only the head (800), pad (15) and cut-out (−4) remain on cs|plate: 811
    expect(m.byFamily[0]!.finishedKg).toBeCloseTo(811, 9);
  });

  it('is deterministic and independent of primitive order', () => {
    const r = smallResult();
    const rev = { lines: r.lines, primitives: [...r.primitives].reverse() };
    const a = equipmentMto({ body: BODY }, r, { scrapPct: SCRAP });
    const b = equipmentMto({ body: BODY }, rev, { scrapPct: SCRAP });
    expect(b.byFamily.map((x) => [x.familyId, x.form])).toEqual(a.byFamily.map((x) => [x.familyId, x.form]));
    expect(b.bySpec.map((x) => [x.specId, x.thicknessMm])).toEqual(
      a.bySpec.map((x) => [x.specId, x.thicknessMm]),
    );
  });
});

describe('mergeMto', () => {
  it('sums rows with the same keys and keeps the sort', () => {
    const a = equipmentMto({ body: BODY }, smallResult(), { scrapPct: SCRAP });
    const b = equipmentMto({ body: BODY }, smallResult(), { scrapPct: SCRAP, multiplier: 3 });
    const m = mergeMto([a, b]);
    // (1 + 3) × 4411 = 17644; (1 + 3) × 0.7 m = 2.8 m; (1 + 3) × 300 = 1200
    expect(m.byFamily).toHaveLength(3);
    expect(m.bySpec).toHaveLength(4);
    expect(m.byFamily[0]!.finishedKg).toBeCloseTo(17644, 9);
    expect(m.bySpec[1]!.lengthM).toBeCloseTo(2.8, 12);
    expect(m.unassignedKg).toBe(1200);
    // inputs are not mutated
    expect(a.byFamily[0]!.finishedKg).toBeCloseTo(4411, 9);
  });

  it('of nothing is empty', () => {
    expect(mergeMto([])).toEqual({ byFamily: [], bySpec: [], unassignedKg: 0 });
  });
});

describe('stockSize', () => {
  const l = line('Q', 'pressure', 0);
  it('reads the size param of each form; unresolved (string) params are ignored', () => {
    expect(stockSize({ kind: 'cylinder', params: { t: 8 } }, 'plate', l)).toEqual({ thicknessMm: 8 });
    expect(stockSize({ kind: 'cylinder', params: { t: 'shell.t' } }, 'plate', l)).toEqual({});
    expect(stockSize({ kind: 'tube', params: { od: 19.05, wall: 1.65, L: 6000 } }, 'tube', l)).toEqual({
      odMm: 19.05,
      wallMm: 1.65,
    });
    expect(stockSize({ kind: 'section', params: { designation: 'ISMC 100', L: 1 } }, 'section', l)).toEqual({
      designation: 'ISMC 100',
    });
    const flat = { kind: 'bar' as const, params: { shape: 'flat', w: 50, t: 10, L: 900 } };
    // A bar is bought by its size in any material; one shaped like a tee must not read as a plate of its thickness.
    expect(stockSize(flat, 'plate', l)).toEqual({ designation: 'Flat 50 × 10' });
    expect(stockSize(flat, 'section', l)).toEqual({ designation: 'Flat 50 × 10' });
    expect(stockSize({ kind: 'section', params: { designation: 'ISMC 100', L: 1 } }, 'plate', l)).toEqual({
      designation: 'ISMC 100',
    });
    expect(stockSize({ kind: 'torus', params: { nps: 2, schedule: '80' } }, 'pipe', l)).toEqual({
      nps: 2,
      schedule: '80',
    });
    expect(stockSize({ kind: 'fixed', params: { kg: 1 } }, 'forging', l)).toEqual({});
  });
});
