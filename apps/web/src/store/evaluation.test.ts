import type { EvaluationEnvironment } from '@oet/tonnage-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadEnvironment } from '../datasets/environment';
import { equipmentResult, startEvaluation, useEvaluationStore } from './evaluation';
import { configureProjectStore, useProjectStore } from './project';

const p = () => useProjectStore.getState();
const e = () => useEvaluationStore.getState();
let stop: (() => void) | undefined;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  let n = 0;
  let clock = Date.parse('2026-12-01T10:00:00Z');
  configureProjectStore({
    now: () => (clock += 1000),
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  p().close();
});
afterEach(() => {
  stop?.();
  stop = undefined;
});

describe('live evaluation', () => {
  it('loads the vendored environment, then evaluates the open project through the kernel', async () => {
    stop = startEvaluation({ delayMs: 0 });
    p().newProject('P');
    const id = p().addEquipment();
    // A custom body lump of 1200 kg fabrication at maturity Datasheet. The kernel adds the datasheet
    // allowance for the custom category; the UI only shows what the kernel returns.
    p().updateEquipment(id, { body: { kind: 'custom', lump: { fabrication: 1200 } } });
    await loadEnvironment();
    await tick(5);
    expect(e().envStatus).toBe('ready');
    const r = equipmentResult(e().result, id);
    expect(r).not.toBeNull();
    expect(r!.weights.fabrication!.modelled).toBe(1200);
    expect(e().result!.projectId).toBe(p().history!.present.id);
  });

  it('re-evaluates after an edit, debounced, and clears the result when the project closes', async () => {
    stop = startEvaluation({ delayMs: 0 });
    p().newProject('P');
    const id = p().addEquipment();
    p().updateEquipment(id, { body: { kind: 'custom', lump: { fabrication: 100 } } });
    await loadEnvironment();
    await tick(5);
    expect(equipmentResult(e().result, id)!.weights.fabrication!.modelled).toBe(100);
    p().updateEquipment(id, { body: { kind: 'custom', lump: { fabrication: 250 } } });
    await tick(5);
    expect(equipmentResult(e().result, id)!.weights.fabrication!.modelled).toBe(250);
    p().close();
    await tick(5);
    expect(e().result).toBeNull();
  });

  it('reports an environment that failed to load instead of showing numbers', async () => {
    stop = startEvaluation({ delayMs: 0, load: () => Promise.reject(new Error('chunk failed')) });
    p().newProject('P');
    await tick(5);
    expect(e().envStatus).toBe('error');
    expect(e().envError).toMatch(/chunk failed/);
    expect(e().result).toBeNull();
  });

  it('uses the environment it is given', async () => {
    const env: EvaluationEnvironment = {};
    stop = startEvaluation({ delayMs: 0, load: async () => ({ env, diagnostics: [] }) });
    p().newProject('P');
    p().addEquipment();
    await tick(5);
    expect(e().envStatus).toBe('ready');
    expect(e().result?.equipment).toHaveLength(1);
  });
});
