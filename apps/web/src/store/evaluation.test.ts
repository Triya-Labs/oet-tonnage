import type { EvaluationEnvironment } from '@oet/tonnage-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadEnvironment } from '../datasets/environment';
import { equipmentResult, startEvaluation, useEvaluationStore } from './evaluation';
import { testPart, testSpec } from '../library/fixtures';
import { useLibraryStore } from './library';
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
  useLibraryStore.setState({ parts: [], specs: [], overrides: [] });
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

  it('evaluates with the user library as the library layer and re-evaluates when it changes', async () => {
    stop = startEvaluation({ delayMs: 0, load: async () => ({ env: {}, diagnostics: [] }) });
    p().newProject('P');
    const id = p().addEquipment();
    p().updateEquipment(id, {
      body: { kind: 'custom', lump: { fabrication: 0 } },
      attachments: [
        {
          id: '0190a1b2-0000-7000-8000-0000000000f1',
          part: { partId: 'acme.lug', partVersion: '1.0.0', qty: 2 },
        },
      ],
    });
    await tick(5);
    // Not in any layer yet: the kernel reports the part as not found and adds nothing.
    let r = equipmentResult(e().result, id)!;
    expect(r.diagnostics.some((d) => d.code === 'part.not-found')).toBe(true);
    expect(e().env!.parts).toBeUndefined();

    // The library gains the part (one fixed 50 kg primitive): 2 instances × 50 kg = 100 kg fabrication.
    useLibraryStore.setState({ parts: [testPart({ scope: 'library' })] });
    await tick(5);
    r = equipmentResult(e().result, id)!;
    expect(r.weights.fabrication!.modelled).toBe(100);
    expect(e().env!.parts!.library!.map((x) => x.id)).toEqual(['acme.lug']);
    expect(r.parts?.map((u) => u.layer)).toEqual(['library']);

    // Library specs arrive as env.materials.library; removing everything restores the base environment.
    useLibraryStore.setState({ parts: [], specs: [testSpec({ scope: 'library' })] });
    await tick(5);
    expect(e().env!.materials!.library!.map((x) => x.id)).toEqual(['acme.cs-plate']);
    useLibraryStore.setState({ specs: [] });
    await tick(5);
    expect(e().env!.materials).toBeUndefined();
    expect(equipmentResult(e().result, id)!.weights.fabrication!.modelled).toBe(0);
  });
});
