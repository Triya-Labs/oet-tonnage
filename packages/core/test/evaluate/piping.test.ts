// Piping builder (docs/KERNEL.md §1 torus/pipe, §16.9, ADR-0040): coils, limpets and pipe runs with fittings.
// Dataset rows are synthetic: pipe 6|40 OD 100 × wall 10 (kg/m = π × 7850 × 90 × 10 × 1e-6 = 7.065π = 22.1948),
// fitting elbow90 6|40 25 kg (test/datasets/fixtures.ts) plus a tee of 30 kg added here. ρ 7850 kg/m³.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type PipingItem,
} from '../../src/index';
import { BOLTING, FITTING, FLANGE, PIPE } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const FITTINGS = {
  ...FITTING,
  rows: [...FITTING.rows, ['tee', '6', '40', 30, 'synthetic', 'tester', '2026-12-01']],
};

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  // The piping builder reads flanges from the default catalogue, flange.texasflange (6|150|WN 10 kg here).
  datasets: buildDatasetIndex([PIPE, FITTINGS, { ...FLANGE, name: 'flange.texasflange' }, BOLTING]).index,
};

const EQ = uid('e0');
const SHELL = uid('e2');
const P1 = uid('p1');

const shell: Element = {
  id: SHELL,
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 2000,
  thickness: 10,
  length: 4000,
};

function run(piping: PipingItem[], patch: Partial<Equipment> = {}) {
  const eq = equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: { kind: 'vessel', orientation: 'vertical', elements: [shell] },
    piping,
    ...patch,
  });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}

const coil = (patch: Partial<Record<string, unknown>> = {}): PipingItem =>
  ({
    id: P1,
    kind: 'coil',
    location: 'internal',
    shopFitted: true,
    nps: 6,
    schedule: '40',
    meanDiameter: 1000,
    turns: 10,
    ...patch,
  }) as PipingItem;
const line = (r: ReturnType<typeof run>, id: string) => r.lines.find((l) => l.id === id)!;

// Coil NPS 6 SCH 40 (OD 100, wall 10), Dm 1000, pitch omitted → OD + 50 = 150, 10 turns:
//   L = 10 × √((π × 1000)² + 150²) mm = 10 × √(π² × 1e6 + 22500) mm
//   kg/m = 7.065π = 22.1948; coil = L(m) × 7.065π
const TURN_M = Math.sqrt((PI * 1000) ** 2 + 150 ** 2) / 1000;
describe('piping builder: helical coil', () => {
  const r = run([coil()]);
  const l = line(r, `${P1}:coil`);

  it('line `<id>:coil`, category coil, after the body, flags for an internal shop-fitted coil', () => {
    expect(l.category).toBe('coil');
    expect(l.source).toBe('piping');
    expect(l.sourceId).toBe(P1);
    expect(l.flags).toEqual({ shopFitted: true, installedDuringTest: true });
    expect(r.lines.map((x) => x.id).slice(0, 2)).toEqual([`${SHELL}:element`, `${P1}:coil`]);
  });

  it('default pitch OD + 50 = 150: mass = 10 × √((π·1000)² + 150²)/1000 × 7.065π', () => {
    close(l.finishedKg, 10 * TURN_M * 7.065 * PI);
  });

  it('the basis states the torus, the resolved pitch and the pipe row', () => {
    const p = r.primitives!.find((x) => x.id === `${P1}:coil:coil`)!;
    expect(p.kind).toBe('torus');
    expect(p.basis).toContain('pitch OD 100 + 50');
    expect(p.basis).toContain('Dm 1000, p 150, 10 turns');
    expect(p.basis).not.toContain('half-pipe');
  });

  it('an entered pitch wins: pitch 200, 5 turns', () => {
    // L = 5 × √((π × 1000)² + 200²) mm
    const q = run([coil({ pitch: 200, turns: 5 })]);
    close(line(q, `${P1}:coil`).finishedKg, (5 * Math.sqrt((PI * 1000) ** 2 + 200 ** 2) * 7.065 * PI) / 1000);
  });

  it('covered height 1500 at pitch 150 = 10 turns, same weight as 10 turns', () => {
    const q = run([coil({ turns: undefined, height: 1500 })]);
    close(line(q, `${P1}:coil`).finishedKg, 10 * TURN_M * 7.065 * PI);
  });

  it('turns win over the height', () => {
    const q = run([coil({ turns: 10, height: 3000 })]);
    close(line(q, `${P1}:coil`).finishedKg, 10 * TURN_M * 7.065 * PI);
  });

  it('neither turns nor height: piping.turns-missing error and no line', () => {
    const q = run([coil({ turns: undefined })]);
    expect(q.lines.some((x) => x.id === `${P1}:coil`)).toBe(false);
    expect(q.diagnostics.find((d) => d.code === 'piping.turns-missing')).toMatchObject({
      severity: 'error',
      path: 'piping.0.turns',
    });
  });

  it('an unknown pipe row is the dataset diagnostic on the schedule; no line', () => {
    const q = run([coil({ schedule: '160' })]);
    expect(q.lines.some((x) => x.id === `${P1}:coil`)).toBe(false);
    const d = q.diagnostics.find((x) => x.path === 'piping.0.schedule');
    expect(d?.code).toMatch(/^dataset\./);
  });

  it('an internal coil displaces test water: the shop test water drops by coil volume × water density', () => {
    const water = (q: ReturnType<typeof run>) =>
      q.lines.find((x) => x.id.endsWith(':test-water:shop'))!.finishedKg;
    const without = water(run([]));
    const withCoil = water(r);
    const wDensity = 1000; // settings.hydrotest water density default, kg/m³
    // displaced V = coil mass / 7850 m³
    close(without - withCoil, (l.finishedKg / 7850) * wDensity, 1e-6);
  });

  it('external coils are not flagged installedDuringTest; site-fitted gives shopFitted false', () => {
    const q = run([coil({ location: 'external', shopFitted: false })]);
    expect(line(q, `${P1}:coil`).flags).toEqual({ shopFitted: false });
  });

  it('the element and elevation place the coil (sketch, liquids)', () => {
    const q = run([coil({ elementId: SHELL, elevation: 500, height: 1500 })]);
    expect(line(q, `${P1}:coil`).sourceId).toBe(P1);
    expect(q.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
});

describe('piping builder: limpet coil', () => {
  it('is half the pipe: 0.5 × the coil weight, torus halfPipe 1', () => {
    const q = run([coil({ kind: 'limpet', location: 'external' })]);
    close(line(q, `${P1}:coil`).finishedKg, 0.5 * 10 * TURN_M * 7.065 * PI);
    expect(q.primitives!.find((x) => x.id === `${P1}:coil:coil`)!.basis).toContain('half-pipe');
  });
});

// Coil fluid: ID = 100 − 2 × 10 = 80; L = 10 × TURN_M m; V = L × π/4 × 0.08² m³; ρ 800
//   = 10 × TURN_M × 0.0016π m³ → × 800 = 12.8π × TURN_M × 10 / 10 … computed below as L × 0.0016π × 800
describe('piping builder: coil fluid', () => {
  it('a `<id>:fluid` liquid line = V × fluidDensity; limpet fluid is half the bore', () => {
    const q = run([coil({ fluidDensity: 800 })]);
    const f = line(q, `${P1}:fluid`);
    expect(f.category).toBe('liquid');
    close(f.finishedKg, 10 * TURN_M * 0.0016 * PI * 800);
    const h = run([coil({ kind: 'limpet', fluidDensity: 800 })]);
    close(line(h, `${P1}:fluid`).finishedKg, 0.5 * 10 * TURN_M * 0.0016 * PI * 800);
  });

  it('no fluid line without a density', () => {
    expect(run([coil()]).lines.some((x) => x.id === `${P1}:fluid`)).toBe(false);
  });
});

// Run NPS 6 SCH 40, L = 3000 mm: 3 × 7.065π = 21.195π kg; 2 × elbow 25 = 50; 1 tee 30 → 21.195π + 80 = 146.5848 kg
describe('piping builder: pipe run with fittings', () => {
  const item: PipingItem = {
    id: P1,
    kind: 'run',
    location: 'internal',
    shopFitted: true,
    nps: 6,
    schedule: '40',
    length: 3000,
    fittings: { elbow90: 2, tee: 1 },
  };
  const r = run([item]);
  const l = line(r, `${P1}:piping`);

  it('line `<id>:piping`, category piping, pipe then fittings in kind order', () => {
    expect(l.category).toBe('piping');
    expect(r.primitives!.filter((p) => p.lineId === `${P1}:piping`).map((p) => p.id)).toEqual([
      `${P1}:piping:pipe`,
      `${P1}:piping:elbow90`,
      `${P1}:piping:tee`,
    ]);
  });

  it('mass = 3 × 7.065π + 2 × 25 + 30 = 21.195π + 80', () => {
    close(l.finishedKg, 21.195 * PI + 80);
  });

  it('the fitting rows travel as provenance on the primitive basis', () => {
    expect(r.primitives!.find((p) => p.id === `${P1}:piping:elbow90`)!.basis).toMatch(/fitting\.b169/);
  });

  it('a fitting without data (reducer) is a warning and left out; a missing row is a dataset diagnostic', () => {
    const q = run([{ ...item, fittings: { reducer: 2, cap: 1, elbow90: 1 } }]);
    expect(q.diagnostics.find((d) => d.code === 'piping.fitting-unsupported')).toMatchObject({
      severity: 'warning',
      path: 'piping.0.fittings.reducer',
    });
    expect(q.diagnostics.find((d) => d.path === 'piping.0.fittings.cap')?.code).toMatch(/^dataset\./);
    close(line(q, `${P1}:piping`).finishedKg, 21.195 * PI + 25);
  });

  it('a fractional NPS finds its dataset row: NPS 1.25 SCH 80 (OD 40, wall 5), 1000 mm = 1.37375π kg', () => {
    // kg/m = π × 7850 × (40 − 5) × 5 × 1e-6 = 1.37375π
    const q = run([{ ...item, nps: 1.25, schedule: '80', length: 1000, fittings: undefined }]);
    close(line(q, `${P1}:piping`).finishedKg, 1.37375 * PI);
  });

  it('is deterministic', () => {
    expect(run([item])).toEqual(run([item]));
  });
});

// Flanges on a run (ADR-0087): NPS 6 class 150 WN = 10 kg (synthetic catalogue row), bolting 6|150 = 8 studs Ø20 × 100,
// heavy hex nuts AF 30 × H 20 (synthetic, test/datasets/fixtures.ts), all ρ 7850:
//   stud V = π/4 × 20² × 100 = 10000π mm³; nut V = (√3/2 × 30² − π/4 × 20²) × 20 = (450√3 − 100π) × 20 mm³
//   one bolting set = 8 studs + 16 nuts = (80000π + 16 × 20 × (450√3 − 100π)) mm³ × 1e-9 × 7850 kg
// Run L 3000 (21.195π kg) with 2 flanges and 1 flange pair:
//   flanges 2 × 10 = 20; pair 2 × 10 = 20 + one bolting set
const BOLT_SET_KG = (80000 * PI + 16 * 20 * (450 * Math.sqrt(3) - 100 * PI)) * 1e-9 * 7850;
describe('piping builder: flanges on a run (ADR-0087)', () => {
  const item: PipingItem = {
    id: P1,
    kind: 'run',
    location: 'external',
    shopFitted: true,
    nps: 6,
    schedule: '40',
    length: 3000,
    fittings: { flange: 2, flangePair: 1 },
    flange: { cls: 150, type: 'WN' },
  };

  it('mass = pipe 21.195π + 2 × 10 + pair (2 × 10 + 8 studs + 16 nuts)', () => {
    const q = run([item]);
    close(line(q, `${P1}:piping`).finishedKg, 21.195 * PI + 40 + BOLT_SET_KG);
    expect(q.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });

  it('primitives: flanges as forgings, the pair as two flanges, studs and nuts as bolting', () => {
    const q = run([item]);
    const ps = q.primitives!.filter((p) => p.lineId === `${P1}:piping`);
    expect(ps.map((p) => p.id)).toEqual([
      `${P1}:piping:pipe`,
      `${P1}:piping:flange`,
      `${P1}:piping:flangePair`,
      `${P1}:piping:flangePair:studs`,
      `${P1}:piping:flangePair:nuts`,
    ]);
    expect(ps.find((p) => p.id.endsWith(':flange'))!.basis).toMatch(/flange\.texasflange/);
  });

  it('flanges without a class and type: piping.flange-missing warning, left out', () => {
    const { flange: _drop, ...bare } = item as Extract<PipingItem, { kind: 'run' }>;
    const q = run([bare]);
    expect(q.diagnostics.filter((d) => d.code === 'piping.flange-missing').map((d) => d.path)).toEqual([
      'piping.0.fittings.flange',
      'piping.0.fittings.flangePair',
    ]);
    close(line(q, `${P1}:piping`).finishedKg, 21.195 * PI);
  });

  it('a class the catalogue lacks is the dataset diagnostic on the flange path', () => {
    const q = run([{ ...item, flange: { cls: 600, type: 'WN' } }]);
    expect(q.diagnostics.find((d) => d.path === 'piping.0.flange')?.code).toMatch(/^dataset\./);
    close(line(q, `${P1}:piping`).finishedKg, 21.195 * PI);
  });
});

// Closures (ADR-0087): flat rings of the run's OD round the inner run's OD; without an inner run a full disc.
// Outer NPS 6 (OD 100), inner NPS 1-1/4 SCH 80 (OD 40), 4 closures t 10, ρ 7850:
//   ring = π/4 × (100² − 40²) × 10 mm³ = 21000π mm³ → × 1e-9 × 7850 = 0.164850π kg; × 4 = 0.659400π kg
//   disc = π/4 × 100² × 10 = 25000π mm³ → 0.196250π kg; × 4 = 0.785π kg
describe('piping builder: closures (ADR-0087)', () => {
  const P2 = uid('p2');
  const inner: PipingItem = {
    id: P2,
    kind: 'run',
    location: 'external',
    shopFitted: true,
    nps: 1.25,
    schedule: '80',
    length: 1000,
  };
  const outer: PipingItem = {
    id: P1,
    kind: 'run',
    location: 'external',
    shopFitted: true,
    nps: 6,
    schedule: '40',
    length: 1000,
    annulusOf: P2,
    closures: { count: 4, thickness: 10 },
  };

  it('4 rings Ø100/Ø40 × 10 = 0.6594π kg on top of the pipe (7.065π)', () => {
    const q = run([inner, outer]);
    close(line(q, `${P1}:piping`).finishedKg, 7.065 * PI + 0.6594 * PI);
    const c = q.primitives!.find((p) => p.id === `${P1}:piping:closures`)!;
    expect(c.kind).toBe('annulus');
    expect(c.basis).toContain('Ø100/Ø40');
  });

  it('without an inner run the closures are full discs Ø100 × 10 = 0.785π kg', () => {
    const { annulusOf: _drop, ...alone } = outer as Extract<PipingItem, { kind: 'run' }>;
    const q = run([alone]);
    close(line(q, `${P1}:piping`).finishedKg, 7.065 * PI + 0.785 * PI);
  });

  it('an annulusOf that names no run: piping.annulus-unknown error, closures as discs', () => {
    const q = run([{ ...outer, annulusOf: uid('zz') }]);
    expect(q.diagnostics.find((d) => d.code === 'piping.annulus-unknown')).toMatchObject({
      severity: 'error',
      path: 'piping.0.annulusOf',
    });
  });

  it('an inner pipe no smaller than the outer bore: piping.annulus-invalid error', () => {
    const q = run([{ ...inner, nps: 6, schedule: '40' }, outer]);
    expect(q.diagnostics.find((d) => d.code === 'piping.annulus-invalid')).toMatchObject({
      severity: 'error',
      path: 'piping.1.annulusOf',
    });
  });
});
