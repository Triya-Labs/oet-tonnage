// M8 P (PRD §23, ADR-0109): the kernel's share of "interaction to live-panel update under 100 ms". Every edit
// re-evaluates the whole open project (src/store/evaluation.ts), so the gate is `evaluateProject` on the full
// sample project (ten equipment, one of each type) at half the interaction budget, leaving the other half for
// React and the browser. e2e/perf.spec.ts times the whole interaction in the built app.
//
// Measured when this gate was added (Node 22, sandbox): ≈ 10 ms median for the project, ≈ 1.5 ms for E-201.
import { createEvaluationContext, evaluateEquipment, evaluateProject } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { createSampleProject } from '../sample/sample';

const PROJECT_BUDGET_MS = 50;
const EQUIPMENT_BUDGET_MS = 20;
/** The sample's largest equipment by result lines (the AES exchanger), the one e2e/perf.spec.ts edits. */
const LARGEST = 'E-201';

let n = 0;
const newId = () => `0190a1b2-5555-7000-8000-${(++n).toString(16).padStart(12, '0')}`;

async function setup() {
  const { env, diagnostics } = await loadBaseEnvironment();
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const versions = new Map((env.parts?.builtin ?? []).map((p) => [p.id, p.version]));
  const doc = createSampleProject({
    newId,
    now: '2026-12-02T10:00:00.000Z',
    partVersion: (id) => versions.get(id),
  });
  return { env, doc };
}

/** Median of 15 runs after 5 warm-up runs (as packages/core/test/bench/evaluate-budget.test.ts). */
function median(fn: () => void): { median: number; runs: number[] } {
  for (let i = 0; i < 5; i++) fn();
  const runs: number[] = [];
  for (let i = 0; i < 15; i++) {
    const t0 = performance.now();
    fn();
    runs.push(performance.now() - t0);
  }
  runs.sort((a, b) => a - b);
  return { median: runs[Math.floor(runs.length / 2)]!, runs };
}

const show = (m: { median: number; runs: number[] }) =>
  `median ${m.median.toFixed(1)} ms; runs ${m.runs.map((t) => t.toFixed(1)).join(', ')}`;

describe('evaluator budget on the sample project', () => {
  it(`${LARGEST} is the largest sample equipment by result lines`, async () => {
    const { env, doc } = await setup();
    const result = evaluateProject(doc, env);
    const lines = doc.equipment.map((eq) => ({
      tag: eq.tag,
      lines: result.equipment.find((r) => r.result.equipmentId === eq.id)!.result.lines.length,
    }));
    const most = Math.max(...lines.map((l) => l.lines));
    expect(lines.find((l) => l.tag === LARGEST)!.lines).toBe(most);
  });

  it(`evaluateProject on the whole sample takes < ${PROJECT_BUDGET_MS} ms`, async () => {
    const { env, doc } = await setup();
    const m = median(() => evaluateProject(doc, env));
    expect(m.median, show(m)).toBeLessThan(PROJECT_BUDGET_MS);
  });

  it(`evaluateEquipment on ${LARGEST} takes < ${EQUIPMENT_BUDGET_MS} ms`, async () => {
    const { env, doc } = await setup();
    const ctx = createEvaluationContext(doc, env);
    const eq = doc.equipment.find((e) => e.tag === LARGEST)!;
    const m = median(() => evaluateEquipment(ctx, eq));
    expect(m.median, show(m)).toBeLessThan(EQUIPMENT_BUDGET_MS);
  });
});
