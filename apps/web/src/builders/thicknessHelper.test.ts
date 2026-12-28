// Quick-thickness helper form model (PRD §15, ADR-0089). The kernel's formulas are tested in core; here: typed
// text → kernel input, the end-to-end numbers for one hand-derived case, stale records and the S table rows.
import {
  buildDatasetIndex,
  quickThickness,
  thicknessHelperGeometry,
  type Element,
  type ThicknessHelperRecord,
} from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { datasetResolverFor } from '../library/available';
import {
  HELPER_DEFAULT_CORROSION_MM,
  HELPER_DEFAULT_JOINT_EFFICIENCY,
  PIPE_MILL_TOLERANCE,
  dropStaleHelper,
  helperInput,
  initialForm,
  maturityHint,
  millFraction,
  parseJointEfficiency,
  parsePressureMpa,
  parseStressMpa,
  parseTempC,
  settleHelperFlags,
  suggestStressSpec,
  type HelperForm,
} from './thicknessHelper';

const SERIES = [6, 8, 10, 12, 14, 16, 18, 20, 22, 25];

const cylinder: Element = {
  id: 'e1',
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 2000,
  thickness: 10,
  length: 3000,
};

const form = (over: Partial<HelperForm> = {}): HelperForm => ({
  pressure: '1.5',
  temp: '200',
  stressMode: 'typed',
  spec: '',
  stressTyped: '138',
  joint: '0.85',
  corrosion: '3',
  millKind: 'plate',
  millPct: '',
  ...over,
});

const geometry = (e: Element) => {
  const g = thicknessHelperGeometry(e);
  if (!g.ok) throw new Error('unsupported');
  return g.geometry;
};

describe('typed values', () => {
  it('pressure: bare number is MPa; bar, kPa and psi convert (150 psi × 0.006894757 = 1.03421 MPa)', () => {
    expect(parsePressureMpa('1.5')).toEqual({ ok: true, value: 1.5 });
    expect(parsePressureMpa('1.5 MPa')).toEqual({ ok: true, value: 1.5 });
    const bar = parsePressureMpa('15 bar');
    expect(bar.ok && bar.value).toBeCloseTo(1.5, 12);
    const kpa = parsePressureMpa('1500 kPa');
    expect(kpa.ok && kpa.value).toBeCloseTo(1.5, 12);
    const psi = parsePressureMpa('150 psi');
    expect(psi.ok && psi.value).toBeCloseTo(1.03421359, 7);
    expect(parsePressureMpa('0').ok).toBe(false);
    expect(parsePressureMpa('abc').ok).toBe(false);
    expect(parsePressureMpa('5 atm').ok).toBe(false);
  });

  it('temperature: bare number is °C; 482 F = (482 − 32) × 5/9 = 250 °C', () => {
    expect(parseTempC('250')).toEqual({ ok: true, value: 250 });
    expect(parseTempC('250 °C')).toEqual({ ok: true, value: 250 });
    const f = parseTempC('482 F');
    expect(f.ok && f.value).toBeCloseTo(250, 12);
    expect(parseTempC('-20')).toEqual({ ok: true, value: -20 });
    expect(parseTempC('10 K').ok).toBe(false);
  });

  it('joint efficiency: 0.85 or 85 %, not above 1 or 0', () => {
    expect(parseJointEfficiency('0.85')).toEqual({ ok: true, value: 0.85 });
    const pct = parseJointEfficiency('85 %');
    expect(pct.ok && pct.value).toBeCloseTo(0.85, 12);
    expect(parseJointEfficiency('1').ok).toBe(true);
    expect(parseJointEfficiency('85').ok).toBe(false);
    expect(parseJointEfficiency('0').ok).toBe(false);
  });

  it('S: MPa or ksi (20 ksi × 6.894757 = 137.895 MPa)', () => {
    expect(parseStressMpa('138')).toEqual({ ok: true, value: 138 });
    const k = parseStressMpa('20 ksi');
    expect(k.ok && k.value).toBeCloseTo(137.89514586, 6);
    expect(parseStressMpa('-5').ok).toBe(false);
  });

  it('mill tolerance: plate 0, pipe 12.5 %, other typed in % (0 ≤ x < 50)', () => {
    expect(millFraction(form())).toEqual({ ok: true, value: 0 });
    expect(millFraction(form({ millKind: 'pipe' }))).toEqual({ ok: true, value: PIPE_MILL_TOLERANCE });
    expect(millFraction(form({ millKind: 'other', millPct: '10' }))).toEqual({ ok: true, value: 0.1 });
    expect(millFraction(form({ millKind: 'other', millPct: '' })).ok).toBe(false);
    expect(millFraction(form({ millKind: 'other', millPct: '60' })).ok).toBe(false);
  });
});

describe('helperInput → quickThickness (hand-derived)', () => {
  // ID 2000 cylinder, P 1.5 MPa, S 138 MPa, E 0.85, CA 3 mm.
  // R = 1000 + 3 = 1003; t = P·R/(S·E − 0.6·P) = 1.5 × 1003 / (138 × 0.85 − 0.6 × 1.5)
  //   = 1504.5 / (117.3 − 0.9) = 1504.5 / 116.4 = 12.92526; + CA = 15.92526 → plate 16.
  it('plate: required 15.925 mm, selected 16 mm', () => {
    const r = helperInput(form(), geometry(cylinder), SERIES, 'metric');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = quickThickness(r.input);
    expect(out.formulaThicknessMm).toBeCloseTo(12.92526, 4);
    expect(out.record?.requiredThickness).toBeCloseTo(15.92526, 4);
    expect(out.record?.selectedThickness).toBe(16);
    expect(out.record?.component).toBe('cylinder');
  });

  // Pipe-made shell: required = 15.92526 / (1 − 0.125) = 18.2003 → plate 20.
  it('pipe-made shell with 12.5 % under-tolerance rounds up to 20 mm', () => {
    const r = helperInput(form({ millKind: 'pipe' }), geometry(cylinder), SERIES, 'metric');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = quickThickness(r.input);
    expect(out.record?.requiredThickness).toBeCloseTo(18.2003, 3);
    expect(out.record?.selectedThickness).toBe(20);
  });

  it('pressure given in bar and temperature in F give the same record as MPa and °C', () => {
    const a = helperInput(form(), geometry(cylinder), SERIES, 'metric');
    const b = helperInput(form({ pressure: '15 bar', temp: '392 F' }), geometry(cylinder), SERIES, 'metric');
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.input.designPressureMPa).toBeCloseTo(a.input.designPressureMPa, 12);
    expect(b.input.designTempC).toBeCloseTo(200, 12);
  });

  it('corrosion allowance is read in the project unit system: 0.125 in = 3.175 mm', () => {
    const r = helperInput(form({ corrosion: '0.125' }), geometry(cylinder), SERIES, 'imperial');
    expect(r.ok && r.input.corrosionAllowance).toBeCloseTo(3.175, 9);
  });

  it('S from the table needs a spec; a spec goes to the kernel lookup', () => {
    const none = helperInput(form({ stressMode: 'table', spec: '' }), geometry(cylinder), SERIES, 'metric');
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.errors.stress).toBeDefined();
    const some = helperInput(
      form({ stressMode: 'table', spec: 'SA-516 Gr.70' }),
      geometry(cylinder),
      SERIES,
      'metric',
    );
    expect(some.ok && some.input.stress).toEqual({ spec: 'SA-516 Gr.70' });
  });

  it('blank or bad fields come back as field errors, one per field', () => {
    const r = helperInput(
      form({ pressure: '', temp: 'x', joint: '2', corrosion: '', stressTyped: '' }),
      geometry(cylinder),
      SERIES,
      'metric',
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(['corrosion', 'joint', 'pressure', 'stress', 'temp']);
  });

  it('S from a table through the app resolver, with a project override applied', () => {
    const synth = {
      name: 'stress.synthetic',
      version: '0.1.0',
      kind: 'preset',
      source: 'synthetic test fixture',
      units: { stress: 'MPa', temperature: 'C' },
      columns: ['spec', 'temp', 'tempC', 'stressMPa'],
      rows: [
        ['X-2', '100 C', 100, 100],
        ['X-2', '300 C', 300, 80],
      ],
    };
    const env = { datasets: buildDatasetIndex([synth]).index };
    const r = helperInput(
      form({ stressMode: 'table', spec: 'X-2', temp: '200' }),
      geometry(cylinder),
      SERIES,
      'metric',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // S(200) = 100 + (80 − 100) × (200 − 100)/(300 − 100) = 90 MPa.
    const plain = quickThickness(
      { ...r.input, stress: { spec: 'X-2', dataset: 'stress.synthetic' } },
      { datasets: datasetResolverFor(env, []) },
    );
    expect(plain.stressMPa).toBeCloseTo(90, 9);
    // A project override of the 300 C row to 60 MPa gives S(200) = 100 + (60 − 100) × 0.5 = 80.
    const over = [{ id: 'o1', dataset: 'stress.synthetic', key: 'X-2|300 C', values: { stressMPa: 60 } }];
    const r2 = helperInput(
      form({ stressMode: 'table', spec: 'X-2', temp: '200' }),
      geometry(cylinder),
      SERIES,
      'metric',
    );
    if (!r2.ok) throw new Error('input');
    const withOverride = quickThickness(
      { ...r2.input, stress: { spec: 'X-2', dataset: 'stress.synthetic' } },
      { datasets: datasetResolverFor(env, over) },
    );
    expect(withOverride.stressMPa).toBeCloseTo(80, 9);
  });
});

describe('initialForm', () => {
  const rec: ThicknessHelperRecord = {
    component: 'cylinder',
    method: 'UG-27(c)(1)',
    designPressureMPa: 1.5,
    designTempC: 200,
    allowableStressMPa: 138,
    jointEfficiency: 0.85,
    corrosionAllowance: 3,
    requiredThickness: 15.9,
    selectedThickness: 16,
    calcLine: 'x',
  };

  it('a fresh dialog has the product defaults and blank design conditions', () => {
    const f = initialForm({ specs: ['SA-516 Gr.70'], materialName: undefined });
    expect(f.pressure).toBe('');
    expect(f.temp).toBe('');
    expect(f.joint).toBe(String(HELPER_DEFAULT_JOINT_EFFICIENCY));
    expect(f.corrosion).toBe(String(HELPER_DEFAULT_CORROSION_MM));
    expect(f.stressMode).toBe('table');
    expect(f.spec).toBe('SA-516 Gr.70');
  });

  it('without an S table it starts on typed S', () => {
    expect(initialForm({ specs: [] }).stressMode).toBe('typed');
  });

  it('follows the element material when the S table names it (case and spaces ignored)', () => {
    expect(suggestStressSpec(['SA-240 304', 'SA-516 Gr.70'], 'sa-516  gr.70')).toBe('SA-516 Gr.70');
    expect(suggestStressSpec(['SA-240 304'], 'IS 2062')).toBe('');
    expect(initialForm({ specs: ['SA-240 304', 'SA-516 Gr.70'], materialName: 'SA-516 Gr.70' }).spec).toBe(
      'SA-516 Gr.70',
    );
  });

  it('reopens an element from its own record with S as typed; the last form fills a new element', () => {
    const f = initialForm({ record: rec, specs: ['A'] });
    expect(f).toMatchObject({
      pressure: '1.5',
      temp: '200',
      stressMode: 'typed',
      stressTyped: '138',
      joint: '0.85',
      corrosion: '3',
    });
    const last = form({ pressure: '2', temp: '300', stressMode: 'table', spec: 'A' });
    expect(initialForm({ last, specs: ['A', 'B'] })).toMatchObject({
      pressure: '2',
      temp: '300',
      stressMode: 'table',
      spec: 'A',
    });
  });
});

describe('stale helper records', () => {
  const rec = { selectedThickness: 16 } as ThicknessHelperRecord;
  const withRec: Element = { ...cylinder, thickness: 16, thicknessFromHelper: rec };

  it('keeps the record when nothing the helper used changed', () => {
    expect(dropStaleHelper(withRec, { ...withRec, materialSpecId: 'x' })).toEqual({
      ...withRec,
      materialSpecId: 'x',
    });
  });

  it('drops it when the thickness is typed over or a dimension changes, keeping the new values', () => {
    const a = dropStaleHelper(withRec, { ...withRec, thickness: 18 });
    expect(a.thicknessFromHelper).toBeUndefined();
    expect(a.thickness).toBe(18);
    expect(dropStaleHelper(withRec, { ...withRec, diameter: 2200 }).thicknessFromHelper).toBeUndefined();
    expect(dropStaleHelper(withRec, { ...withRec, diameterBasis: 'OD' }).thicknessFromHelper).toBeUndefined();
  });

  it('settleHelperFlags touches only changed rows and returns the same array when nothing is stale', () => {
    const other: Element = { ...cylinder, id: 'e2' };
    const prev = [withRec, other];
    const same = [withRec, { ...other, length: 100 }];
    expect(settleHelperFlags(prev, same)).toBe(same);
    const next = [{ ...withRec, thickness: 20 }, other];
    const out = settleHelperFlags(prev, next);
    expect(out[0]!.thicknessFromHelper).toBeUndefined();
    expect(out[1]).toBe(other);
  });
});

describe('maturity hint', () => {
  it('only Datasheet only equipment is offered the move to Preliminary', () => {
    expect(maturityHint({ maturity: 'datasheet' })).toBe(true);
    expect(maturityHint({ maturity: 'preliminary' })).toBe(false);
    expect(maturityHint({ maturity: 'vendor-verified' })).toBe(false);
  });
});
