// Lining builder (docs/KERNEL.md §16.10, ADR-0041): inside area of the selected elements × (t × ρ or kg/m²).
// Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type EvaluationEnvironment,
  type LiningLayer,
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

function run(layers: LiningLayer[]) {
  const eq = equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: {
      kind: 'vessel',
      orientation: 'vertical',
      elements: [
        el(SK, { type: 'skirt', diameter: 1020, length: 1000 }),
        el(H1, { type: 'head-hemi' }),
        el(SH, { type: 'shell', length: 2000 }),
        el(H2, { type: 'head-hemi' }),
      ],
    },
    lining: layers,
  });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}

const layer = (patch: Partial<LiningLayer> = {}): LiningLayer => ({
  id: L1,
  elementIds: [H1, SH, H2],
  ...patch,
});
const line = (r: ReturnType<typeof run>) => r.lines.find((l) => l.id === `${L1}:lining`)!;

// Shell ID 1000 × 2000: inside area π × 1.0 × 2.0 = 2π m². Hemi heads, inside R 500: 2π × 0.5² = 0.5π m² each = π.
// Σ = 3π m² (9.4248).
describe('lining builder', () => {
  it('thickness × density: 3 mm × 7000 kg/m³ = 21 kg/m² → 63π kg', () => {
    // V = 3π × 0.003 = 0.009π m³; × 7000 = 63π
    const r = run([layer({ thickness: 3, density: 7000 })]);
    const l = line(r);
    expect(l.category).toBe('lining');
    expect(l.source).toBe('lining');
    expect(l.label).toBe('Lining 3 mm');
    close(l.finishedKg, 63 * PI);
    expect(r.lines.map((x) => x.id).indexOf(l.id)).toBe(4);
  });

  it('kg/m² wins over thickness × density: 20 kg/m² × 3π = 60π kg', () => {
    close(line(run([layer({ thickness: 3, density: 7000, kgPerM2: 20 })])).finishedKg, 60 * PI);
  });

  it('thickness and a material: ρ from the spec (316L plate, family 8000): 0.009π × 8000 = 72π kg', () => {
    const r = run([layer({ thickness: 3, materialSpecId: 'sa-240-316l' })]);
    close(line(r).finishedKg, 72 * PI);
    expect(r.primitives!.find((p) => p.lineId === line(r).id)!.material?.specId).toBe('sa-240-316l');
  });

  it('an empty element list covers everything but the skirt: same 3π m²', () => {
    close(line(run([layer({ elementIds: [], thickness: 3, density: 7000 })])).finishedKg, 63 * PI);
  });

  it('a skirt named explicitly is lined on its inside: ID 1020 × 1000 long = 1.02π m² × 10 kg/m²', () => {
    close(line(run([layer({ elementIds: [SK], kgPerM2: 10 })])).finishedKg, 10.2 * PI);
  });

  it('an unknown element is a warning on its entry and the rest still counts', () => {
    const r = run([layer({ elementIds: [SH, uid('ff')], kgPerM2: 10 })]);
    close(line(r).finishedKg, 20 * PI); // shell only: 2π m² × 10
    expect(r.diagnostics.find((d) => d.code === 'lining.element-unknown')).toMatchObject({
      severity: 'warning',
      path: 'lining.0.elementIds.1',
    });
  });

  it('no usable rate: lining.rate-missing error and no line', () => {
    for (const [patch, path] of [
      [{}, 'lining.0.thickness'],
      [{ thickness: 3 }, 'lining.0.density'],
      [{ density: 7000 }, 'lining.0.thickness'],
    ] as const) {
      const r = run([layer(patch)]);
      expect(r.lines.some((l) => l.id === `${L1}:lining`)).toBe(false);
      expect(r.diagnostics.find((d) => d.code === 'lining.rate-missing')).toMatchObject({
        severity: 'error',
        path,
      });
    }
  });

  it('lining counts in all weights (rule row `lining`) and is deterministic', () => {
    const a = run([layer({ kgPerM2: 10 })]);
    expect(a.weights.fabrication.modelled).toBeGreaterThan(run([]).weights.fabrication.modelled);
    expect(run([layer({ kgPerM2: 10 })])).toEqual(a);
  });
});
