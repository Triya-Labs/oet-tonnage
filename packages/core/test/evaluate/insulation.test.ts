// Insulation builder (docs/KERNEL.md §5, §16.6, ADR-0022): area of the selected elements' outside surface
// offset by the insulation thickness, × (1 + extraPct); mass = area × t × ρ (insulation) + area × cladding kg/m².
// Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type InsulationLayer,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
};

const EQ = uid('e0');
const H1 = uid('e1');
const SH = uid('e2');
const H2 = uid('e3');
const SK = uid('e4');
const L1 = uid('b1');

const el = (id: string, patch: Partial<Element> & Pick<Element, 'type'>): Element => ({
  id,
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  ...patch,
});

function run(layers: InsulationLayer[], elements?: Element[]) {
  const eq: Equipment = equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: {
      kind: 'vessel',
      orientation: 'vertical',
      elements: elements ?? [
        el(SK, { type: 'skirt', diameter: 1020, length: 1000 }),
        el(H1, { type: 'head-hemi' }),
        el(SH, { type: 'shell', length: 2000 }),
        el(H2, { type: 'head-hemi' }),
      ],
    },
    insulation: layers,
  });
  const ctx = createEvaluationContext(project([eq]), ENV);
  return evaluateEquipment(ctx, eq).result;
}

const layer = (patch: Partial<InsulationLayer> = {}): InsulationLayer => ({
  id: L1,
  elementIds: [H1, SH, H2],
  kind: 'hot',
  thickness: 50,
  density: 100,
  claddingKgPerM2: 5,
  extraPct: 0.1,
  ...patch,
});

// Shell 1000 ID × 10 × 2000: OD 1020; outer insulation diameter 1020 + 2 × 50 = 1120; A = π × 1.12 × 2.0 = 2.24π
// Hemi heads: inside R 500 offset by t + t_ins = 60 → R 560; A = 2π × 0.56² = 0.6272π each, 1.2544π both
// Σ = 3.4944π m²; × 1.1 = 3.84384π m² = 12.0758 m²
// insulation 0.050 × 100 = 5 kg/m² → 19.2192π; cladding 5 kg/m² → 19.2192π; line 38.4384π kg = 120.757 kg
describe('insulation builder', () => {
  const r = run([layer()]);
  const line = r.lines.find((l) => l.id === `${L1}:insulation`)!;

  it('one line per layer, category insulation, after the body lines', () => {
    expect(line.category).toBe('insulation');
    expect(line.source).toBe('insulation');
    expect(line.sourceId).toBe(L1);
    expect(line.label).toBe('Insulation (hot) 50 mm');
    expect(r.lines.map((l) => l.id).indexOf(`${L1}:insulation`)).toBe(4);
  });

  it('area 3.4944π × 1.1 = 3.84384π m²; mass 3.84384π × (0.050 × 100 + 5) = 38.4384π kg', () => {
    close(line.finishedKg, 38.4384 * PI);
    close(line.areaM2, 2 * 3.84384 * PI); // both primitives report the area they are computed from
    const prims = r.primitives!.filter((p) => p.lineId === line.id);
    expect(prims.map((p) => p.id)).toEqual([`${L1}:insulation:insulation`, `${L1}:insulation:cladding`]);
    close(prims[0]!.finishedKg, 19.2192 * PI);
    close(prims[1]!.finishedKg, 19.2192 * PI);
    expect(line.basis).toContain('outside area 10.98 m² × 1.1');
  });

  it('insulation lands in the operating bucket, not in fabrication (PRD §6 rule matrix)', () => {
    expect(line.buckets.fabrication).toBe(false);
    expect(line.buckets.operating).toBe(true);
  });

  it('no element ids → every element except skirts and girth flanges', () => {
    const all = run([layer({ elementIds: [] })]).lines.find((l) => l.id === `${L1}:insulation`)!;
    close(all.finishedKg, 38.4384 * PI);
  });

  it('a skirt listed explicitly counts as a cylinder: OD 1040 + 100 = 1140; π × 1.14 × 1.0 = 1.14π m²', () => {
    // (3.4944 + 1.14)π × 1.1 = 5.09784π m² × 10 kg/m² = 50.9784π kg
    const l = run([layer({ elementIds: [SK, H1, SH, H2] })]).lines.find((x) => x.id === `${L1}:insulation`)!;
    close(l.finishedKg, 50.9784 * PI);
  });

  it('cone 1000/600 ID × 10, h 400, t_ins 50: π × (800 + 20 + 100) × s, s = √(400² + 200²) = 447.214', () => {
    // A = π × 0.92 × 0.447214 m², no extra; × 10 kg/m²
    const C = uid('c1');
    const l = run(
      [layer({ elementIds: [C], extraPct: 0 })],
      [el(C, { type: 'cone', diameter: 1000, diameter2: 600, length: 400 })],
    ).lines.find((x) => x.id === `${L1}:insulation`)!;
    close(l.finishedKg, 0.92 * Math.sqrt(0.2) * 10 * PI);
  });

  it('flat head: π/4 × (OD + 2 t_ins)²', () => {
    // flat head 1000 × 10, t_ins 50: π/4 × (1020 + 100)² = 0.3136π m²; × 10 kg/m² = 3.136π kg
    const F = uid('f1');
    const l = run([layer({ elementIds: [F], extraPct: 0 })], [el(F, { type: 'head-flat' })]).lines.find(
      (x) => x.id === `${L1}:insulation`,
    )!;
    close(l.finishedKg, 3.136 * PI);
  });

  it('unknown element → insulation.element-unknown warning, the rest still counts', () => {
    const res = run([layer({ elementIds: [H1, SH, H2, uid('ff')] })]);
    expect(res.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'insulation.element-unknown',
        sourceId: L1,
        path: 'insulation.0.elementIds.3',
      }),
    );
    close(res.lines.find((x) => x.id === `${L1}:insulation`)!.finishedKg, 38.4384 * PI);
  });

  it('a girth flange cannot be insulated by rule: insulation.element-unsupported', () => {
    const G = uid('a9');
    const res = run([layer({ elementIds: [G] })], [el(G, { type: 'girth-flange' })]);
    expect(res.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'insulation.element-unsupported' }),
    );
  });
});
