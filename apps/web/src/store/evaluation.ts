// Live evaluation (ARCHITECTURE §3–5): the `ProjectResult` is derived state of the open `ProjectDoc`. Edits
// are debounced (≈50 ms) and the kernel's `evaluateProject` runs on the newest document; the UI shows only
// what it returns (`.claude/rules/web.md`: the UI never computes a weight).
import {
  evaluateProject,
  type Diagnostic,
  type EquipmentResult,
  type EvaluationEnvironment,
  type ProjectDoc,
  type ProjectResult,
} from '@oet/tonnage-core';
import { create } from 'zustand';
import { loadEnvironment, type LoadedEnvironment } from '../datasets/environment';
import { selectDoc, useProjectStore } from './project';

export const EVALUATE_DELAY_MS = 50;

export interface EvaluationState {
  envStatus: 'loading' | 'ready' | 'error';
  envError: string | undefined;
  /** Dataset and part diagnostics from loading the environment. */
  envDiagnostics: Diagnostic[];
  /** The loaded environment (datasets, built-in parts), for pickers and quick-start defaults. */
  env: EvaluationEnvironment | null;
  result: ProjectResult | null;
  /** The document `result` was evaluated from. */
  evaluated: ProjectDoc | null;
}

export const useEvaluationStore = create<EvaluationState>()(() => ({
  envStatus: 'loading',
  envError: undefined,
  envDiagnostics: [],
  env: null,
  result: null,
  evaluated: null,
}));

export interface EvaluationOptions {
  load?: () => Promise<LoadedEnvironment>;
  delayMs?: number;
}

/** Starts watching the project store; returns a stop function. */
export function startEvaluation({
  load = loadEnvironment,
  delayMs = EVALUATE_DELAY_MS,
}: EvaluationOptions = {}): () => void {
  const set = useEvaluationStore.setState;
  set({
    envStatus: 'loading',
    envError: undefined,
    envDiagnostics: [],
    env: null,
    result: null,
    evaluated: null,
  });
  let loaded: LoadedEnvironment | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const run = () => {
    timer = undefined;
    if (stopped || !loaded) return;
    const doc = selectDoc(useProjectStore.getState());
    if (doc === useEvaluationStore.getState().evaluated) return;
    if (!doc) {
      set({ result: null, evaluated: null });
      return;
    }
    set({ result: evaluateProject(doc, loaded.env), evaluated: doc });
  };
  const schedule = () => {
    if (stopped) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(run, delayMs);
  };

  load().then(
    (env) => {
      if (stopped) return;
      loaded = env;
      set({ envStatus: 'ready', envDiagnostics: env.diagnostics, env: env.env });
      run();
    },
    (e: unknown) => {
      if (stopped) return;
      set({ envStatus: 'error', envError: e instanceof Error ? e.message : String(e) });
    },
  );
  const unsubscribe = useProjectStore.subscribe((s, prev) => {
    if (s.history?.present !== prev.history?.present) schedule();
  });

  return () => {
    stopped = true;
    unsubscribe();
    if (timer !== undefined) clearTimeout(timer);
  };
}

/** The evaluated result of one equipment (per unit), or null when not evaluated yet. */
export function equipmentResult(
  result: ProjectResult | null,
  equipmentId: string | null,
): EquipmentResult | null {
  if (!result || equipmentId === null) return null;
  return result.equipment.find((e) => e.result.equipmentId === equipmentId)?.result ?? null;
}
