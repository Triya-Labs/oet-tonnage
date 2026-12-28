// Persistence session (PRD §21, ADR-0028): opens IndexedDB, reopens the last project, and autosaves every
// change of the open project. Saves are serialised and coalesced: the first unsaved change starts a
// `delayMs` timer, and when it fires the newest document is written, so a burst of keystrokes is one write
// and no change waits longer than `delayMs`. Leaving the page (`pagehide`, a hidden tab) writes the newest document
// at once and in one committed step, because the browser does not wait for a longer save.
import { ProjectDocSchema, type ProjectDoc } from '@oet/tonnage-core';
import { create } from 'zustand';
import {
  clearAllData,
  deleteProject,
  getMeta,
  listProjects,
  loadProject,
  openTonnageDb,
  requestPersistence,
  saveProject,
  saveProjectOnLeave,
  setMeta,
  type PersistApi,
  type ProjectSummary,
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

/** What the Home screen and the danger zone do with the stored projects (set while a session runs). */
interface StorageApi {
  list: () => Promise<ProjectSummary[]>;
  open: (id: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  remove: (id: string) => Promise<void>;
  erase: () => Promise<void>;
  /** The stored projects as they are on disk (any schema version), without the open one. */
  others: () => Promise<Record<string, unknown>[]>;
}
let storageApi: StorageApi | undefined;

/** Stored projects, newest first; empty when storage is unavailable. */
export async function listStoredProjects(): Promise<ProjectSummary[]> {
  return (await storageApi?.list()) ?? [];
}

/** Writes the open project, then opens the stored project `id` (Home → project). */
export async function openStoredProjectById(
  id: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  return storageApi
    ? storageApi.open(id)
    : { ok: false, message: 'Storage is not available in this browser.' };
}

/** Deletes a stored project and its backups; closes it first when it is the open one. */
export async function deleteStoredProject(id: string): Promise<void> {
  await storageApi?.remove(id);
}

/** The other projects of this browser as stored, to look something up in them before it is deleted for all. */
export async function otherStoredProjects(): Promise<Record<string, unknown>[]> {
  return (await storageApi?.others()) ?? [];
}

/** Danger zone: closes the open project and empties the database (projects, backups, profile, file records). */
export async function eraseAllData(): Promise<void> {
  await storageApi?.erase();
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

  /** The document written by the last `leave`, so `pagehide` and the hidden tab after it write it once. */
  let left: ProjectDoc | undefined;
  // The timer stays: a page that comes back does its ordinary save (backup, status) as if it had not been away.
  const leave = () => {
    const doc = selectDoc(useProjectStore.getState());
    if (!db || !doc || doc === saved || doc === left || !ProjectDocSchema.safeParse(doc).success) return;
    left = doc;
    saveProjectOnLeave(db, doc).catch((e: unknown) => {
      left = undefined;
      setState({ saveStatus: 'error', saveError: errorText(e) });
    });
  };
  const onHide = () => {
    if (document.visibilityState === 'hidden') leave();
  };
  const onPageHide = () => leave();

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

  storageApi = {
    list: async () => (db ? listProjects(db) : []),
    others: async () => {
      const open = selectDoc(useProjectStore.getState())?.id;
      return ((await db?.getAll('projects')) ?? []).filter((p) => p.id !== open);
    },
    open: async (id) => {
      if (!db) return { ok: false, message: 'Storage is not available in this browser.' };
      await flush();
      const r = await loadProject(db, id);
      if (!r.ok) return { ok: false, message: r.message };
      saved = r.doc;
      useProjectStore.getState().open(r.doc);
      await setMeta(db, 'lastProjectId', r.doc.id);
      return { ok: true };
    },
    remove: async (id) => {
      if (!db) return;
      await flush();
      if (selectDoc(useProjectStore.getState())?.id === id) {
        useProjectStore.getState().close();
        saved = null;
      }
      await deleteProject(db, id);
      if ((await getMeta(db, 'lastProjectId')) === id) await db.delete('meta', 'lastProjectId');
    },
    erase: async () => {
      if (!db) return;
      // Nothing may be saved again after the wipe: close the project and drop the pending write first.
      useProjectStore.getState().close();
      saved = null;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      await chain;
      await clearAllData(db);
      setState({ saveStatus: 'idle', lastSavedAt: undefined, saveError: undefined });
    },
  };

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
      storageApi = undefined;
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
