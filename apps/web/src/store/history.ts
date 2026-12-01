// Undo/redo history over immutable documents (ARCHITECTURE §5, ADR-0028). Edits produce new `ProjectDoc`
// objects that share every untouched branch with the previous one, so keeping the previous references is
// as cheap as keeping patches and needs no diff library. Pure functions; the store owns the clock.

/** Undo steps kept per open project; older steps are dropped. */
export const HISTORY_LIMIT = 200;
/** Commits with the same key closer together than this (ms) are one undo step: typing in a field. */
export const COALESCE_MS = 1000;

export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  /** Key and time of the last commit, for coalescing; cleared by undo/redo. */
  readonly last?: { readonly key: string; readonly at: number } | undefined;
}

export interface CommitOptions {
  /** Edits with the same key inside `COALESCE_MS` of the previous one merge into one step. */
  key?: string | undefined;
  /** Clock, ms. */
  at: number;
  limit?: number | undefined;
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function canUndo<T>(h: History<T>): boolean {
  return h.past.length > 0;
}

export function canRedo<T>(h: History<T>): boolean {
  return h.future.length > 0;
}

/** Records `next` as the present. Committing the present itself changes nothing. */
export function commit<T>(
  h: History<T>,
  next: T,
  { key, at, limit = HISTORY_LIMIT }: CommitOptions,
): History<T> {
  if (next === h.present) return h;
  const last = key === undefined ? undefined : { key, at };
  const coalesce =
    key !== undefined && h.last !== undefined && h.last.key === key && at - h.last.at < COALESCE_MS;
  if (coalesce) return { past: h.past, present: next, future: [], last };
  const past = [...h.past, h.present];
  return {
    past: past.length > limit ? past.slice(past.length - limit) : past,
    present: next,
    future: [],
    last,
  };
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h;
  return {
    past: h.past.slice(0, -1),
    present: h.past[h.past.length - 1]!,
    future: [h.present, ...h.future],
  };
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h;
  return {
    past: [...h.past, h.present],
    present: h.future[0]!,
    future: h.future.slice(1),
  };
}
