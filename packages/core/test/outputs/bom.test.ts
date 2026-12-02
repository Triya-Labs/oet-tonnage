// BOM sections, bucket codes, nozzle schedule and insulation rows (docs/KERNEL.md §19.1).
import { describe, expect, it } from 'vitest';
import {
  BOM_SECTIONS,
  BOM_SECTION_OF,
  CATEGORIES,
  bomSections,
  bomSubtotals,
  bucketCode,
  buildDatasetIndex,
  createEvaluationContext,
  createNozzleBuilder,
  evaluateEquipment,
  insulationRows,
  nozzleSchedule,
  weightTriples,
  type Equipment,
  type EvaluationEnvironment,
} from '../../src/index';
import { BOLTING, FLANGE, PIPE } from '../datasets/fixtures';
import { equipment, project, settings, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';
import { NONE, line, smallResult } from './fixtures';

describe('bomSections', () => {
  it('groups lines by category into PRD §19.4 sections, in section order, with subtotals', () => {
    const { lines } = smallResult();
    const extra = [line('B1', 'bolting', 5), line('S1', 'support', 400), line('L9', 'pressure', 100)];
    const s = bomSections({ lines: [...lines, ...extra] });
    expect(s.map((x) => x.id)).toEqual(['pressure', 'nozzles', 'supports', 'insulation', 'liquids']);
    // pressure: L1 3600 + L2 800 + L9 100 = 4500; ordered 3600 + 1000 + 100 = 4700 (lines keep their order)
    expect(s[0]!.lines.map((l) => l.id)).toEqual(['L1', 'L2', 'L9']);
    expect(s[0]!.finishedKg).toBe(4500);
    expect(s[0]!.orderedKg).toBe(4700);
    // nozzles: N1 42.8 + bolting B1 5 = 47.8
    expect(s[1]!.lines.map((l) => l.id)).toEqual(['N1', 'B1']);
    expect(s[1]!.finishedKg).toBeCloseTo(47.8, 12);
    expect(s[4]!.finishedKg).toBe(30000);
  });

  it('every category has a section that is listed', () => {
    for (const c of CATEGORIES) expect(BOM_SECTIONS).toContain(BOM_SECTION_OF[c]);
  });

  it('no lines → no sections', () => {
    expect(bomSections({ lines: [] })).toEqual([]);
  });
});

describe('bomSubtotals', () => {
  it('splits a bucket by section with the allowance on its own row', () => {
    // pressure 4000 kg at 10 % allowance (400), nozzle 500 kg at 20 % (100), support 500 kg at 0 %.
    // A liquid line is operating-only, so the fabrication bucket skips it.
    // fabrication: modelled 4000 + 500 + 500 = 5000, allowance 400 + 100 = 500, total 5500.
    const lines = [
      line('P', 'pressure', 4000, { allowancePct: 0.1 }),
      line('N', 'nozzle', 500, { allowancePct: 0.2 }),
      line('S', 'support', 500),
      line('W', 'liquid', 9000, { buckets: { ...NONE, operating: true } }),
    ];
    const s = bomSubtotals({ lines });
    expect(s.bucket).toBe('fabrication');
    expect(s.sections.map((x) => x.id)).toEqual(['pressure', 'nozzles', 'supports']);
    expect(s.sections.map((x) => x.kg)).toEqual([4000, 500, 500]);
    expect(s.allowanceKg).toBeCloseTo(500, 9);
    expect(s.totalKg).toBeCloseTo(5500, 9);
    // shares of 5500: 4000/5500 = 8/11, 500/5500 = 1/11, allowance 500/5500 = 1/11
    expect(s.sections[0]!.share).toBeCloseTo(8 / 11, 12);
    expect(s.sections[1]!.share).toBeCloseTo(1 / 11, 12);
    expect(s.allowanceShare).toBeCloseTo(1 / 11, 12);
    // operating adds the liquid: modelled 14000, allowance 500, total 14500
    const o = bomSubtotals({ lines }, 'operating');
    expect(o.sections.map((x) => x.id)).toEqual(['pressure', 'nozzles', 'supports', 'liquids']);
    expect(o.totalKg).toBeCloseTo(14000 + 500, 9);
  });

  it('equals the kernel weight triple of the bucket', () => {
    const lines = [line('P', 'pressure', 1234.5, { allowancePct: 0.07 }), line('X', 'insulation', 88)];
    const t = weightTriples(lines).fabrication;
    const s = bomSubtotals({ lines });
    expect(s.totalKg).toBeCloseTo(t.total, 9);
    expect(s.allowanceKg).toBeCloseTo(t.allowance, 9);
  });

  it('no lines in the bucket → empty, zero shares', () => {
    const s = bomSubtotals({ lines: [] });
    expect(s).toEqual({ bucket: 'fabrication', sections: [], allowanceKg: 0, allowanceShare: 0, totalKg: 0 });
  });
});

describe('bucketCode', () => {
  it('prints the buckets a line lands in', () => {
    expect(
      bucketCode({ fabrication: true, empty: true, operating: true, shopHydro: true, siteHydro: true }),
    ).toBe('F E O SH SS');
    expect(bucketCode({ ...NONE, operating: true, siteHydro: true })).toBe('O SS');
    expect(bucketCode(NONE)).toBe('–');
  });
});

// The drum of test/evaluate/drum.test.ts, trimmed to what the schedule and insulation rows read.
const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([PIPE, FLANGE, BOLTING]).index,
  builders: { nozzles: createNozzleBuilder({ flangeCatalogue: 'testcat' }) },
};
const [H1, SH] = [uid('e1'), uid('e2')];
function drum(): Equipment {
  return equipment({
    id: uid('e0'),
    type: 'vessel-horizontal',
    body: {
      kind: 'vessel',
      orientation: 'horizontal',
      elements: [
        {
          id: H1,
          type: 'head-ellip',
          diameterBasis: 'ID',
          diameter: 2000,
          thickness: 14,
          straightFlange: 50,
        },
        { id: SH, type: 'shell', diameterBasis: 'ID', diameter: 2000, thickness: 12, length: 5900 },
      ],
    },
    nozzles: [
      // N1 on the shell, table projection; N2 on the head, own projection 300 and qty 2; N3 blind, no pad
      {
        id: uid('a1'),
        mark: 'N1',
        qty: 1,
        nps: 6,
        cls: 150,
        flangeType: 'WN',
        schedule: '40',
        blind: false,
        davit: false,
      },
      {
        id: uid('a2'),
        mark: 'N2',
        qty: 2,
        nps: 6,
        cls: 150,
        flangeType: 'WN',
        schedule: '40',
        projection: 300,
        blind: false,
        davit: false,
        elementId: H1,
      },
      {
        id: uid('a3'),
        mark: 'N3',
        qty: 1,
        nps: 6,
        cls: 150,
        flangeType: 'WN',
        schedule: '40',
        blind: true,
        pad: false,
        davit: false,
      },
    ],
    insulation: [
      {
        id: uid('b1'),
        elementIds: [],
        kind: 'hot',
        thickness: 50,
        density: 100,
        claddingKgPerM2: 5,
        extraPct: 0.1,
      },
    ],
  });
}

describe('nozzleSchedule and insulationRows on an evaluated drum', () => {
  const eq = drum();
  const r = evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
  const rows = nozzleSchedule(eq, r, settings());

  it('projection: the row value, else the table (NPS 6 ≤ 12 → 200 mm)', () => {
    expect(rows.map((x) => x.projectionMm)).toEqual([200, 300, 200]);
  });

  it('pad as built: OD = 2 × neck OD 100 = 200 mm, t = the element t (shell 12, head 14); none when pad false', () => {
    expect(rows[0]!.pad).toEqual({ odMm: 200, thicknessMm: 12 });
    expect(rows[1]!.pad).toEqual({ odMm: 200, thicknessMm: 14 });
    expect(rows[2]!.pad).toBeUndefined();
  });

  it('bolting only with a blind: 8 studs per nozzle (fixture bolting row 6|150); weight = nozzle + bolting line', () => {
    expect(rows[0]!.bolting).toBeUndefined();
    expect(rows[2]!.bolting?.studs).toBe(8);
    expect(rows[2]!.bolting?.note).toContain('stud Ø20');
    const kg = (id: string) => r.lines.find((l) => l.id === id)?.finishedKg ?? 0;
    expect(rows[2]!.kg).toBe(kg(`${uid('a3')}:nozzle`) + kg(`${uid('a3')}:bolting`));
    expect(rows[1]!.kg).toBe(kg(`${uid('a2')}:nozzle`));
    expect(rows[2]!.bolting!.kg).toBe(kg(`${uid('a3')}:bolting`));
  });

  it('LWN has no projection (the catalogue neck)', () => {
    const lwn = { ...eq, nozzles: [{ ...eq.nozzles[0]!, flangeType: 'LWN' as const }] };
    expect(nozzleSchedule(lwn, r, settings())[0]!.projectionMm).toBeUndefined();
  });

  it('insulation row: layer inputs and the area and masses of its primitives', () => {
    const [ins] = insulationRows(eq, r);
    const l = r.lines.find((x) => x.id === `${uid('b1')}:insulation`)!;
    const area = l.primitives.find((p) => p.id.endsWith(':insulation'))!.params['areaM2'] as number;
    // insulation kg = A × 0.050 m × 100 kg/m³ = 5·A; cladding kg = A × 5 kg/m²; line = 10·A
    expect(ins).toMatchObject({
      kind: 'hot',
      thicknessMm: 50,
      densityKgM3: 100,
      claddingKgPerM2: 5,
      extraPct: 0.1,
    });
    expect(ins!.areaM2).toBe(area);
    expect(ins!.insulationKg).toBeCloseTo(5 * area, 9);
    expect(ins!.claddingKg).toBeCloseTo(5 * area, 9);
    expect(ins!.kg).toBeCloseTo(10 * area, 9);
  });
});
