// Live evaluation (ARCHITECTURE §3–5): the `ProjectResult` is derived state of the open `ProjectDoc`. The kernel's
// `evaluateProject` runs on the newest document; the UI shows only what it returns (`.claude/rules/web.md`: the UI never computes a weight). The environment is the vendored
// datasets and built-in parts plus the user library (ADR-0049) and installed packs (ADR-0053); a change to
// either re-evaluates at once.
//
// Scheduling (M8 P, ADR-0109): an edit after a quiet spell is evaluated at once, in the same task as the commit, so
// the live panel never shows a blank "—" frame between the edit and its result and the interaction-to-update time
// is the kernel's (≈ 10 ms for the whole sample project) rather than a timer's. Edits that follow within
// `delayMs` of the last evaluation (a burst of keystrokes, a paste of many rows) coalesce into one trailing run.
import {
  evaluateProject,
  type Diagnostic,
  type EquipmentResult,
  type EvaluationEnvironment,
  type ProjectDoc,
  type ProjectResult,
} from '@oet/tonnage-core';
import { create } from 'zustand';
import { loadBaseEnvironment, withLibrary, type LoadedEnvironment } from '../datasets/environment';
import { libraryReady, useLibraryStore } from './library';
import { packsReady, usePacksStore } from './packs';
import { settleProject } from './preliminary';
import { selectDoc, setProjectSettler, useProjectStore } from './project';

export const EVALUATE_DELAY_MS = 50;

export interface EvaluationState {
  envStatus: 'loading' | 'ready' | 'error';
  envError: string | undefined;
  /** Dataset and part diagnostics from loading the environment. */
  envDiagnostics: Diagnostic[];
  /** The loaded environment (datasets, built-in parts, user library), for pickers and quick-start defaults. */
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
  /** The base environment (no user library); the library store's contents are layered on it. */
  load?: () => Promise<LoadedEnvironment>;
  delayMs?: number;
}

/** Starts watching the project store; returns a stop function. */
export function startEvaluation({
  load = loadBaseEnvironment,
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
  let base: LoadedEnvironment | undefined;
  let loaded: LoadedEnvironment | undefined;
  /** The environment `evaluated` was evaluated with. */
  let evaluatedEnv: LoadedEnvironment | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** `performance.now()` of the last evaluation; -Infinity before the first. */
  let lastRun = -Infinity;
  let stopped = false;

  const run = () => {
    timer = undefined;
    if (stopped || !loaded) return;
    const doc = selectDoc(useProjectStore.getState());
    if (doc === useEvaluationStore.getState().evaluated && evaluatedEnv === loaded) return;
    evaluatedEnv = loaded;
    lastRun = performance.now();
    if (!doc) {
      set({ result: null, evaluated: null });
      return;
    }
    set({ result: evaluateProject(doc, loaded.env), evaluated: doc });
  };
  const schedule = () => {
    if (stopped) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (delayMs > 0 && performance.now() - lastRun >= delayMs) {
      // Leading edge: evaluate in the committing task. A kernel throw must not undo the user's edit, so it is
      // reported the way a timer's throw was (an uncaught error), after the commit has finished.
      try {
        run();
      } catch (e) {
        setTimeout(() => {
          throw e;
        });
      }
      return;
    }
    timer = setTimeout(run, delayMs);
  };

  /** Layers the current library and installed packs on the base; publishes and re-evaluates when the result changed. */
  const compose = () => {
    if (stopped || !base) return;
    const next = withLibrary(base, useLibraryStore.getState(), usePacksStore.getState().packs);
    if (next === loaded) return;
    loaded = next;
    setProjectSettler((before, after) => settleProject(before, after, next.env));
    set({ envStatus: 'ready', envDiagnostics: next.diagnostics, env: next.env });
    run();
  };

  Promise.all([load(), libraryReady(), packsReady()]).then(
    ([env]) => {
      if (stopped) return;
      base = env;
      compose();
    },
    (e: unknown) => {
      if (stopped) return;
      set({ envStatus: 'error', envError: e instanceof Error ? e.message : String(e) });
    },
  );
  const unsubscribe = useProjectStore.subscribe((s, prev) => {
    if (s.history?.present !== prev.history?.present) schedule();
  });
  const unsubscribeLibrary = useLibraryStore.subscribe((s, prev) => {
    if (
      s.parts !== prev.parts ||
      s.specs !== prev.specs ||
      s.overrides !== prev.overrides ||
      s.sizes !== prev.sizes
    )
      compose();
  });

  const unsubscribePacks = usePacksStore.subscribe((s, prev) => {
    if (s.packs !== prev.packs) compose();
  });

  return () => {
    stopped = true;
    setProjectSettler(undefined);
    unsubscribe();
    unsubscribeLibrary();
    unsubscribePacks();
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
