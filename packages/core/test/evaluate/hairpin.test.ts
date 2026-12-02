// Hairpin / double-pipe sides (docs/KERNEL.md §16.13, ADR-0087, PRD §9.6–§9.7): a hairpin is a vessel body with
// no elements whose fluid spaces are the bores of its piping runs, by side; the outer pipe's space is the annulus
// round the inner pipe. Synthetic dataset rows (test/datasets/fixtures.ts):
//   pipe 6|40 OD 100 × wall 10 (ID 80); pipe 1-1/4|80 OD 40 × wall 5 (ID 30); ρ 7850 kg/m³ everywhere
//   fitting returnBend 1-1/4|80 = 2 kg and returnBend 6|40 = 20 kg (added here)
import { describe, expect, it } from 'vitest';
import {
  bodyCompartment,
  buildDatasetIndex,
  createDatasetResolver,
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type PipingItem,
} from '../../src/index';
import { FITTING, PIPE } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const FITTINGS = {
  ...FITTING,
  rows: [
    ...FITTING.rows,
    ['returnBend', '1-1/4', '80', 2, 'synthetic', 'tester', '2026-12-01'],
    ['returnBend', '6', '40', 20, 'synthetic', 'tester', '2026-12-01'],
  ],
};

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([PIPE, FITTINGS]).index,
};

const EQ = uid('e0');
const INNER = uid('a1');
const OUTER = uid('a2');

const inner: PipingItem = {
  id: INNER,
  kind: 'run',
  location: 'external',
  shopFitted: true,
  nps: 1.25,
  schedule: '80',
  length: 2000,
  fittings: { returnBend: 1 },
  side: 'tube',
};
const outer: PipingItem = {
  id: OUTER,
  kind: 'run',
  location: 'external',
  shopFitted: true,
  nps: 6,
  schedule: '40',
  length: 1800,
  annulusOf: INNER,
  closures: { count: 4, thickness: 10 },
  side: 'shell',
};

function run(patch: Partial<Equipment> = {}) {
  const eq = equipment({
    id: EQ,
    type: 'hairpin',
    body: { kind: 'vessel', orientation: 'horizontal', elements: [] },
    piping: [inner, outer],
    liquids: [
      { side: 'tube', density: 800 },
      { side: 'shell', density: 1000 },
    ],
    hydrotest: { shopFill: 'full', siteFill: 'full' },
    ...patch,
  });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}
const line = (r: ReturnType<typeof run>, id: string) => r.lines.find((l) => l.id === id);

// Tube side = inner bore + return-bend bore:
//   bore π/4 × 30² × 2000 mm³ = 450 000π mm³ = 4.5e-4π m³
//   bend: metal volume 2 kg / 7850 m³; bore : metal = ID² : (OD² − ID²) = 900 : 700 = 9/7
//         → 2/7850 × 9/7 = 18/54 950 m³
const TUBE_M3 = 4.5e-4 * PI + 18 / 54950;
// Shell side = annulus round the inner pipe over the outer run: π/4 × (80² − 40²) × 1800 = 2 160 000π mm³
const SHELL_M3 = 2.16e-3 * PI;

describe('hairpin sides (ADR-0087)', () => {
  const r = run();

  it('no diagnostics above info', () => {
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });

  it('tube-side operating liquid = (4.5e-4π + 18/54 950) m³ × 800', () => {
    close(line(r, `${EQ}:liquid:0`)?.finishedKg, TUBE_M3 * 800);
  });

  it('shell-side operating liquid = annulus 2.16e-3π m³ × 1000', () => {
    close(line(r, `${EQ}:liquid:1`)?.finishedKg, SHELL_M3 * 1000);
  });

  it('one test water line per side per test, water 1000 kg/m³', () => {
    close(line(r, `${EQ}:test-water:shop:shell`)?.finishedKg, SHELL_M3 * 1000);
    close(line(r, `${EQ}:test-water:shop:tube`)?.finishedKg, TUBE_M3 * 1000);
    close(line(r, `${EQ}:test-water:site:shell`)?.finishedKg, SHELL_M3 * 1000);
    close(line(r, `${EQ}:test-water:site:tube`)?.finishedKg, TUBE_M3 * 1000);
  });

  it('a level fills its share of the side linearly over 0 … the largest bore ID (tube: 30 mm)', () => {
    const q = run({ liquids: [{ side: 'tube', density: 800, levelPct: 0.5 }] });
    close(line(q, `${EQ}:liquid:0`)?.finishedKg, 0.5 * TUBE_M3 * 800);
    const m = run({ liquids: [{ side: 'tube', density: 800, levelMm: 15 }] });
    close(line(m, `${EQ}:liquid:0`)?.finishedKg, 0.5 * TUBE_M3 * 800);
  });

  it('a liquid with no side goes to the shell side (info liquid.side-default)', () => {
    const q = run({ liquids: [{ density: 1000 }] });
    close(line(q, `${EQ}:liquid:0`)?.finishedKg, SHELL_M3 * 1000);
    expect(q.diagnostics.some((d) => d.code === 'liquid.side-default')).toBe(true);
  });

  it('bends on the annulus run count their annular share: 20 kg / 7850 × (80² − 40²)/(100² − 80²)', () => {
    // bore share = 4800 / 3600 = 4/3 → 20/7850 × 4/3 m³ added to the shell side
    const q = run({ piping: [inner, { ...outer, fittings: { returnBend: 1 } }] });
    close(line(q, `${EQ}:liquid:1`)?.finishedKg, (SHELL_M3 + (20 / 7850) * (4 / 3)) * 1000);
  });

  it('a run without annulusOf holds its whole bore: π/4 × 80² × 1800 = 2.88e-3π m³', () => {
    const { annulusOf: _drop, ...plain } = outer as Extract<PipingItem, { kind: 'run' }>;
    const q = run({ piping: [inner, plain] });
    close(line(q, `${EQ}:liquid:1`)?.finishedKg, 2.88e-3 * PI * 1000);
  });

  it('runs without a side hold no fluid; a side with no runs has no volume (liquid error, no test line)', () => {
    const { side: _drop, ...noSide } = outer as Extract<PipingItem, { kind: 'run' }>;
    const q = run({ piping: [inner, noSide] });
    expect(line(q, `${EQ}:test-water:shop:shell`)).toBeUndefined();
    close(line(q, `${EQ}:test-water:shop:tube`)?.finishedKg, TUBE_M3 * 1000);
    expect(q.diagnostics.find((d) => d.path === 'liquids[1].side')?.severity).toBe('error');
  });

  it('no sided runs at all: evaluate.volume-missing for liquids and hydrotest', () => {
    const q = run({ piping: [] });
    expect(q.diagnostics.filter((d) => d.code === 'evaluate.volume-missing').map((d) => d.path)).toEqual([
      'liquids',
      'hydrotest',
    ]);
  });

  it('elements on a hairpin are weighed but hold no fluid (info hairpin.elements-no-liquid)', () => {
    const shell: Element = {
      id: uid('e9'),
      type: 'shell',
      diameterBasis: 'ID',
      diameter: 500,
      thickness: 10,
      length: 1000,
    };
    const q = run({ body: { kind: 'vessel', orientation: 'horizontal', elements: [shell] } });
    expect(line(q, `${shell.id}:element`)).toBeDefined();
    expect(q.diagnostics.find((d) => d.code === 'hairpin.elements-no-liquid')?.severity).toBe('info');
    close(line(q, `${EQ}:liquid:1`)?.finishedKg, SHELL_M3 * 1000);
  });

  it('detailed maturity does not ask a hairpin for nozzle rows (its connections are run flanges), only supports', () => {
    const q = run({ maturity: 'detailed' });
    expect(q.diagnostics.filter((d) => d.code === 'maturity.mismatch').map((d) => d.path)).toEqual([
      'supports',
    ]);
  });

  it('bodyCompartment gives the UI the same sides (with datasets), none without them', () => {
    const eq = equipment({
      id: EQ,
      type: 'hairpin',
      body: { kind: 'vessel', orientation: 'horizontal', elements: [] },
      piping: [inner, outer],
    });
    const ds = createDatasetResolver(ENV.datasets!);
    const st = project([eq]).settings;
    close(bodyCompartment(eq, st, { side: 'tube' }, ds)?.fullVolumeM3, TUBE_M3);
    close(bodyCompartment(eq, st, {}, ds)?.fullVolumeM3, SHELL_M3);
    expect(bodyCompartment(eq, st, { side: 'tube' }, ds)?.levelRangeMm).toEqual({ min: 0, max: 30 });
    expect(bodyCompartment(eq, st, { side: 'tube' })).toBeUndefined();
  });

  it('is deterministic', () => {
    expect(run()).toEqual(run());
  });
});
