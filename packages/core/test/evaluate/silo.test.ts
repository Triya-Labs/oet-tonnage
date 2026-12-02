// Silo / hopper, M7 item 2 (PRD §11 template row, docs/KERNEL.md §2.1 vertical cone partial volumes, §8.1,
// ADR-0084): a vessel body of a 60° hopper cone from the outlet, a cylinder and a flat roof; the operating liquid of
// a silo is a stored bulk material (bulk density, "Stored material" label), filled from the outlet. Expected values
// are derived by hand in the comments; carbon steel ρ 7850 kg/m³ (materials fixture, form-default plate SA-516 70).
import { describe, expect, it } from 'vitest';
import {
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;
const EQ = uid('5110');

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

/** Hopper wall 60° from horizontal, outlet ID 400, top ID 4000: h = 1800 · tan 60° = 1800√3 = 3117.6914536 mm. */
const H = 1800 * Math.sqrt(3);
const ELEMENTS: Element[] = [
  {
    id: uid('c1'),
    type: 'cone',
    diameterBasis: 'ID',
    diameter: 400,
    diameter2: 4000,
    thickness: 10,
    length: H,
  },
  { id: uid('c2'), type: 'shell', diameterBasis: 'ID', diameter: 4000, thickness: 8, length: 2000 },
  { id: uid('c3'), type: 'head-flat', diameterBasis: 'ID', diameter: 4000, thickness: 8 },
];

function silo(patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: EQ,
    type: 'silo',
    tag: 'S-101',
    body: { kind: 'vessel', orientation: 'vertical', elements: ELEMENTS },
    liquids: [{ levelMm: 1000, density: 1200, label: 'Cement' }],
    hydrotest: { shopFill: 'none', siteFill: 'full' },
    ...patch,
  });
}

function run(eq: Equipment) {
  const env: EvaluationEnvironment = {
    materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  };
  return evaluateEquipment(createEvaluationContext(project([eq]), env), eq).result;
}

describe('silo: hopper cone, shell, flat roof, stored material (ADR-0084)', () => {
  const r = run(silo());
  const line = (id: string) => r.lines.find((l) => l.id === id);

  it('evaluates without warnings or errors', () => {
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });

  it('weighs the hopper cone by its slant (KERNEL §1 cone)', () => {
    // slant = √(h² + 1800²) = 1800 × √(3 + 1) = 3600 mm; Dm = (400 + 4000)/2 + t 10 = 2210 mm
    // A = π × 2.210 × 3.600 = 24.99451 m²; × 0.010 × 7850 = 1962.0691 kg
    close(line(`${uid('c1')}:element`)?.finishedKg, PI * 2.21 * 3.6 * 0.01 * 7850);
    close(line(`${uid('c1')}:element`)?.finishedKg, 1962.069125, 1e-8);
  });

  it('weighs the shell and the flat roof', () => {
    // shell π × 4.008 × 2.000 × 0.008 × 7850 = 1581.4928 kg; flat roof π/4 × 4.0² × 0.008 × 7850 = 789.1681 kg
    close(line(`${uid('c2')}:element`)?.finishedKg, 1581.492821, 1e-8);
    close(line(`${uid('c3')}:element`)?.finishedKg, 789.168075, 1e-8);
  });

  it('the stored material fills the hopper from the outlet: "Stored material" line at the bulk density', () => {
    const l = line(`${EQ}:liquid:0`)!;
    expect(l.label).toBe('Stored material (Cement), whole vessel, 1200 kg/m³, level 1000 mm');
    expect(l.category).toBe('liquid');
    // level 1000 inside the cone: V = 0.2665812π m³ (geometry/heads.test.ts); × 1200 = 1004.9873 kg
    close(l.finishedKg, 0.266581164949 * PI * 1200);
    close(l.finishedKg, 1004.987315, 1e-8);
  });

  it('site test water fills hopper + shell; no shop test', () => {
    // (4.6141834 + 8)π = 39.628626 m³ × 1000 = 39 628.626 kg
    close(line(`${EQ}:test-water:site`)?.finishedKg, 39628.625748, 1e-8);
    expect(line(`${EQ}:test-water:shop`)).toBeUndefined();
  });

  it('buckets: operating = steel + stored material, site hydro = steel + water (preliminary 10 % on steel)', () => {
    // steel 1962.0691 + 1581.4928 + 789.1681 = 4332.7300 kg; + 10 % = 4766.0030 kg
    close(r.weights.empty.total, 4766.003024, 1e-8);
    close(r.weights.operating.total, 4766.003024 + 1004.987315, 1e-8);
    close(r.weights.siteHydro.total, 4766.003024 + 39628.625748, 1e-8);
  });

  it('a vertical vessel with the same body keeps the "Operating liquid" label', () => {
    const v = run(silo({ type: 'vessel-vertical' }));
    expect(v.lines.find((l) => l.id === `${EQ}:liquid:0`)?.label).toBe(
      'Operating liquid (Cement), whole vessel, 1200 kg/m³, level 1000 mm',
    );
  });

  it('a stored material on the hopper element alone: levels from the outlet, the cone only', () => {
    // half the cone height, 1558.8457 mm → r = 1100 mm: π × 1.5588457 × 0.49 = 0.7638344π m³ × 800 = 1919.9612 kg
    const e = run(silo({ liquids: [{ elementId: uid('c1'), levelPct: 0.5, density: 800 }] }));
    const l = e.lines.find((x) => x.id === `${EQ}:liquid:0`)!;
    expect(l.label).toBe(`Stored material, element ${uid('c1')}, 800 kg/m³, level 1558.846 mm`);
    close(l.finishedKg, (H / 2 / 1000) * 0.49 * PI * 800);
  });

  it('is deterministic', () => {
    expect(run(silo())).toEqual(r);
  });
});
