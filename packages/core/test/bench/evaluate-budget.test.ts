// The KERNEL §12 performance gate (docs/ROADMAP.md M1.13): evaluateEquipment on the 300-line fixture must take
// < 50 ms. `pnpm bench` (evaluate.bench.ts) reports the numbers; this test enforces the budget in `pnpm check`.
//
// First it checks the fixture really evaluates (a fast evaluation of a broken fixture would prove nothing).
// Hand values, carbon steel 7850 kg/m³:
//   saddle (custom body: no shell, so the defaults D = 2000, t_shell = 10; step table row 2000 → h_web 350, ribs 3;
//   t = max(10, 8) = 10):
//     web  600 × 350 × 10 → 0.6 × 0.35 × 0.01 = 0.0021 m³ → 16.485 kg
//     base 650 × 200 × 10 → 0.65 × 0.2 × 0.01 = 0.0013 m³ → 10.205 kg
//     ribs 3 × 3.5 = 10.5 kg
//     hole −2 × π/4 × 0.05² × 0.01 = −1.25e-5π m³ → −0.098125π kg
//     S = 37.19 − 0.098125π ≈ 36.8817 kg
//   plate 78.5 kg; spool 7.065π kg (cli.test.ts); loose i = 0…74: 10 + i, Σ = 75 × 10 + 74 × 75 / 2 = 3525 kg
//   fabrication modelled = 75 S + 38 × 78.5 (shop-fitted plates: even i, 38 of 75) + 75 × 7.065π
//     (loose rows are not in fabrication)
//   operating modelled   = 75 S + 75 × 78.5 + 75 × 7.065π + 3525
import { describe, expect, it } from 'vitest';
import { createEvaluationContext, evaluateEquipment } from '../../src/index';
import { BENCH_ENV, BENCH_LINES, benchEquipment, benchProject } from '../fixtures/bench';

const PI = Math.PI;
const S = 37.19 - 0.098125 * PI;
const BUDGET_MS = 50;

function close(actual: number | undefined, expected: number): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected)).toBeLessThan(1e-9 * expected);
}

describe('300-line benchmark fixture', () => {
  const ctx = createEvaluationContext(benchProject(), BENCH_ENV);
  const eq = benchEquipment();

  it('evaluates to 300 lines with no errors and the hand-derived weights', () => {
    const { result } = evaluateEquipment(ctx, eq);
    expect(ctx.diagnostics).toEqual([]);
    expect(result.lines).toHaveLength(BENCH_LINES);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    close(result.weights.fabrication?.modelled, 75 * S + 38 * 78.5 + 75 * 7.065 * PI);
    close(result.weights.operating?.modelled, 75 * S + 75 * 78.5 + 75 * 7.065 * PI + 3525);
  });

  it(`evaluateEquipment takes < ${BUDGET_MS} ms (median of 15 runs after 5 warm-up runs)`, () => {
    for (let i = 0; i < 5; i++) evaluateEquipment(ctx, eq);
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      evaluateEquipment(ctx, eq);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)]!;
    expect(
      median,
      `median ${median.toFixed(1)} ms; runs ${times.map((t) => t.toFixed(1)).join(', ')}`,
    ).toBeLessThan(BUDGET_MS);
  });

  it('is deterministic: two evaluations are deep-equal', () => {
    expect(evaluateEquipment(ctx, eq)).toEqual(evaluateEquipment(ctx, eq));
  });
});
