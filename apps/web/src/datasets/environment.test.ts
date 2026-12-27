import { evaluateProject, migrate, type ProjectDoc } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import drumCase from '../../../../reference-cases/drum-horizontal-cs/case.json';
import drumExpected from '../../../../reference-cases/drum-horizontal-cs/expected.json';
import { testPart, testSpec } from '../library/fixtures';
import {
  DATASET_NAMES,
  PART_FILE_NAMES,
  loadBaseEnvironment,
  loadEnvironment,
  withLibrary,
} from './environment';
import { testPack } from '../packs/fixtures';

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

describe('the user library layered on the base environment (ADR-0049)', () => {
  it('returns the base for an empty library and one stable object per library state', async () => {
    const base = await loadBaseEnvironment();
    expect(withLibrary(base, { parts: [], specs: [], overrides: [], sizes: [] })).toBe(base);
    const lib = {
      parts: [testPart({ scope: 'library' })],
      specs: [testSpec({ scope: 'library' })],
      overrides: [],
      sizes: [],
    };
    const out = withLibrary(base, lib);
    expect(withLibrary(base, { ...lib })).toBe(out);
    expect(out.env.parts!.builtin).toBe(base.env.parts!.builtin);
    expect(out.env.parts!.library).toBe(lib.parts);
    // Library specs need the families and built-in specs of the materials dataset beside them.
    expect(out.env.materials!.library).toBe(lib.specs);
    expect(out.env.materials!.families.length).toBeGreaterThan(0);
    expect(out.env.materials!.builtin!.length).toBeGreaterThan(0);
    expect(out.env.datasetOverrides).toBeUndefined();
    expect(out.env.packs).toBeUndefined();
  });

  it('adds installed packs as env.packs (ADR-0053), stable for the same arrays', async () => {
    const base = await loadBaseEnvironment();
    const empty = { parts: [], specs: [], overrides: [], sizes: [] };
    const packs = [testPack()];
    const out = withLibrary(base, empty, packs);
    expect(out).not.toBe(base);
    expect(out.env.packs).toBe(packs);
    expect(out.env.parts).toBe(base.env.parts);
    expect(withLibrary(base, empty, packs)).toBe(out);
    expect(withLibrary(base, empty, [testPack()])).not.toBe(out);
    expect(withLibrary(base, empty, [])).toBe(base);
  });
});
