// Persistence session (PRD §21, ADR-0028): opens IndexedDB, reopens the last project, and autosaves every
// change of the open project. Saves are serialised and coalesced: the first unsaved change starts a
// `delayMs` timer, and when it fires the newest document is written, so a burst of keystrokes is one write
// and no change waits longer than `delayMs`. `pagehide` and a hidden tab flush at once.
import { ProjectDocSchema, type ProjectDoc } from '@oet/tonnage-core';
import { create } from 'zustand';
import {
  getMeta,
  listProjects,
  loadProject,
  openTonnageDb,
  requestPersistence,
  saveProject,
  setMeta,
  type PersistApi,
  type TonnageDb,
} from './db';
import { selectDoc, useProjectStore } from './project';

/** Autosave delay, ms: the first unsaved change is written at most this long after it was made. */
export const AUTOSAVE_DELAY_MS = 300;

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'unavailable';

export interface SessionState {
  boot: 'booting' | 'ready';
  saveStatus: SaveStatus;
  /** ISO time of the last successful save. */
  lastSavedAt: string | undefined;
  /** Why the last project could not be reopened, or why a save failed. */
  loadError: string | undefined;
  saveError: string | undefined;
}

export const useSessionStore = create<SessionState>()(() => ({
  boot: 'booting',
  saveStatus: 'idle',
  lastSavedAt: undefined,
  loadError: undefined,
  saveError: undefined,
}));

export interface SessionOptions {
  openDb?: () => Promise<TonnageDb>;
  storage?: PersistApi | undefined;
  delayMs?: number;
  now?: () => number;
}

export interface Session {
  /** Resolves when the last project (if any) is open. */
  ready: Promise<void>;
  /** Writes any pending change now. */
  flush: () => Promise<void>;
  /** Flushes, stops watching and closes the database. */
  stop: () => Promise<void>;
}

let adoptStored: ((doc: ProjectDoc) => void) | undefined;
let activeFlush: (() => Promise<void>) | undefined;

/** Writes any pending change of the open project now (before another project replaces it). */
export async function flushActiveSession(): Promise<void> {
  await activeFlush?.();
}

/**
 * Opens a document read from this browser's storage without saving it again (ADR-0031: reloading a project
 * another tab saved must not announce a save of its own). Without a running session it just opens.
 */
export function openStoredProject(doc: ProjectDoc): void {
  if (adoptStored) adoptStored(doc);
  else useProjectStore.getState().open(doc);
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function reopenLast(db: TonnageDb): Promise<{ doc?: ProjectDoc; error?: string }> {
  const errors: string[] = [];
  const last = await getMeta(db, 'lastProjectId');
  const projects = await listProjects(db);
  const names = new Map(projects.map((p) => [p.id, p.name]));
  // The last open project first, then the rest most recently updated first.
  const ordered = projects.map((p) => p.id).sort((a, b) => Number(b === last) - Number(a === last));
  for (const id of ordered) {
    const r = await loadProject(db, id);
    if (r.ok) return errors.length ? { doc: r.doc, error: errors.join(' ') } : { doc: r.doc };
    errors.push(`Project "${names.get(id) ?? id}" could not be opened: ${r.message}.`);
  }
  return errors.length ? { error: errors.join(' ') } : {};
}

export function startSession({
  openDb = () => openTonnageDb(),
  storage = typeof navigator !== 'undefined' ? navigator.storage : undefined,
  delayMs = AUTOSAVE_DELAY_MS,
  now = () => Date.now(),
}: SessionOptions = {}): Session {
  const setState = useSessionStore.setState;
  setState({
    boot: 'booting',
    saveStatus: 'idle',
    lastSavedAt: undefined,
    loadError: undefined,
    saveError: undefined,
  });

  let db: TonnageDb | undefined;
  /** The document last written (or read) — not saved again. */
  let saved: ProjectDoc | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();
  let stopped = false;
  let unsubscribe = () => {};

  const write = async () => {
    timer = undefined;
    const doc = selectDoc(useProjectStore.getState());
    if (!db || !doc || doc === saved) {
      if (db && useSessionStore.getState().saveStatus === 'pending') setState({ saveStatus: 'saved' });
      return;
    }
    // Never store a document that would not open again: the next valid edit is saved instead.
    const valid = ProjectDocSchema.safeParse(doc);
    if (!valid.success) {
      const issue = valid.error.issues[0];
      setState({
        saveStatus: 'error',
        saveError: `${issue?.path.map(String).join('.') || '(project)'}: ${issue?.message ?? 'invalid'}`,
      });
      return;
    }
    setState({ saveStatus: 'saving' });
    try {
      const firstOfProject = saved?.id !== doc.id;
      await saveProject(db, doc, { now: now() });
      saved = doc;
      if (firstOfProject) await setMeta(db, 'lastProjectId', doc.id);
      if (!(await getMeta(db, 'persistRequested'))) {
        await setMeta(db, 'persistRequested', true);
        await requestPersistence(storage);
      }
      const pendingAgain = selectDoc(useProjectStore.getState()) !== doc;
      setState({
        saveStatus: pendingAgain ? 'pending' : 'saved',
        lastSavedAt: new Date(now()).toISOString(),
        saveError: undefined,
      });
      if (pendingAgain) schedule();
    } catch (e) {
      setState({ saveStatus: 'error', saveError: errorText(e) });
    }
  };

  const enqueue = () => {
    chain = chain.then(write, write);
    return chain;
  };

  function schedule() {
    if (!db || stopped) return;
    if (useSessionStore.getState().saveStatus !== 'saving') setState({ saveStatus: 'pending' });
    timer ??= setTimeout(() => void enqueue(), delayMs);
  }

  const flush = async () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      await enqueue();
    }
    await chain;
  };

  const onHide = () => {
    if (document.visibilityState === 'hidden') void flush();
  };
  const onPageHide = () => void flush();

  adoptStored = (doc) => {
    saved = doc;
    useProjectStore.getState().open(doc);
  };

  const ready = (async () => {
    try {
      db = await openDb();
    } catch (e) {
      setState({ boot: 'ready', saveStatus: 'unavailable', saveError: errorText(e) });
      return;
    }
    const { doc, error } = await reopenLast(db);
    if (stopped) return;
    if (doc && selectDoc(useProjectStore.getState()) === null) {
      saved = doc;
      useProjectStore.getState().open(doc);
    }
    setState({ boot: 'ready', loadError: error });
    unsubscribe = useProjectStore.subscribe((state, prev) => {
      if (state.history?.present !== prev.history?.present && state.history?.present !== saved) schedule();
    });
    // A project created before the database was ready.
    if (selectDoc(useProjectStore.getState()) !== saved) schedule();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', onPageHide);
      document.addEventListener('visibilitychange', onHide);
    }
  })();

  activeFlush = async () => {
    await ready;
    await flush();
  };

  return {
    ready,
    flush: activeFlush,
    stop: async () => {
      await ready;
      await flush();
      stopped = true;
      adoptStored = undefined;
      activeFlush = undefined;
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onHide);
      }
      db?.close();
      db = undefined;
    },
  };
}
