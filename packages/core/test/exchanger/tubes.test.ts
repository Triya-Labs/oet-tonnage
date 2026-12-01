// Exchanger tubes and tubesheets (docs/KERNEL.md §6.5, ADR-0059, PRD §9.3/§9.4): tubes = N × effective length ×
// kg/m (U-tubes: 2 legs + the layout's bend lengths), tubesheets = plate-circle(OD, t) − holes × plate-circle(tube
// OD + hole clearance, t), cladding on the net face. tube.tema and preset.otl-clearance are read from the vendored
// files; everything else is a test input. Carbon steel ρ = 7850 kg/m³, stainless 316 ρ = 8000 kg/m³ (materials
// fixture). Expected values are derived by hand in the comments.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createDatasetResolver,
  createEvaluationContext,
  DEFAULT_TUBESHEET,
  evaluateEquipment,
  exchangerTubeDims,
  tubeBundleItems,
  tubeLayout,
  tubeLineId,
  tubesheetLineId,
  uTubeMeanBendRadiusMm,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type ExchangerBody,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const ROOT = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
const readJson = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as unknown;
const TUBE_TEMA = readJson('tube.tema.json');
const OTL_PRESET = readJson('preset.otl-clearance.json');

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([TUBE_TEMA, OTL_PRESET]).index,
};
const NO_OTL_ENV: EvaluationEnvironment = { ...ENV, datasets: buildDatasetIndex([TUBE_TEMA]).index };

const PI = Math.PI;
function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const EQ = uid('e0');
const SHELL = uid('e1');

// Shell ID 1000 × 10 → OD 1020; vendored preset FIXED / U-TUBE: ID > 600 → OTL = 1000 − 24 = 976 mm.
const shell: Element = {
  id: SHELL,
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 6000,
};

function body(letters: string, patch: Partial<ExchangerBody> = {}): ExchangerBody {
  return {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements: [shell],
    tema: { front: letters[0]!, shell: letters[1]!, rear: letters[2]! },
    tubes: {
      od: 19.05,
      wall: 2.11,
      wallBasis: 'mm',
      length: 6000,
      count: 100,
      pitch: 25.4,
      layoutDeg: 30,
      passes: 2,
      uTube: letters[2] === 'U',
    },
    tubesheets: [],
    baffles: { type: 'single', cutPct: 0.25, count: 9, thickness: 6 },
    ...patch,
  };
}

function run(b: ExchangerBody, env: EvaluationEnvironment = ENV, patch: Partial<Equipment> = {}) {
  const eq = equipment({ id: EQ, type: 'exchanger', body: b, ...patch });
  return evaluateEquipment(createEvaluationContext(project([eq]), env), eq).result;
}
type Result = ReturnType<typeof run>;
const lineById = (r: Result, id: string) => r.lines.find((l) => l.id === id);
const prim = (r: Result, id: string) => r.primitives!.find((p) => p.id === id);
const diag = (r: Result, code: string) => r.diagnostics.find((d) => d.code === code);
const codes = (r: Result) => r.diagnostics.map((d) => d.code);

// ── Tubes, straight ──────────────────────────────────────────────────────────────────────────────────
// Datasheet 100 tubes 19.05 × 2.11 × 6000:
//   kg/m = π·ρ·(OD − t)·t·10⁻⁶ = π × 7850 × (19.05 − 2.11) × 2.11 × 10⁻⁶ = π × 7850 × 35.7434 × 10⁻⁶
//        = 0.28058569π; per tube × 6.0 m = 1.68351414π; × 100 = 168.351414π kg = 528.89 kg.
describe('tubes: straight', () => {
  const r = run(body('BEM'));
  const l = lineById(r, tubeLineId(EQ))!;

  it('one pressure line `<eq>:tubes` sourced from the equipment body', () => {
    expect(l).toBeDefined();
    expect(l.id).toBe(`${EQ}:tubes`);
    expect(l.category).toBe('pressure');
    expect(l.source).toBe('elements');
    expect(l.sourceId).toBe(EQ);
    expect(l.label).toBe('Tubes × 100 (datasheet)');
  });

  it('100 × tube(19.05, 2.11, 6000) = 168.351414π kg in the tube form', () => {
    const p = prim(r, `${l.id}:tubes`)!;
    close(p.finishedKg, 168.351414 * PI, 1e-9);
    expect(p.material?.form).toBe('tube');
    expect(p.material?.specId).toBe('sa-179');
    close(l.finishedKg, 168.351414 * PI, 1e-9);
  });

  it('basis names the count source and the length', () => {
    expect(l.basis).toContain('100 tubes from the datasheet');
    expect(l.basis).toContain('6000');
  });

  it('no datasheet count: the estimate is used and labelled estimated', () => {
    const b = body('BEM');
    const { count: _drop, ...tubes } = b.tubes;
    const r2 = run({ ...b, tubes });
    const l2 = lineById(r2, tubeLineId(EQ))!;
    // The estimator's own count (tested in count.test.ts); the weight is that count × 1.68351414π kg.
    const n = Number(/Tubes × (\d+)/.exec(l2.label)![1]);
    expect(n).toBeGreaterThan(900);
    expect(l2.label).toBe(`Tubes × ${n} (estimated)`);
    close(l2.finishedKg, n * 1.68351414 * PI, 1e-9);
    expect(l2.basis).toContain('estimated');
  });

  it('BWG wall from tube.tema with provenance', () => {
    const b = body('BEM');
    const r2 = run({ ...b, tubes: { ...b.tubes, wall: 14, wallBasis: 'BWG' } });
    const dims = exchangerTubeDims(createDatasetResolver(ENV.datasets!), {
      ...b.tubes,
      wall: 14,
      wallBasis: 'BWG',
    });
    expect(dims.ok).toBe(true);
    if (!dims.ok) return;
    const { odMm, wallMm } = dims.value;
    // kg/m = π·7850·(OD − t)·t·10⁻⁶ from the row; × 6.0 m × 100.
    close(
      prim(r2, `${tubeLineId(EQ)}:tubes`)!.finishedKg,
      PI * 7850 * (odMm - wallMm) * wallMm * 1e-6 * 6 * 100,
    );
    expect(lineById(r2, tubeLineId(EQ))!.provenance).toContainEqual(
      expect.objectContaining({ source: expect.stringContaining('tube.tema') }),
    );
  });

  it('a titanium tube spec scales by ρ: 168.351414π × 4510/7850', () => {
    const b = body('BEM');
    const r2 = run({ ...b, tubes: { ...b.tubes, materialSpecId: 'sb-338-gr2' } });
    const p = prim(r2, `${tubeLineId(EQ)}:tubes`)!;
    expect(p.material?.specId).toBe('sb-338-gr2');
    close(p.finishedKg, (168.351414 * PI * 4510) / 7850, 1e-9);
  });
});

// ── Tubes, U-tubes ───────────────────────────────────────────────────────────────────────────────────
// Small U-tube bundle: shell ID 136 ≤ 600 → U-TUBE clearance 16 → OTL 120; OD 19, pitch 25, 90°, 2 passes.
//   Rc = (120 − 19)/2 = 50.5; bend lane half width = max(16/2 + 19/2, 1.5 × 19) = max(17.5, 28.5) = 28.5.
//   Rows at y = ±28.5 (next row ±53.5 > Rc). Along x, centred: x² ≤ 50.5² − 28.5² = 2550.25 − 812.25 = 1738
//   → |x| ≤ 41.69 → x ∈ {−25, 0, 25}: 3 holes per leg → 3 U-tubes, 6 holes, every bend R = 28.5.
//   Bend length Σ π·R = 3 × 28.5π = 85.5π mm.
// Tube 19 × 2: kg/m = π × 7850 × 17 × 2 × 10⁻⁶ = 0.2669π. Legs L = 3000 each:
//   length per U-tube = 2 × 3000 + 28.5π = 6000 + 89.5354 = 6089.5354 mm.
//   legs: 3 × 6.0 m × 0.2669π = 4.8042π kg; bends: 3 × 0.0285π m × 0.2669π = 0.02281995π² kg.
describe('tubes: U-tubes, bend lengths from the layout', () => {
  const small: Element = { ...shell, diameter: 136, thickness: 8, length: 3000 };
  const b = body('BEU', {
    elements: [small],
    tubes: {
      od: 19,
      wall: 2,
      wallBasis: 'mm',
      length: 3000,
      pitch: 25,
      layoutDeg: 90,
      passes: 2,
      uTube: true,
    },
    tubesheets: [{ type: 'stationary', thickness: 40, od: 160 }],
  });
  const r = run(b);
  const id = tubeLineId(EQ);

  it('the layout hand count: 3 U-tubes, bends R 28.5', () => {
    const lay = tubeLayout({
      otlMm: 120,
      tubeOdMm: 19,
      pitchMm: 25,
      layoutDeg: 90,
      passes: 2,
      uTube: true,
      laneWidthMm: 16,
    });
    expect(lay.ok).toBe(true);
    if (!lay.ok) return;
    expect(lay.value.tubeCount).toBe(3);
    close(lay.value.uTube!.bendLengthTotalMm, 85.5 * PI);
  });

  it('legs: 3 × tube(19, 2, 2 × 3000) = 4.8042π kg', () => {
    close(prim(r, `${id}:legs`)!.finishedKg, 4.8042 * PI, 1e-9);
  });

  it('bends: 3 × tube(19, 2, π × 28.5) = 0.02281995π² kg', () => {
    const p = prim(r, `${id}:bends`)!;
    close(p.finishedKg, 0.02281995 * PI * PI, 1e-9);
    expect(p.material?.form).toBe('tube');
  });

  it('label and basis: 3 U-tubes estimated, mean bend radius 28.5', () => {
    const l = lineById(r, id)!;
    expect(l.label).toBe('U-tubes × 3 (estimated)');
    expect(l.basis).toContain('R 28.5');
  });

  it('the stationary tubesheet has 2 × 3 = 6 holes', () => {
    // hole d = 19 + 0.4 = 19.4; −6 × plate-circle(19.4, 40)
    const p = prim(r, `${tubesheetLineId(EQ, 0)}:holes`)!;
    expect(p.qty).toBe(-6);
    // 6 × π/4 × 0.0194² × 0.040 × 7850 = 6 × π × 9.409e-5 × 0.040 × 7850 = 0.17726556π kg (removed)
    close(p.finishedKg, -0.17726556 * PI, 1e-9);
  });

  it('a datasheet count wins: bends = count × the layout mean bend length', () => {
    const r2 = run({ ...b, tubes: { ...b.tubes, count: 4 } });
    // 4 × π × 28.5 mm mean bend; × 0.2669π kg/m = 4 × 0.0285π × 0.2669π = 0.0304266π²
    close(prim(r2, `${id}:bends`)!.finishedKg, 0.0304266 * PI * PI, 1e-9);
    close(prim(r2, `${id}:legs`)!.finishedKg, 4 * 6 * 0.2669 * PI, 1e-9);
    expect(prim(r2, `${tubesheetLineId(EQ, 0)}:holes`)!.qty).toBe(-8);
  });

  it('above maxLayoutHoles the mean bend radius comes from the closed form', () => {
    const out = tubeBundleItems(
      {
        equipment: equipment({ id: EQ, type: 'exchanger', body: b }),
        datasets: createDatasetResolver(ENV.datasets!),
      },
      { maxLayoutHoles: 0 },
    );
    const line = out.items.find((i) => 'line' in i && i.line.id === id);
    expect(line && 'line' in line).toBe(true);
    if (!line || !('line' in line)) return;
    const bends = line.line.primitives.find((p) => p.id === `${id}:bends`)!;
    // Formula count for this layout (area method) × π × R̄, R̄ = uTubeMeanBendRadiusMm(50.5, 28.5).
    const rbar = uTubeMeanBendRadiusMm(50.5, 28.5);
    close(bends.params.L as number, PI * rbar, 1e-12);
  });
});

// R̄ of tube centres uniformly spread over the circle segment y ∈ [a, Rc], weighted by the chord 2√(Rc² − y²):
//   R̄ = (2/3)(Rc² − a²)^{3/2} / (Rc²·(π/2 − asin(a/Rc)) − a·√(Rc² − a²)).
//   a = 0: (2/3)Rc³ / (π/2·Rc²) = 4Rc/(3π); Rc = 300 → 400/π = 127.324 mm.
//   a = 28.5, Rc = 50.5: Rc² − a² = 1738, 1738^{1.5} = 1738 × 41.68933 = 72 456.1 → ×2/3 = 48 304.1;
//   asin(28.5/50.5) = asin(0.564356) ≈ 0.6 − (sin 0.6 − 0.564356)/cos 0.6 = 0.6 − 0.000286/0.825336 = 0.599653;
//   π/2 − 0.599653 = 0.971143; × 2550.25 = 2476.66; a·√1738 = 28.5 × 41.68933 = 1188.15;
//   denominator 1288.51 → R̄ = 37.488 mm.
describe('uTubeMeanBendRadiusMm', () => {
  it('a = 0: 4Rc/(3π)', () => close(uTubeMeanBendRadiusMm(300, 0), 400 / PI, 1e-12));
  it('a = 28.5, Rc = 50.5: 37.488 mm', () => close(uTubeMeanBendRadiusMm(50.5, 28.5), 37.488, 1e-4));
  it('a ≥ Rc: a (a single row at the lane edge)', () => expect(uTubeMeanBendRadiusMm(50, 60)).toBe(60));
});

// ── Tubesheets ───────────────────────────────────────────────────────────────────────────────────────
// Fixed tubesheet OD 1040 × 50, 100 holes Ø(19.05 + 0.4 = 19.45):
//   plate = π/4 × 1.040² × 0.050 × 7850 = π × 0.2704 × 0.050 × 7850 = 106.132π kg;
//   holes = 100 × π/4 × 0.01945² × 0.050 × 7850 = 100 × π × 9.4575625e-5 × 0.050 × 7850 = 3.71209328π kg;
//   net = 102.41990672π kg = 321.76 kg.
describe('tubesheets: hole deduction', () => {
  const ts = [
    { type: 'fixed' as const, thickness: 50, od: 1040 },
    { type: 'fixed' as const, thickness: 50, od: 1040 },
  ];
  const r = run(body('BEM', { tubesheets: ts }));

  it('one pressure line per tubesheet: `<eq>:tubesheet-<i>`, labels front/rear', () => {
    const l0 = lineById(r, tubesheetLineId(EQ, 0))!;
    const l1 = lineById(r, tubesheetLineId(EQ, 1))!;
    expect(l0.id).toBe(`${EQ}:tubesheet-0`);
    expect(l0.category).toBe('pressure');
    expect(l0.source).toBe('elements');
    expect(l0.label).toBe('Fixed tubesheet 1');
    expect(l1.label).toBe('Fixed tubesheet 2');
  });

  it('plate 106.132π, holes −3.71209328π, net 102.41990672π kg', () => {
    const id = tubesheetLineId(EQ, 0);
    close(prim(r, `${id}:plate`)!.finishedKg, 106.132 * PI, 1e-9);
    const h = prim(r, `${id}:holes`)!;
    expect(h.qty).toBe(-100);
    close(h.finishedKg, -3.71209328 * PI, 1e-8);
    close(lineById(r, id)!.finishedKg, 102.41990672 * PI, 1e-8);
    close(lineById(r, tubesheetLineId(EQ, 1))!.finishedKg, 102.41990672 * PI, 1e-8);
  });

  it('hole clearance is DEFAULT_TUBESHEET.holeClearanceMm = 0.4 and the basis shows the hole', () => {
    expect(DEFAULT_TUBESHEET.holeClearanceMm).toBe(0.4);
    expect(lineById(r, tubesheetLineId(EQ, 0))!.basis).toContain('19.45');
  });

  it('material: the tubesheet spec, plate form', () => {
    const r2 = run(body('BEM', { tubesheets: [{ ...ts[0]!, materialSpecId: 'sa-240-316l' }, ts[1]!] }));
    const p = prim(r2, `${tubesheetLineId(EQ, 0)}:plate`)!;
    expect(p.material?.specId).toBe('sa-240-316l');
    expect(p.material?.form).toBe('plate');
    // ρ 8000: 106.132π × 8000/7850
    close(p.finishedKg, (106.132 * PI * 8000) / 7850, 1e-9);
    expect(prim(r2, `${tubesheetLineId(EQ, 0)}:holes`)!.material?.specId).toBe('sa-240-316l');
  });

  it('AES with a datasheet count: stationary and floating, both with 100 holes', () => {
    const r2 = run(
      body('AES', {
        tubesheets: [
          { type: 'stationary', thickness: 60, od: 1100 },
          { type: 'floating', thickness: 50, od: 990 },
        ],
      }),
    );
    expect(lineById(r2, tubesheetLineId(EQ, 0))!.label).toBe('Stationary tubesheet');
    expect(lineById(r2, tubesheetLineId(EQ, 1))!.label).toBe('Floating tubesheet');
    expect(prim(r2, `${tubesheetLineId(EQ, 1)}:holes`)!.qty).toBe(-100);
    // floating: π/4 × 0.990² × 0.050 × 7850 = π × 0.245025 × 0.050 × 7850 = 96.1723125π; − 3.71209328π
    close(lineById(r2, tubesheetLineId(EQ, 1))!.finishedKg, 92.46021922 * PI, 1e-8);
  });

  it('OD not entered: stationary/fixed → shell OD 1020, floating → shell ID 1000, info diagnostic', () => {
    const r2 = run(
      body('AES', {
        tubesheets: [
          { type: 'stationary', thickness: 50 },
          { type: 'floating', thickness: 50 },
        ],
      }),
    );
    // π/4 × 1.020² × 0.050 × 7850 = π × 0.2601 × 0.050 × 7850 = 102.08925π kg;
    // π/4 × 1.000² × 0.050 × 7850 = π × 0.25 × 0.050 × 7850 = 98.125π kg.
    close(prim(r2, `${tubesheetLineId(EQ, 0)}:plate`)!.finishedKg, 102.08925 * PI, 1e-9);
    close(prim(r2, `${tubesheetLineId(EQ, 1)}:plate`)!.finishedKg, 98.125 * PI, 1e-9);
    expect(lineById(r2, tubesheetLineId(EQ, 0))!.basis).toContain('Ø1020');
    const d = r2.diagnostics.filter((x) => x.code === 'exchanger.tubesheet-od-default');
    expect(d.map((x) => [x.severity, x.path])).toEqual([
      ['info', 'body.tubesheets.0.od'],
      ['info', 'body.tubesheets.1.od'],
    ]);
  });

  it('OD smaller than the OTL: warning', () => {
    const r2 = run(body('BEM', { tubesheets: [{ type: 'fixed', thickness: 50, od: 900 }, ts[1]!] }));
    expect(diag(r2, 'exchanger.tubesheet-od-small')).toMatchObject({
      severity: 'warning',
      path: 'body.tubesheets.0.od',
    });
  });
});

// ── Cladding ─────────────────────────────────────────────────────────────────────────────────────────
// Net face of the 1040 sheet with 100 holes Ø19.45:
//   A = π/4 × (1.040² − 100 × 0.01945²) = π/4 × (1.0816 − 0.03783025) = 0.2609424375π m².
//   8 mm × ρ 8000 = 64 kg/m² → 16.700316π kg; 50 kg/m² → 13.047121875π kg;
//   8 mm in sa-240-316l (ρ 8000, solid volume A × 0.008) → 16.700316π kg.
describe('tubesheets: cladding', () => {
  const base = { type: 'fixed' as const, thickness: 50, od: 1040 };
  const clad = (c: Partial<NonNullable<ExchangerBody['tubesheets'][number]['cladding']>>) =>
    run(body('BEM', { tubesheets: [{ ...base, cladding: { id: uid('cl'), elementIds: [], ...c } }, base] }));
  const cid = `${tubesheetLineId(EQ, 0)}:cladding`;

  it('thickness × density: 16.700316π kg on the tubesheet line', () => {
    const r = clad({ thickness: 8, density: 8000 });
    const p = prim(r, cid)!;
    close(p.finishedKg, 16.700316 * PI, 1e-9);
    close(lineById(r, tubesheetLineId(EQ, 0))!.finishedKg, (102.41990672 + 16.700316) * PI, 1e-8);
    expect(lineById(r, tubesheetLineId(EQ, 0))!.basis).toContain('clad');
  });

  it('kg/m² wins: 13.047121875π kg', () => {
    close(prim(clad({ kgPerM2: 50, thickness: 8, density: 8000 }), cid)!.finishedKg, 13.047121875 * PI, 1e-9);
  });

  it('thickness + material: solid volume of the cladding spec', () => {
    const p = prim(clad({ thickness: 8, materialSpecId: 'sa-240-316l' }), cid)!;
    close(p.finishedKg, 16.700316 * PI, 1e-9);
    expect(p.material?.specId).toBe('sa-240-316l');
  });

  it('no rate: exchanger.cladding-rate-missing (error), tubesheet still weighed', () => {
    const r = clad({ thickness: 8 });
    expect(prim(r, cid)).toBeUndefined();
    expect(diag(r, 'exchanger.cladding-rate-missing')).toMatchObject({
      severity: 'error',
      path: 'body.tubesheets.0.cladding',
    });
    close(lineById(r, tubesheetLineId(EQ, 0))!.finishedKg, 102.41990672 * PI, 1e-8);
  });
});

// ── Count unavailable ────────────────────────────────────────────────────────────────────────────────
describe('tube count unavailable (no OTL row)', () => {
  const ts = [{ type: 'fixed' as const, thickness: 50, od: 1040 }];

  it('no datasheet count: error, no tubes line, tubesheet weighed without holes (warning)', () => {
    const b = body('BEM', { tubesheets: ts });
    const { count: _drop, ...tubes } = b.tubes;
    const r = run({ ...b, tubes }, NO_OTL_ENV);
    expect(lineById(r, tubeLineId(EQ))).toBeUndefined();
    expect(r.diagnostics.find((d) => d.code.startsWith('dataset.'))?.severity).toBe('error');
    expect(diag(r, 'exchanger.tubesheet-holes-missing')).toMatchObject({
      severity: 'warning',
      path: 'body.tubesheets.0',
    });
    close(lineById(r, tubesheetLineId(EQ, 0))!.finishedKg, 106.132 * PI, 1e-9);
  });

  it('datasheet count: straight tubes and holes still weighed; the OTL failure is a warning', () => {
    const r = run(body('BEM', { tubesheets: ts }), NO_OTL_ENV);
    close(lineById(r, tubeLineId(EQ))!.finishedKg, 168.351414 * PI, 1e-9);
    close(lineById(r, tubesheetLineId(EQ, 0))!.finishedKg, 102.41990672 * PI, 1e-8);
    const d = r.diagnostics.find((x) => x.code.startsWith('dataset.'))!;
    expect(d.severity).toBe('warning');
    expect(codes(r)).not.toContain('exchanger.tubesheet-holes-missing');
  });

  it('U-tubes with a datasheet count: legs weighed, bends not (error exchanger.u-bend-unknown)', () => {
    const r = run(body('BEU', { tubesheets: [{ type: 'stationary', thickness: 50, od: 1040 }] }), NO_OTL_ENV);
    const id = tubeLineId(EQ);
    close(prim(r, `${id}:legs`)!.finishedKg, 100 * 2 * 6 * 0.28058569 * PI, 1e-9);
    expect(prim(r, `${id}:bends`)).toBeUndefined();
    expect(diag(r, 'exchanger.u-bend-unknown')).toMatchObject({ severity: 'error', path: 'body.tubes' });
    expect(prim(r, `${tubesheetLineId(EQ, 0)}:holes`)!.qty).toBe(-200);
  });
});

describe('tube bundle: pipeline', () => {
  it('baffles are the only part still reported not evaluated', () => {
    const r = run(body('BEM'));
    expect(diag(r, 'evaluate.builder-missing')).toMatchObject({ path: 'body.baffles' });
  });

  it('is deterministic', () => {
    const b = body('AES', {
      tubesheets: [
        { type: 'stationary', thickness: 60, od: 1100 },
        { type: 'floating', thickness: 50 },
      ],
    });
    expect(run(b)).toEqual(run(b));
  });
});
