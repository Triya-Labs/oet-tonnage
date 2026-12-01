import { evaluateProject, migrate, type ProjectDoc } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import drumCase from '../../../../reference-cases/drum-horizontal-cs/case.json';
import drumExpected from '../../../../reference-cases/drum-horizontal-cs/expected.json';
import { DATASET_NAMES, PART_FILE_NAMES, loadEnvironment } from './environment';

describe('vendored datasets in the app', () => {
  it('registers one lazy loader per datasets/*.json, named as the file', () => {
    // The dataset catalogue the M2 syncs vendored (datasets/VERSION); presets, rules, sections, stress included.
    expect(DATASET_NAMES).toContain('pipe.b36');
    expect(DATASET_NAMES).toContain('flange.texasflange');
    expect(DATASET_NAMES).toContain('materials');
    expect(DATASET_NAMES).toContain('heads.blank');
    expect(DATASET_NAMES).toContain('rules.supports');
    expect(DATASET_NAMES.length).toBeGreaterThanOrEqual(22);
    expect([...DATASET_NAMES].sort()).toEqual(DATASET_NAMES);
  });

  it('loads every dataset and built-in part with no error diagnostics', async () => {
    const { env, diagnostics } = await loadEnvironment();
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect([...env.datasets!.datasets.keys()].sort()).toEqual(DATASET_NAMES);
    // One built-in part per datasets/parts/*.json (ADR-0025), ids builtin.<name>.
    expect(env.parts!.builtin).toHaveLength(PART_FILE_NAMES.length);
    expect(PART_FILE_NAMES.length).toBeGreaterThanOrEqual(18);
    expect(env.parts!.builtin!.every((p) => p.id.startsWith('builtin.'))).toBe(true);
  });

  it('evaluates the drum-horizontal-cs reference case to its expected five weights (±0.5 %)', async () => {
    // Same data path as the CLI (ADR-0026: materials and head blanks from the vendored datasets), so the
    // app's numbers equal the reference case's hand calculation within its tolerance.
    const { env } = await loadEnvironment();
    const m = migrate(drumCase);
    expect(m.ok).toBe(true);
    const result = evaluateProject((m as { doc: ProjectDoc }).doc, env);
    const w = result.totals;
    const tol = drumExpected.tolerancePct / 100;
    const near = (actual: number, expected: number) =>
      expect(Math.abs(actual - expected)).toBeLessThanOrEqual(expected * tol);
    near(w.fabrication.total, drumExpected.fabricationKg);
    near(w.empty.total, drumExpected.emptyKg);
    near(w.operating.total, drumExpected.operatingKg);
    near(w.shopHydro.total, drumExpected.shopHydroKg);
    near(w.siteHydro.total, drumExpected.siteHydroKg);
  });

  it('loads each dataset once however often the environment is asked for', async () => {
    const a = await loadEnvironment();
    const b = await loadEnvironment();
    expect(b.env).toBe(a.env);
  });
});
