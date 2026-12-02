// Cost estimate (docs/KERNEL.md §19.6, PRD §16, ADR-0090). Rate cards here are SYNTHETIC TEST INPUTS in a made-up
// currency "XC": the product ships no prices. Every expected value is worked by hand from test/outputs/fixtures.ts.
import { describe, expect, it } from 'vitest';
import {
  equipmentCost,
  equipmentMto,
  evaluateProject,
  projectCost,
  rateCardIssues,
  type Equipment,
  type EquipmentResult,
  type EvaluatedLine,
  type EvaluationEnvironment,
  type PrimitiveResult,
  type RateCard,
} from '../../src/index';
import { drumBody, equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';
import { NONE, line, smallResult } from './fixtures';

const SCRAP = { plate: 0.1, pipe: 0.05 };
const FAB_ONLY = { ...NONE, fabrication: true, empty: true, operating: true };

/**
 * The fixture's lines with the buckets and allowance a preliminary drum would have:
 * L1, L2 pressure (allowance 0.10) and N1 nozzle (0.20) in fabrication; X insulation (0.10) outside fabrication;
 * W test water in no bucket here (it is left out of the material cost whatever its buckets).
 */
function costResult(): Pick<EquipmentResult, 'equipmentId' | 'lines' | 'primitives'> {
  const r = smallResult();
  const pct: Record<string, number> = { L1: 0.1, L2: 0.1, N1: 0.2, X: 0.1, W: 0 };
  const lines = r.lines.map((l) => ({
    ...l,
    allowancePct: pct[l.id]!,
    buckets: l.id === 'X' ? { ...NONE, empty: true, operating: true } : l.id === 'W' ? NONE : FAB_ONLY,
  }));
  return { equipmentId: uid('e1'), lines, primitives: r.primitives };
}

const CARD: RateCard = {
  currency: 'XC',
  material: [
    { familyId: 'cs', form: 'plate', ratePerKg: 2 },
    { familyId: 'cs', form: 'pipe', ratePerKg: 3 },
    { familyId: 'cs', form: 'forging', specId: 'sa-105', ratePerKg: 5 },
  ],
  fabrication: [
    { equipmentClass: 'vessel-horizontal', familyId: 'cs', ratePerKg: 4 },
    { equipmentClass: 'vessel-vertical', familyId: 'cs', ratePerKg: 6 },
  ],
  extras: [
    { id: uid('x1'), label: 'NDT', kind: 'lump', value: 1000, scope: 'equipment' },
    { id: uid('x2'), label: 'Painting', kind: 'percent', value: 0.05, scope: 'equipment' },
    { id: uid('x3'), label: 'Transport', kind: 'lump', value: 5000, scope: 'project' },
    { id: uid('x4'), label: 'Overhead & profit', kind: 'percent', value: 0.1, scope: 'project' },
  ],
};

const HORIZONTAL = { type: 'vessel-horizontal' } as const;

describe('equipmentCost', () => {
  it('is undefined without a rate card', () => {
    expect(equipmentCost(HORIZONTAL, costResult(), undefined)).toBeUndefined();
  });

  const cost = equipmentCost(HORIZONTAL, costResult(), CARD, { scrapPct: SCRAP })!;

  it('material: family × form rows on ordered + scrap weight, spec rows where the card has one', () => {
    // Per primitive, priced kg = ordered × (1 + scrap of its form); allowance = cost × the line's allowance:
    //   L1 shell   3600 × 1.1 = 3960   × 2 = 7920    allowance × 0.1 = 792
    //   L2 head    1000 × 1.1 = 1100   × 2 = 2200                     220
    //   N1 pad       15 × 1.1 = 16.5   × 2 = 33       × 0.2 =          6.6
    //   N1 cut-out   −4 × 1.1 = −4.4   × 2 = −8.8                     −1.76
    //   N1 neck      20 × 1.05 = 21    × 3 = 63                       12.6
    //   N1 flange  11.8 (no forging scrap) × 5 (SA-105 row) = 59      11.8
    // cs|plate: 5072.1 kg (= the MTO procurement kg), 10 144.2, allowance 1016.84
    expect(cost.currency).toBe('XC');
    expect(cost.material.rows.map((r) => [r.familyId, r.form, r.specId, r.ratePerKg])).toEqual([
      ['cs', 'plate', undefined, 2],
      ['cs', 'forging', 'sa-105', 5],
      ['cs', 'pipe', undefined, 3],
    ]);
    const [plate, forging, pipe] = cost.material.rows;
    expect(plate!.orderedKg).toBeCloseTo(4611, 9);
    expect(plate!.scrapKg).toBeCloseTo(461.1, 9);
    expect(plate!.kg).toBeCloseTo(5072.1, 9);
    expect(plate!.cost.modelled).toBeCloseTo(10144.2, 9);
    expect(plate!.cost.allowance).toBeCloseTo(1016.84, 9);
    expect(plate!.cost.total).toBeCloseTo(11161.04, 9);
    expect(forging!.cost.modelled).toBeCloseTo(59, 9);
    expect(forging!.cost.allowance).toBeCloseTo(11.8, 9);
    expect(pipe!.kg).toBeCloseTo(21, 9);
    expect(pipe!.cost.modelled).toBeCloseTo(63, 9);
    expect(pipe!.cost.allowance).toBeCloseTo(12.6, 9);
    // Σ: 10 144.2 + 59 + 63 = 10 266.2; allowance 1016.84 + 11.8 + 12.6 = 1041.24
    expect(cost.material.cost.modelled).toBeCloseTo(10266.2, 9);
    expect(cost.material.cost.allowance).toBeCloseTo(1041.24, 9);
    expect(cost.material.cost.total).toBeCloseTo(11307.44, 9);
    expect(plate!.basis).toBe('cs plate: 5,072.1 kg (ordered 4,611 + scrap 461.1) × 2 XC/kg = 10,144.2 XC');
  });

  it('material kg per family × form equals the MTO procurement kg', () => {
    const mto = equipmentMto(undefined, costResult(), { scrapPct: SCRAP });
    for (const row of mto.byFamily) {
      const c = cost.material.rows.find((r) => r.familyId === row.familyId && r.form === row.form)!;
      expect(c.kg).toBeCloseTo(row.procurementKg, 9);
    }
  });

  it('insulation and loose items without a material are not priced by a material rate (info)', () => {
    // X insulation 300 kg has no material; W test water is not material at all
    expect(cost.unpriced.unassignedKg).toBe(300);
    expect(cost.diagnostics.map((d) => d.code)).toEqual(['cost.unassigned-mass']);
  });

  it('fabrication: equipment class × main family on the fabrication weight (finished)', () => {
    // fabrication lines L1 + L2 + N1 = 3600 + 800 + 42.8 = 4442.8 kg (the head's 1000 kg blank is not fabricated
    // weight); allowance 360 + 80 + 8.56 = 448.56 kg; every material on them is cs.
    // vessel-horizontal × cs = 4: 4442.8 × 4 = 17 771.2; allowance 448.56 × 4 = 1794.24
    expect(cost.equipmentClass).toBe('vessel-horizontal');
    expect(cost.fabrication.rows).toHaveLength(1);
    const f = cost.fabrication.rows[0]!;
    expect(f).toMatchObject({ equipmentClass: 'vessel-horizontal', familyId: 'cs', ratePerKg: 4 });
    expect(f.kg).toBeCloseTo(4442.8, 9);
    expect(f.allowanceKg).toBeCloseTo(448.56, 9);
    expect(f.cost.modelled).toBeCloseTo(17771.2, 9);
    expect(f.cost.allowance).toBeCloseTo(1794.24, 9);
    expect(f.basis).toBe('vessel-horizontal, cs: 4,442.8 kg × 4 XC/kg = 17,771.2 XC');
  });

  it('extras: equipment lumps, then equipment percentages on material + fabrication + lumps', () => {
    // subtotal = 10 266.2 + 17 771.2 + 1000 = 29 037.4; allowance 1041.24 + 1794.24 + 0 = 2835.48
    // painting 5 %: 1451.87, allowance 141.774
    expect(cost.extras.rows.map((r) => r.label)).toEqual(['NDT', 'Painting']);
    const [ndt, paint] = cost.extras.rows;
    expect(ndt!.cost).toEqual({ modelled: 1000, allowance: 0, total: 1000 });
    expect(paint!.cost.modelled).toBeCloseTo(1451.87, 9);
    expect(paint!.cost.allowance).toBeCloseTo(141.774, 9);
    expect(paint!.base!.modelled).toBeCloseTo(29037.4, 9);
    // total 29 037.4 + 1451.87 = 30 489.27; allowance 2835.48 + 141.774 = 2977.254; Σ 33 466.524
    expect(cost.total.modelled).toBeCloseTo(30489.27, 9);
    expect(cost.total.allowance).toBeCloseTo(2977.254, 9);
    expect(cost.total.total).toBeCloseTo(33466.524, 9);
    // uncertainty = allowance ÷ modelled = 2977.254 / 30 489.27 = 0.0976492…
    expect(cost.uncertaintyPct).toBeCloseTo(0.0976492, 7);
  });

  it('a spec row overrides the family × form row for that spec only', () => {
    // + cs plate SA-516-70 at 2.5: every plate primitive is SA-516-70 → 5072.1 × 2.5 = 12 680.25
    const card: RateCard = {
      ...CARD,
      material: [...CARD.material, { familyId: 'cs', form: 'plate', specId: 'sa-516-70', ratePerKg: 2.5 }],
    };
    const c = equipmentCost(HORIZONTAL, costResult(), card, { scrapPct: SCRAP })!;
    const plates = c.material.rows.filter((r) => r.form === 'plate');
    expect(plates.map((r) => r.specId)).toEqual(['sa-516-70']);
    expect(plates[0]!.cost.modelled).toBeCloseTo(12680.25, 9);
  });

  it('a family × form with no rate is unpriced with a warning, and left out of the cost', () => {
    const card: RateCard = { ...CARD, material: CARD.material.filter((r) => r.form !== 'pipe') };
    const c = equipmentCost(HORIZONTAL, costResult(), card, { scrapPct: SCRAP })!;
    // pipe 21 kg unpriced; material = 10 266.2 − 63 = 10 203.2
    expect(c.unpriced.material).toEqual([{ familyId: 'cs', form: 'pipe', kg: 21 }]);
    expect(c.material.cost.modelled).toBeCloseTo(10203.2, 9);
    const d = c.diagnostics.find((x) => x.code === 'cost.material-rate-missing')!;
    expect(d.severity).toBe('warning');
    expect(d.message).toContain('cs pipe');
  });

  it('the forging spec row does not price another forging spec', () => {
    const r = costResult();
    r.primitives = r.primitives!.map((p) =>
      p.id === 'N1:flange'
        ? { ...p, material: { ...p.material!, specId: 'a-350-lf2', specName: 'A350 LF2' } }
        : p,
    );
    const c = equipmentCost(HORIZONTAL, r, CARD, { scrapPct: SCRAP })!;
    expect(c.unpriced.material).toEqual([{ familyId: 'cs', form: 'forging', specId: 'a-350-lf2', kg: 11.8 }]);
  });

  it('no fabrication row for the class × family: unpriced fabrication kg with a warning', () => {
    const c = equipmentCost({ type: 'tank' }, costResult(), CARD, { scrapPct: SCRAP })!;
    expect(c.fabrication.rows).toEqual([]);
    expect(c.unpriced.fabrication).toHaveLength(1);
    expect(c.unpriced.fabrication[0]).toMatchObject({ equipmentClass: 'tank', familyId: 'cs' });
    expect(c.unpriced.fabrication[0]!.kg).toBeCloseTo(4442.8, 9);
    expect(c.diagnostics.map((d) => d.code)).toContain('cost.fabrication-rate-missing');
  });

  it('fabrication lines without a material are priced at the main family', () => {
    // + loose 50 kg in fabrication, no material: 4442.8 + 50 = 4492.8 kg × 4 = 17 971.2
    const r = costResult();
    r.lines = [...r.lines, line('Y', 'loose', 50, { buckets: FAB_ONLY })];
    r.primitives = [
      ...r.primitives!,
      { lineId: 'Y', id: 'Y:kg', kind: 'fixed', qty: 1, finishedKg: 50, basis: '' },
    ];
    const c = equipmentCost(HORIZONTAL, r, CARD, { scrapPct: SCRAP })!;
    expect(c.fabrication.rows[0]!.kg).toBeCloseTo(4492.8, 9);
    expect(c.fabrication.rows[0]!.cost.modelled).toBeCloseTo(17971.2, 9);
  });

  it('nothing with a material in fabrication: no family, so fabrication is unpriced (warning)', () => {
    const r = {
      equipmentId: uid('e2'),
      lines: [line('Y', 'loose', 50, { buckets: FAB_ONLY })],
      primitives: [
        { lineId: 'Y', id: 'Y:kg', kind: 'fixed', qty: 1, finishedKg: 50, basis: '' } as PrimitiveResult,
      ],
    };
    const c = equipmentCost({ type: 'custom' }, r, CARD)!;
    expect(c.unpriced.fabrication).toEqual([{ equipmentClass: 'custom', kg: 50 }]);
    expect(c.diagnostics.map((d) => d.code)).toContain('cost.fabrication-family-missing');
    // only the equipment extras: 1000 lump + 5 % = 1050
    expect(c.total.modelled).toBeCloseTo(1050, 9);
  });

  it('main family = largest fabricated mass with a material; a tie goes to the first family id', () => {
    const mk = (id: string, familyId: string, kg: number): [EvaluatedLine, PrimitiveResult] => [
      line(id, 'pressure', kg, { buckets: FAB_ONLY }),
      {
        lineId: id,
        id: `${id}:p`,
        kind: 'cylinder',
        qty: 1,
        finishedKg: kg,
        basis: '',
        material: { specId: `${familyId}-plate`, specName: familyId, familyId, form: 'plate' },
      },
    ];
    const card: RateCard = {
      currency: 'XC',
      material: [],
      fabrication: [
        { equipmentClass: 'reactor', familyId: 'cs', ratePerKg: 1 },
        { equipmentClass: 'reactor', familyId: 'ss316', ratePerKg: 10 },
      ],
      extras: [],
    };
    const build = (parts: [EvaluatedLine, PrimitiveResult][]) => ({
      equipmentId: uid('e3'),
      lines: parts.map((p) => p[0]),
      primitives: parts.map((p) => p[1]),
    });
    // ss316 600 > cs 400: 1000 kg × 10 = 10 000
    const a = equipmentCost({ type: 'reactor' }, build([mk('A', 'cs', 400), mk('B', 'ss316', 600)]), card)!;
    expect(a.fabrication.rows[0]).toMatchObject({ familyId: 'ss316' });
    expect(a.fabrication.cost.modelled).toBeCloseTo(10000, 9);
    // 500 = 500: "cs" < "ss316" → 1000 × 1 = 1000
    const b = equipmentCost({ type: 'reactor' }, build([mk('B', 'ss316', 500), mk('A', 'cs', 500)]), card)!;
    expect(b.fabrication.rows[0]).toMatchObject({ familyId: 'cs' });
    expect(b.fabrication.cost.modelled).toBeCloseTo(1000, 9);
  });

  describe('exchanger bundle', () => {
    const plate = (familyId: string, form: 'plate' | 'tube') => ({
      specId: `${familyId}-${form}`,
      specName: `${familyId} ${form}`,
      familyId,
      form,
    });
    // S shell 1000 kg cs plate; T tubes 600 kg ss316 tube, the bundle
    const r = {
      equipmentId: uid('e4'),
      lines: [
        line('S', 'pressure', 1000, { buckets: FAB_ONLY }),
        line('T', 'pressure', 600, { buckets: FAB_ONLY }),
      ],
      primitives: [
        {
          lineId: 'S',
          id: 'S:p',
          kind: 'cylinder',
          qty: 1,
          finishedKg: 1000,
          basis: '',
          material: plate('cs', 'plate'),
        },
        {
          lineId: 'T',
          id: 'T:p',
          kind: 'tube',
          qty: 1,
          finishedKg: 600,
          basis: '',
          material: plate('ss316', 'tube'),
        },
      ] as PrimitiveResult[],
      bundle: { modelled: 600, allowance: 0, total: 600, lineIds: ['T'] },
    };
    const base = {
      currency: 'XC',
      material: [],
      extras: [],
    };

    it('with an exchanger-bundle row, the bundle lines are priced apart at their own main family', () => {
      // shell part: exchanger × cs 1000 × 3 = 3000; bundle: exchanger-bundle × ss316 600 × 8 = 4800
      const card: RateCard = {
        ...base,
        fabrication: [
          { equipmentClass: 'exchanger', familyId: 'cs', ratePerKg: 3 },
          { equipmentClass: 'exchanger-bundle', familyId: 'ss316', ratePerKg: 8 },
        ],
      };
      const c = equipmentCost({ type: 'exchanger' }, r, card)!;
      expect(c.fabrication.rows.map((x) => [x.equipmentClass, x.familyId, x.kg])).toEqual([
        ['exchanger', 'cs', 1000],
        ['exchanger-bundle', 'ss316', 600],
      ]);
      expect(c.fabrication.cost.modelled).toBeCloseTo(7800, 9);
    });

    it('without one, the whole exchanger is one class at its main family', () => {
      // cs 1000 > ss316 600 → exchanger × cs: 1600 × 3 = 4800
      const card: RateCard = {
        ...base,
        fabrication: [{ equipmentClass: 'exchanger', familyId: 'cs', ratePerKg: 3 }],
      };
      const c = equipmentCost({ type: 'exchanger' }, r, card)!;
      expect(c.fabrication.rows.map((x) => [x.equipmentClass, x.familyId, x.kg])).toEqual([
        ['exchanger', 'cs', 1600],
      ]);
      expect(c.fabrication.cost.modelled).toBeCloseTo(4800, 9);
    });
  });

  it('is deterministic and independent of primitive order', () => {
    const r = costResult();
    const rev = { ...r, primitives: [...r.primitives!].reverse() };
    expect(equipmentCost(HORIZONTAL, rev, CARD, { scrapPct: SCRAP })).toEqual(cost);
  });
});

describe('projectCost', () => {
  // Two equipment with the fixture result: A horizontal × 2, B vertical × 1 (fabrication rate 6).
  const eqA = { id: uid('a1'), tag: 'V-101', qty: 2, type: 'vessel-horizontal' as const };
  const eqB = {
    id: uid('b1'),
    tag: 'C-201',
    qty: 1,
    type: 'vessel-vertical' as const,
    settingsOverride: { scrapPct: { plate: 0.1, pipe: 0.05 } },
  };
  const result = { equipment: [{ result: costResult() }, { result: costResult() }] };

  it('is undefined without a project rate card', () => {
    expect(
      projectCost({ settings: { scrapPct: SCRAP } as never, equipment: [eqA, eqB] }, result),
    ).toBeUndefined();
  });

  const pc = projectCost({ settings: { scrapPct: SCRAP, rateCard: CARD }, equipment: [eqA, eqB] }, result)!;

  it('per equipment: its own cost per unit and × qty', () => {
    // A per unit 30 489.27 / 2977.254 (above); × 2 = 60 978.54 / 5954.508
    // B: material 10 266.2 / 1041.24; fabrication 4442.8 × 6 = 26 656.8 / 448.56 × 6 = 2691.36;
    //   subtotal 37 923 / 3732.6; painting 5 % 1896.15 / 186.63; total 39 819.15 / 3919.23
    expect(pc.equipment.map((e) => [e.tag, e.qty])).toEqual([
      ['V-101', 2],
      ['C-201', 1],
    ]);
    expect(pc.equipment[0]!.total.modelled).toBeCloseTo(60978.54, 9);
    expect(pc.equipment[0]!.total.allowance).toBeCloseTo(5954.508, 9);
    expect(pc.equipment[1]!.cost.total.modelled).toBeCloseTo(39819.15, 9);
    expect(pc.equipment[1]!.cost.total.allowance).toBeCloseTo(3919.23, 9);
  });

  it('roll-up: Σ equipment × qty, project lumps, then project percentages', () => {
    // equipment Σ = 60 978.54 + 39 819.15 = 100 797.69; allowance 5954.508 + 3919.23 = 9873.738
    // + transport 5000 → 105 797.69; overhead & profit 10 %: 10 579.769 / 987.3738
    // total 116 377.459; allowance 10 861.1118; Σ 127 238.5708; uncertainty 10 861.1118 / 116 377.459 = 0.0933266
    expect(pc.equipmentTotal.modelled).toBeCloseTo(100797.69, 8);
    expect(pc.equipmentTotal.allowance).toBeCloseTo(9873.738, 8);
    expect(pc.extras.rows.map((r) => r.label)).toEqual(['Transport', 'Overhead & profit']);
    expect(pc.extras.rows[1]!.cost.modelled).toBeCloseTo(10579.769, 8);
    expect(pc.extras.rows[1]!.cost.allowance).toBeCloseTo(987.3738, 8);
    expect(pc.total.modelled).toBeCloseTo(116377.459, 8);
    expect(pc.total.allowance).toBeCloseTo(10861.1118, 8);
    expect(pc.total.total).toBeCloseTo(127238.5708, 8);
    expect(pc.uncertaintyPct).toBeCloseTo(0.0933266, 7);
  });

  it('merged material and fabrication rows × qty', () => {
    // cs plate: 5072.1 × (2 + 1) = 15 216.3 kg, 10 144.2 × 3 = 30 432.6
    const plate = pc.material.find((r) => r.form === 'plate')!;
    expect(plate.kg).toBeCloseTo(15216.3, 8);
    expect(plate.cost.modelled).toBeCloseTo(30432.6, 8);
    // fabrication: horizontal 4442.8 × 2 = 8885.6 kg → 35 542.4; vertical 4442.8 kg → 26 656.8
    expect(pc.fabrication.map((r) => [r.equipmentClass, r.familyId])).toEqual([
      ['vessel-horizontal', 'cs'],
      ['vessel-vertical', 'cs'],
    ]);
    expect(pc.fabrication[0]!.kg).toBeCloseTo(8885.6, 8);
    expect(pc.fabrication[0]!.cost.modelled).toBeCloseTo(35542.4, 8);
    expect(pc.fabrication[1]!.cost.modelled).toBeCloseTo(26656.8, 8);
  });

  it('an equipment scrap override is used for its material', () => {
    // B with no scrap: cs plate 3600 + 1000 + 15 − 4 = 4611 kg × 2 = 9222 instead of 10 144.2
    const noScrap = { ...eqB, settingsOverride: { scrapPct: {} } };
    const p = projectCost(
      { settings: { scrapPct: SCRAP, rateCard: CARD }, equipment: [eqA, noScrap] },
      result,
    )!;
    const plate = p.equipment[1]!.cost.material.rows.find((r) => r.form === 'plate')!;
    expect(plate.cost.modelled).toBeCloseTo(9222, 9);
  });

  it('carries the rate card issues and each equipment’s diagnostics', () => {
    expect(pc.diagnostics.filter((d) => d.code === 'cost.unassigned-mass')).toHaveLength(2);
    expect(pc.diagnostics.every((d) => d.sourceId !== undefined)).toBe(true);
  });
});

describe('rateCardIssues', () => {
  it('flags rows that repeat a key (the first one is used)', () => {
    const card: RateCard = {
      currency: 'XC',
      material: [
        { familyId: 'cs', form: 'plate', ratePerKg: 1 },
        { familyId: 'cs', form: 'plate', specId: 'sa-516-70', ratePerKg: 2 },
        { familyId: 'cs', form: 'plate', ratePerKg: 3 },
      ],
      fabrication: [
        { equipmentClass: 'tank', familyId: 'cs', ratePerKg: 1 },
        { equipmentClass: 'tank', familyId: 'cs', ratePerKg: 2 },
      ],
      extras: [
        { id: uid('x1'), label: 'A', kind: 'lump', value: 1, scope: 'project' },
        { id: uid('x1'), label: 'B', kind: 'lump', value: 1, scope: 'project' },
      ],
    };
    expect(rateCardIssues(card).map((d) => [d.code, d.path])).toEqual([
      ['cost.rate-duplicate', 'rateCard.material[2]'],
      ['cost.rate-duplicate', 'rateCard.fabrication[1]'],
      ['cost.extra-duplicate', 'rateCard.extras[1]'],
    ]);
    expect(rateCardIssues(CARD)).toEqual([]);
  });
});

describe('cost of an evaluated project', () => {
  const ENV: EvaluationEnvironment = {
    materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  };
  const eq: Equipment = equipment({
    id: uid('d1'),
    tag: 'V-101',
    type: 'vessel-horizontal',
    qty: 3,
    body: drumBody(),
  });
  const proj = project([eq]);

  it('material kg = MTO procurement kg and fabrication = fabrication modelled weight, at the card rates', () => {
    const res = evaluateProject(proj, ENV);
    const r = res.equipment[0]!.result;
    const mto = equipmentMto(eq, r, { scrapPct: proj.settings.scrapPct });
    const fam = mto.byFamily[0]!;
    const card: RateCard = {
      currency: 'XC',
      material: [{ familyId: fam.familyId, form: fam.form, ratePerKg: 2 }],
      fabrication: [{ equipmentClass: 'vessel-horizontal', familyId: fam.familyId, ratePerKg: 7 }],
      extras: [],
    };
    const pc = projectCost({ ...proj, settings: { ...proj.settings, rateCard: card } }, res)!;
    const c = pc.equipment[0]!.cost;
    expect(c.material.cost.modelled).toBeCloseTo(fam.procurementKg * 2, 6);
    expect(c.fabrication.cost.modelled).toBeCloseTo(r.weights.fabrication.modelled * 7, 6);
    // allowance of the fabrication cost = fabrication allowance weight × rate (every fabrication line priced)
    expect(c.fabrication.cost.allowance).toBeCloseTo(r.weights.fabrication.allowance * 7, 6);
    expect(pc.total.modelled).toBeCloseTo(
      3 * (fam.procurementKg * 2 + r.weights.fabrication.modelled * 7),
      6,
    );
  });
});
