// Support sizes from the vessel's real load (docs/KERNEL.md §4.2, ADR-0121, ROADMAP M9 step 2), on the vendored datasets
// and built-in parts. The rule is that of `scripts/supports.pip/choose.py` in oet-datasets; the row expected for each
// load below is the row that script prints for it.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadDatasetsDir } from '../../bin/env';
import {
  allowableAxialMPa,
  chooseSupport,
  createDatasetResolver,
  createEvaluationContext,
  evaluateEquipment,
  exportPackage,
  landPackage,
  pipeLegUse,
  readPackage,
  type Element,
  type Equipment,
  type LoadSizedPart,
  type Pack,
  type PartInstance,
  type SizeTable,
  type SupportChoiceInput,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';

const loaded = loadDatasetsDir(fileURLToPath(new URL('../../../../datasets', import.meta.url)));
const datasets = createDatasetResolver(loaded.index);
const G = 9.81;

const choose = (
  part: LoadSizedPart,
  base: Record<string, number>,
  kn: number,
  more: Partial<SupportChoiceInput> = {},
) =>
  chooseSupport({
    part,
    base,
    typed: new Set(),
    totalKg: (kn * 1000) / G,
    loadCase: 'operating',
    emptyKg: 0,
    sets: 1,
    heightMm: 0,
    datasets,
    ...more,
  })!;

describe('column stress and pipe legs (AISC ASD)', () => {
  it('allowable axial stress at KL/r 100 and 150, Fy 240', () => {
    // Cc = √(2π²·200000/240) = 128.255. KL/r 100: x = 0.779697, x² = 0.607927, x³ = 0.473999
    //   Fa = (1 − 0.303964)·240 / (1.666667 + 0.292386 − 0.059250) = 167.0487/1.899803 = 87.930 MPa
    // KL/r 150 > Cc: 12π²·200000/(23·22500) = 23 687 051/517 500 = 45.772 MPa
    expect(allowableAxialMPa(100)).toBeCloseTo(87.93, 2);
    expect(allowableAxialMPa(150)).toBeCloseTo(45.772, 3);
  });

  it('NPS 6 Sch 40, 1500 long, 100 kN: 0.909 used on its own, 0.206 with bracing', () => {
    // A = π·161.163·7.112 = 3600.87 mm²; I = π/64·(168.275⁴ − 154.051⁴) = 11 713 659 mm⁴; r = 57.035 mm
    // K 2: KL/r = 3000/57.035 = 52.599 → Fa 121.323; axial 27.771/121.323 = 0.22890
    //   side load 10 kN × 1500 × 84.1375/I = 107.743 MPa over 0.66·240 = 158.4 → 0.68019;  Σ 0.90910
    // K 1: KL/r = 26.300 → Fa 134.839 → 27.771/134.839 = 0.20596
    expect(pipeLegUse(168.275, 7.112, 1500, 100, false)).toBeCloseTo(0.9091, 4);
    expect(pipeLegUse(168.275, 7.112, 1500, 100, true)).toBeCloseTo(0.20596, 5);
    // NPS 2 at 3 m: r = 20 mm, KL/r = 300 > 200, not accepted.
    expect(pipeLegUse(60.325, 3.9116, 3000, 1, false)).toBe(Infinity);
  });
});

describe('saddles', () => {
  const standard = {
    D: 3224,
    n_saddles: 2,
    w_s: 254,
    t_p: 15.875,
    t_base: 15.875,
    n_ribs: 7,
    w_wear: 279.4,
    t_wear: 12.7,
    w_rib: 212.725,
    t_rib: 12.7,
  };

  it('the standard size stays while it carries the load: 281 kN on each of two, 630 kN allowed', () => {
    const c = choose('builtin.saddle-set', standard, 2 * 281);
    expect(c.values).toEqual({});
    expect(c.check).toMatchObject({ rule: 'standard', count: 2, ratingKn: 630, standardKn: 630 });
    expect(c.check.loadKn).toBeCloseTo(281, 9);
  });

  it('988 kN on each: the 3200 mm saddle rated for 1200 kN, no dimension below the standard size', () => {
    const c = choose('builtin.saddle-set', standard, 2 * 988);
    expect(c.check).toMatchObject({ rule: 'heavier', ratingKn: 1200, standardKn: 630 });
    const row = datasets.row('support.saddle', '3200|1200');
    if (!row.ok) throw new Error('row missing');
    expect(c.values['t_p']).toBe(row.value.values['webRibThkMm']);
    expect(c.values['w_s']).toBe(row.value.values['baseWidthMm']);
    expect(c.values['t_base']).toBe(row.value.values['baseThkMm']);
    for (const [k, v] of Object.entries(c.values)) expect(v, k).toBeGreaterThan(standard[k as 'D']);
  });

  it('nothing published carries it: the largest size, reported', () => {
    expect(choose('builtin.saddle-set', standard, 2 * 5000).check.rule).toBe('beyond');
  });

  it('a third saddle, or a second row of saddles, shares the load', () => {
    const c = choose('builtin.saddle-set', { ...standard, n_saddles: 3 }, 2 * 988);
    expect(c.check.loadKn).toBeCloseTo(658.67, 2);
    expect(choose('builtin.saddle-set', standard, 2 * 988, { sets: 2 }).check.count).toBe(4);
  });
});

describe('brackets', () => {
  const at = (kn: number, more: Partial<SupportChoiceInput> = {}, base = {}) =>
    choose('builtin.support-lugs', { D: 2000, n_lugs: 4, ...base }, 4 * kn, more);

  it('follow the load on one bracket: 25 and 40 kN standard types, load-rated brackets above', () => {
    const height = (kn: number) => at(kn).values['h_g'];
    expect([at(20).check, at(30).check, at(45).check].map((c) => [c.rule, c.ratingKn])).toEqual([
      ['standard', 25],
      ['standard', 40],
      ['heavier', 63],
    ]);
    // Gusset heights of types A and B (8-1/2 and 14 in) and of the 63 and 160 kN brackets.
    expect([height(20), height(30), height(45), height(110)]).toEqual([215.9, 355.6, 430, 560]);
    expect([at(20).values['type'], at(45).values['type']]).toEqual([2, 1]);
  });

  it('4 brackets become 8 when 4 cannot carry the vessel, unless the number is typed', () => {
    const eight = at(700);
    expect([eight.values['n_lugs'], eight.check.count, eight.check.loadKn]).toEqual([
      8,
      8,
      expect.closeTo(350, 6),
    ]);
    const typed = at(700, { typed: new Set(['n_lugs']) });
    expect([typed.check.count, typed.check.rule]).toEqual([4, 'beyond']);
  });
});

describe('legs', () => {
  const legs = (od: number, kn: number, base = {}, more: Partial<SupportChoiceInput> = {}) =>
    choose(
      'builtin.leg-set',
      {
        D: od,
        L_leg: 1500,
        n_legs: 4,
        NPS_leg: 0,
        kg_m: 0,
        a_base: 152.4,
        t_base: 9.525,
        bracing: 0,
        ...base,
      },
      4 * kn,
      { section: { value: 'L3X3X3/8', typed: false }, ...more },
    );

  it('an L3X3X3/8 leg of 1500 mm carries 14.3 kN: the 25 kN of a 63 × 6 angle at 900 mm, less for the length', () => {
    // r = 0.3 × 76.2 = 22.86 mm; KL/r = 3000/22.86 = 131.23 → 59.80 MPa; 1800/22.86 = 78.74 → 104.27 MPa
    // 25 × 59.80/104.27 = 14.34 → 14.3
    expect(legs(1216, 12).check).toMatchObject({ rule: 'standard', ratingKn: 14.3, standardToMm: 1219.2 });
    expect(legs(1216, 12, { L_leg: 900 }).check.ratingKn).toBe(25);
  });

  it('above that, a pipe leg rated for the load and the height, never with less steel than the angle', () => {
    // 20 kN at 1500 mm: the 63 kN pipe 108 × 4.5 is the first published for 1500 mm → NPS 4 Sch 40 (114.3 mm).
    const c = legs(1216, 20);
    expect(c.check).toMatchObject({ rule: 'heavier', ratingKn: 63, standardKn: 14.3 });
    expect(c.values).toMatchObject({ NPS_leg: 4, t_base: 25, a_base: 220 });
  });

  it('a W8X35 leg carries 160 kN (159 × 6 pipe has less steel); above it NPS 10, not a lighter pipe', () => {
    expect(legs(3024, 143).check).toMatchObject({ rule: 'standard', ratingKn: 160 });
    // 170 kN: NPS 8 would do (42.5 kg/m), but a W8X35 is 52.1 kg/m → NPS 10 (60.3 kg/m).
    expect(legs(3024, 170)).toMatchObject({ values: { NPS_leg: 10 }, check: { rule: 'calculated' } });
  });

  it('a section or pipe the engineer picked is kept, and replaces pipe legs', () => {
    const own = legs(3500, 100, { NPS_leg: 8 }, { section: { value: 'ISHB 200', typed: true } });
    expect([own.check.rule, own.values]).toEqual(['typed', { NPS_leg: 0 }]);
    expect(legs(1216, 500, { NPS_leg: 6 }, { typed: new Set(['NPS_leg']) }).values).toEqual({});
  });
});

describe('skirt base', () => {
  it('bolts and ring from wind and weight', () => {
    // OD 2024, H 15 m: M = 1.0 × 2.024 × 15²/2 = 227.7 kNm; 4M/D = 2 × 15² = 450 kN
    // compression 450 + 814 = 1264 kN; uplift 450 − 0 = 450 kN → 2200 mm row for 1600/800 kN or less uplift
    const c = choose('builtin.skirt-base', { D: 2024, d_bolt: 25.4, n_bolts: 12, type: 3 }, 814, {
      heightMm: 15000,
    });
    expect(c.check.momentKnM).toBeCloseTo(227.7, 9);
    expect(c.check.loadKn).toBeCloseTo(1264, 6);
    expect(c.check.upliftKn).toBeCloseTo(450, 6);
    expect(c.check.ratingKn).toBeGreaterThanOrEqual(1264);
    expect(c.values['d_bolt']).toBe(c.check.bolts!.diaMm);
  });

  it('a typed bolt size keeps the bolt steel area, in groups of four', () => {
    const base = { D: 2024, d_bolt: 25.4, n_bolts: 12, type: 3 };
    const free = choose('builtin.skirt-base', base, 814, { heightMm: 15000 });
    const { count, diaMm } = free.check.bolts!;
    const typed = choose('builtin.skirt-base', { ...base, d_bolt: 20 }, 814, {
      heightMm: 15000,
      typed: new Set(['d_bolt']),
    });
    expect(typed.check.bolts).toEqual({ count: Math.ceil((count * (diaMm / 20) ** 2) / 4) * 4, diaMm: 20 });
  });
});

// ── on an equipment ──────────────────────────────────────────────────────────────────────────────

function vessel(o: {
  od: number;
  L: number;
  t: number;
  vertical?: boolean;
  skirt?: number;
}): Equipment['body'] {
  const e = (n: string, type: Element['type'], more: Partial<Element> = {}): Element =>
    ({ id: uid(n), type, diameterBasis: 'OD', diameter: o.od, thickness: o.t, ...more }) as Element;
  return {
    kind: 'vessel',
    orientation: o.vertical ? 'vertical' : 'horizontal',
    elements: [
      ...(o.skirt ? [e('e1', 'skirt', { length: o.skirt })] : []),
      e('e2', 'head-ellip', { straightFlange: 50 }),
      e('e3', 'shell', { length: o.L }),
      e('e4', 'head-ellip', { straightFlange: 50 }),
    ],
  };
}

function weigh(
  body: Equipment['body'],
  id: string,
  inst: Partial<PartInstance> = {},
  env: { packs?: Pack[]; sizeTables?: SizeTable[] } = {},
  own?: SizeTable[],
) {
  const partVersion = loaded.parts.find((p) => p.id === id)!.version;
  const eq = equipment({
    id: uid('d1'),
    type: body.kind === 'vessel' && body.orientation === 'vertical' ? 'vessel-vertical' : 'vessel-horizontal',
    body,
    supports: [{ id: uid('b1'), part: { partId: id, partVersion, qty: 1, ...inst } }],
  });
  const p = project([eq], {
    scoped: {
      parts: [],
      datasetOverrides: [],
      specs: [],
      packs: (env.packs ?? []).map((x) => ({ packId: x.id, name: x.name, version: x.version })),
      ...(own ? { sizeTables: own } : {}),
    },
  });
  const ctx = createEvaluationContext(p, {
    datasets: loaded.index,
    parts: { builtin: loaded.parts },
    ...env,
  });
  const { result } = evaluateEquipment(ctx, eq);
  const use = result.parts![0]!;
  return {
    kg: result.lines.find((l) => l.source === 'supports')!.finishedKg,
    use,
    v: (name: string) => use.inputs.find((i) => i.name === name)!,
    diagnostics: result.diagnostics,
  };
}

describe('on an equipment (ROADMAP M9 acceptance 2)', () => {
  it('every support weighs more on a 3500 mm vessel than on a 600 mm one', () => {
    for (const [id, vertical] of [
      ['builtin.saddle-set', false],
      ['builtin.leg-set', true],
      ['builtin.support-lugs', true],
      ['builtin.skirt-base', true],
    ] as const) {
      const skirt = id === 'builtin.skirt-base' ? 2000 : 0;
      const small = weigh(vessel({ od: 600, L: 1800, t: 8, vertical, skirt }), id);
      const large = weigh(vessel({ od: 3500, L: 10500, t: 18, vertical, skirt }), id);
      expect(large.kg / small.kg, id).toBeGreaterThan(5);
      expect(small.use.check?.rule, id).toBe('standard');
    }
  });

  it('the maintainer’s 3200 ID × 5000 drum: 5/8 in web; 20 m long: 20 mm web for 988 kN on each saddle', () => {
    const short = weigh(vessel({ od: 3224, L: 5000, t: 12 }), 'builtin.saddle-set');
    expect([short.v('t_p').value, short.v('t_p').source]).toEqual([15.875, 'table']);
    const long = weigh(vessel({ od: 3232, L: 20000, t: 16 }), 'builtin.saddle-set');
    expect([long.v('t_p').value, long.v('t_p').source]).toEqual([20, 'selected']);
    expect(long.use.check).toMatchObject({ rule: 'heavier', loadCase: 'shopHydro' });
    expect(long.use.basis.join('\n')).toMatch(/t_p = 20 mm \(for 9\d\d(\.\d)? kN on each support\)/);
    expect(long.kg).toBeGreaterThan(1.4 * short.kg);
  });

  it('a published pair of saddles for 1576 mm OD (345.6 kg) is matched within 10 %', () => {
    // Dimensions of the report (oet-datasets verification/support.saddle.json): centre height 1000 → 212 under
    // the shell; its base plate of 1348 is the chord of 120° (sin 60° × 1576 = 1365).
    const w = weigh(vessel({ od: 1576, L: 5000, t: 12 }), 'builtin.saddle-set', {
      inputValues: {
        arc: 120,
        h_gap: 212,
        w_s: 254,
        t_p: 12,
        t_base: 20,
        n_ribs: 4,
        w_rib: 254,
        t_rib: 12,
        w_wear: 254,
        t_wear: 12,
      },
    });
    expect(Math.abs(w.kg / 345.64 - 1)).toBeLessThan(0.1);
  });

  it('a typed value wins and keeps the automatic one beside it', () => {
    const w = weigh(vessel({ od: 3232, L: 20000, t: 16 }), 'builtin.saddle-set', {
      inputValues: { t_p: 25 },
    });
    expect(w.v('t_p')).toMatchObject({ value: 25, source: 'entered', auto: 20 });
    const s = weigh(vessel({ od: 3224, L: 5000, t: 12 }), 'builtin.saddle-set', { inputValues: { t_p: 25 } });
    expect(s.v('t_p').auto).toBe(15.875);
  });

  it('legs take a picked section by name; its weight comes from the section tables', () => {
    const body = vessel({ od: 2024, L: 4000, t: 12, vertical: true });
    const auto = weigh(body, 'builtin.leg-set');
    expect(auto.use.sections).toEqual([{ name: 'section', value: 'L6X6X5/8', source: 'table' }]);
    const w = weigh(body, 'builtin.leg-set', { sections: { section: 'ISMB 200' } });
    expect(w.use.sections).toEqual([
      { name: 'section', value: 'ISMB 200', source: 'entered', auto: 'L6X6X5/8' },
    ]);
    const row = datasets.section('ISMB 200');
    const was = datasets.section('L6X6X5/8');
    if (!row.ok || !was.ok) throw new Error('section missing');
    expect(w.kg - auto.kg).toBeCloseTo(4 * 1.5 * (row.value.kgPerM - was.value.kgPerM), 6);
  });

  it('the skirt base follows the skirt at its bottom, not the shell', () => {
    const body = vessel({ od: 2000, L: 10000, t: 12, vertical: true, skirt: 3000 });
    if (body.kind !== 'vessel') throw new Error('vessel');
    body.elements[0]!.diameter = 2600;
    body.elements[0]!.diameter2 = 2000;
    expect(weigh(body, 'builtin.skirt-base').v('D').value).toBe(2600);
  });

  it('a company table is not changed; the load is still reported', () => {
    const own = loaded.parts
      .find((p) => p.id === 'builtin.saddle-set')!
      .tables!.find((t) => t.name === 'saddle_sizes')!;
    const pack: Pack = {
      id: 'co',
      name: 'Company',
      version: '1.0.0',
      parts: [],
      tables: [own],
      attribution: '',
    };
    const w = weigh(vessel({ od: 3232, L: 20000, t: 16 }), 'builtin.saddle-set', {}, { packs: [pack] });
    expect(w.v('t_p').value).toBe(15.875);
    expect(w.use.check).toMatchObject({ rule: 'company', count: 2 });
    expect(w.use.check!.loadKn).toBeGreaterThan(900);
  });

  // Own sizes (KERNEL §15.8). A 20 m drum of 3232 OD uses the saddle row from 3048.001 (15.875 mm web, 254 wide, 7 ribs) and
  // the load of about 990 kN on each saddle asks for a 20 mm web and a wider base.
  const cell = (values: Record<string, number>, key = 3048.001): SizeTable => ({
    id: uid('a1'),
    table: 'saddle_sizes',
    whole: false,
    rows: [{ key, values }],
  });
  const heavy = () => vessel({ od: 3232, L: 20000, t: 16 });

  it('an own size is kept whatever the load asks for; the other sizes still follow the load', () => {
    const auto = weigh(heavy(), 'builtin.saddle-set');
    const w = weigh(heavy(), 'builtin.saddle-set', {}, {}, [cell({ t_p: 16 })]);
    expect(w.v('t_p')).toMatchObject({ value: 16, source: 'table', own: 'project' });
    expect(w.v('w_s')).toEqual(auto.v('w_s'));
    expect(w.v('w_s').source).toBe('selected');
    expect(w.use.check?.rule).toBe('heavier');
    expect(w.use.basis.join('\n')).toMatch(/t_p = 16 mm \(table saddle_sizes, .*own size, this project\)/);
  });

  it('an own size in another row changes nothing', () => {
    const auto = weigh(heavy(), 'builtin.saddle-set');
    const w = weigh(heavy(), 'builtin.saddle-set', {}, {}, [cell({ t_p: 50 }, 1828.801)]);
    expect(w.kg).toBe(auto.kg);
  });

  it('this project wins over all projects, value by value', () => {
    const w = weigh(heavy(), 'builtin.saddle-set', {}, { sizeTables: [cell({ t_p: 40, n_ribs: 9 })] }, [
      cell({ t_p: 16 }),
    ]);
    expect(w.v('t_p')).toMatchObject({ value: 16, own: 'project' });
    expect(w.v('n_ribs')).toMatchObject({ value: 9, own: 'library' });
  });

  it('typed on the support wins over an own table size, which becomes its automatic value', () => {
    const w = weigh(heavy(), 'builtin.saddle-set', { inputValues: { t_p: 30 } }, {}, [cell({ t_p: 16 })]);
    expect(w.v('t_p')).toMatchObject({ value: 30, source: 'entered', auto: 16 });
  });

  it('a whole company table is not changed for the load', () => {
    const rows = [
      {
        key: 0,
        values: {
          w_s: 300,
          t_p: 14,
          t_base: 20,
          n_ribs: 4,
          w_wear: 400,
          t_wear: 10,
          w_rib: 280,
          t_rib: 14,
          h_gap: 200,
        },
      },
    ];
    const w = weigh(heavy(), 'builtin.saddle-set', {}, {}, [{ ...cell({}), whole: true, rows }]);
    for (const [k, v] of Object.entries(rows[0]!.values))
      expect(w.v(k), k).toMatchObject({ value: v, own: 'project' });
    expect(w.use.check).toMatchObject({ rule: 'company', count: 2 });
  });

  it('a company skirt base table keeps the anchor bolts picked for the weight and wind', () => {
    const body = () => vessel({ od: 2000, L: 12000, t: 12, vertical: true, skirt: 3000 });
    const auto = weigh(body(), 'builtin.skirt-base');
    const rows = [
      { key: 0, values: { w_ring: 250, p_out: 150, t_ring: 40, h_g: 250, t_g: 16, l_top: 200, t_top: 36 } },
    ];
    const w = weigh(body(), 'builtin.skirt-base', {}, {}, [
      { ...cell({}), table: 'skirt_sizes', whole: true, rows },
    ]);
    expect(w.v('d_bolt').value).toBe(auto.v('d_bolt').value);
    expect(w.v('n_bolts').value).toBe(auto.v('n_bolts').value);
    expect(w.v('t_ring')).toMatchObject({ value: 40, own: 'project' });
  });

  it('a size left blank in a company table is the general one, and still follows the load', () => {
    const auto = weigh(heavy(), 'builtin.saddle-set');
    const w = weigh(heavy(), 'builtin.saddle-set', {}, {}, [
      { ...cell({}), whole: true, rows: [{ key: 0, values: { t_p: 14 } }] },
    ]);
    expect(w.v('t_p')).toMatchObject({ value: 14, source: 'table', own: 'project' });
    for (const k of ['w_s', 't_base', 'n_ribs']) expect(w.v(k), k).toEqual(auto.v(k));
    expect(w.diagnostics.map((d) => d.code)).not.toContain('part.table-value-missing');
  });

  it('a company table with no rows yet changes nothing', () => {
    const w = weigh(heavy(), 'builtin.saddle-set', {}, {}, [{ ...cell({}), whole: true, rows: [] }]);
    expect(w.kg).toBe(weigh(heavy(), 'builtin.saddle-set').kg);
  });

  it('warns when the vessel is larger than a company table goes', () => {
    const table = (upTo: number): SizeTable => ({
      ...cell({}),
      whole: true,
      upTo,
      rows: [{ key: 0, values: { t_p: 14 } }],
    });
    const codes = (upTo: number) =>
      weigh(heavy(), 'builtin.saddle-set', {}, {}, [table(upTo)]).diagnostics.map((d) => d.code);
    expect(codes(3000)).toContain('part.table-above-range');
    expect(codes(3232)).not.toContain('part.table-above-range');
  });

  it('a company leg table names its steel section, which the load does not replace', () => {
    const w = weigh(vessel({ od: 2400, L: 9000, t: 12, vertical: true }), 'builtin.leg-set', {}, {}, [
      {
        ...cell({}),
        table: 'leg_sizes',
        whole: true,
        rows: [
          {
            key: 0,
            values: { n_legs: 4, NPS_leg: 0, a_base: 300, t_base: 20 },
            sections: { section: 'ISMB 200' },
          },
        ],
      },
    ]);
    expect(w.use.sections).toMatchObject([{ value: 'ISMB 200', source: 'table', own: 'project' }]);
    expect(w.v('NPS_leg').value).toBe(0);
    expect(w.use.check?.rule).toBe('company');
  });

  it('warns when no published size carries the load', () => {
    const w = weigh(vessel({ od: 4040, L: 30000, t: 20 }), 'builtin.saddle-set');
    expect(w.diagnostics.map((d) => d.code)).toContain('support.beyond-tables');
  });
});

describe('own support sizes in a package (KERNEL §18.4)', () => {
  it('the sizes the sender keeps for all projects land in the project, under its own', () => {
    const body = vessel({ od: 3232, L: 20000, t: 16 });
    const partVersion = loaded.parts.find((p) => p.id === 'builtin.saddle-set')!.version;
    const eq = equipment({
      id: uid('d1'),
      type: 'vessel-horizontal',
      body,
      supports: [{ id: uid('b1'), part: { partId: 'builtin.saddle-set', partVersion, qty: 1 } }],
    });
    const table = (id: string, name: string, values: Record<string, number>): SizeTable => ({
      id: uid(id),
      table: name,
      whole: false,
      rows: [{ key: 3048.001, values }],
    });
    const p = project([eq], {
      scoped: {
        parts: [],
        datasetOverrides: [],
        specs: [],
        packs: [],
        sizeTables: [table('a1', 'saddle_sizes', { t_p: 16 })],
      },
    });
    const base = { datasets: loaded.index, parts: { builtin: loaded.parts } };
    const env = {
      ...base,
      sizeTables: [table('a2', 'saddle_sizes', { t_p: 40, n_ribs: 9 }), table('a3', 'lug_sizes', { t_g: 9 })],
    };
    const kg = (doc: typeof p, e: typeof base) =>
      evaluateEquipment(createEvaluationContext(doc, e), doc.equipment[0]!).result.weights.fabrication.total;
    const out = exportPackage(p, env, {
      kind: 'project',
      exportedAt: '2026-12-28T10:00:00Z',
      appVersion: '1.0.0',
      sender: { name: 'A. Sender' },
    });
    if (!out.ok) throw new Error('export failed');
    const read = readPackage(out.bytes);
    if (!read.ok) throw new Error('read failed');
    const landed = landPackage(read.package).project;
    expect(landed.scoped.sizeTables).toEqual([{ ...table('a1', 'saddle_sizes', { t_p: 16, n_ribs: 9 }) }]);
    expect(kg(landed, base)).toBe(kg(p, env));
  });
});
