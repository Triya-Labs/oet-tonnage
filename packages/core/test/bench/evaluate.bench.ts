// `pnpm bench`: timings for the 300-line fixture (docs/ROADMAP.md M1.13, docs/KERNEL.md §12). The < 50 ms gate
// is enforced in `pnpm check` by evaluate-budget.test.ts; this file reports the numbers (vitest 5 bench API:
// benchmarks are registered from a test's context and printed by the verbose reporter).
import { test } from 'vitest';
import { createEvaluationContext, evaluateEquipment, evaluateProject } from '../../src/index';
import { BENCH_ENV, benchEquipment, benchProject } from '../fixtures/bench';

test('300-line equipment', async ({ bench }) => {
  const project = benchProject();
  const ctx = createEvaluationContext(project, BENCH_ENV);
  const eq = benchEquipment();
  await bench.compare(
    bench('evaluateEquipment (context built once, as the UI does on each edit)', () => {
      evaluateEquipment(ctx, eq);
    }),
    bench('createEvaluationContext + evaluateEquipment', () => {
      evaluateEquipment(createEvaluationContext(project, BENCH_ENV), eq);
    }),
    bench('evaluateProject', () => {
      evaluateProject(project, BENCH_ENV);
    }),
  );
});
