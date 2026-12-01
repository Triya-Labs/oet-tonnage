// Project files (PRD §21, ADR-0031): what this browser knows about a project's package files. The open
// project's record says when it was last exported or imported (for the "not exported for 7 days" reminder)
// and, on browsers with the File System Access API, which local file it is linked to: every change of a
// linked project is also written there as a `.tonnage.zip`, debounced so a burst of edits is one write.
// Records live in the `meta` store (`projectFile:<id>`, ./db.ts); the engineer profile (package sender) too.
import { ProjectDocSchema, type EngineerProfile, type ProjectDoc } from '@oet/tonnage-core';
import { create } from 'zustand';
import { loadEnvironment } from '../datasets/environment';
import { buildPackageFile } from '../package/actions';
import {
  PROJECT_FILE_SCHEMA_VERSION,
  getMeta,
  getProjectFile,
  listProjects,
  loadProject,
  openTonnageDb,
  putProjectFile,
  saveProject,
  setMeta,
  type ProjectFileRecord,
  type TonnageDb,
} from './db';
import { selectDoc, useProjectStore } from './project';
import { openStoredProject } from './session';

/** PRD §21: "a project has not been exported for X days (default 7)". */
export const EXPORT_REMINDER_DAYS = 7;
/** A linked file is written this long after the last change, ms (it evaluates and zips the whole project). */
export const LINK_WRITE_DELAY_MS = 1500;

const DAY_MS = 86_400_000;

/**
 * The reminder is due when `days` have passed since the latest of: project creation, last export (download
 * or linked-file write), opening from a package, and the last dismissal.
 */
export function exportReminderDue(
  createdAt: string,
  record: ProjectFileRecord | undefined,
  now: number,
  days: number = EXPORT_REMINDER_DAYS,
): boolean {
  const times = [createdAt, record?.lastExportedAt, record?.importedAt, record?.reminderDismissedAt]
    .filter((s): s is string => s !== undefined)
    .map((s) => Date.parse(s))
    .filter((n) => Number.isFinite(n));
  const since = times.length ? Math.max(...times) : now;
  return now - since >= days * DAY_MS;
}

/** The part of `FileSystemFileHandle` used here (permission methods are Chromium's). */
export interface FileHandleLike {
  readonly name: string;
  queryPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  createWritable(): Promise<{ write(data: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void> }>;
}

export type LinkStatus =
  /** The open project has no linked file. */
  | 'none'
  /** Linked, nothing to write. */
  | 'idle'
  | 'pending'
  | 'writing'
  | 'written'
  /** The browser needs a click to allow writing again (after a restart). */
  | 'needs-permission'
  | 'error';

export interface ProjectFilesState {
  projectId: string | null;
  record: ProjectFileRecord | undefined;
  linkStatus: LinkStatus;
  linkError: string | undefined;
  reminderDue: boolean;
  profile: EngineerProfile | undefined;
}

export const useProjectFilesStore = create<ProjectFilesState>()(() => ({
  projectId: null,
  record: undefined,
  linkStatus: 'none',
  linkError: undefined,
  reminderDue: false,
  profile: undefined,
}));

/** Whether this browser can link a project to a local file (Chrome, Edge; not Firefox or Safari). */
export function canLinkFiles(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

export type BuildLinkedPackage = (
  doc: ProjectDoc,
  sender: EngineerProfile,
  now: number,
) => Promise<{ ok: true; bytes: Uint8Array } | { ok: false; message: string }>;

const defaultBuild: BuildLinkedPackage = async (doc, sender, now) => {
  const { env } = await loadEnvironment();
  const r = await buildPackageFile(doc, { kind: 'project', stripCost: false, sender, now }, env);
  if (r.ok) return { ok: true, bytes: r.bytes };
  return {
    ok: false,
    message: r.diagnostics.find((d) => d.severity === 'error')?.message ?? 'export failed',
  };
};

/** Sender stamped on linked-file writes before a profile is set. */
export const UNNAMED_SENDER: EngineerProfile = { name: 'Unnamed engineer' };

export interface ProjectFilesOptions {
  openDb?: () => Promise<TonnageDb>;
  now?: () => number;
  delayMs?: number;
  build?: BuildLinkedPackage;
}

export interface ProjectFiles {
  ready: Promise<void>;
  /** Waits for pending record loads and writes the linked file now if a change is waiting. */
  flush: () => Promise<void>;
  stop: () => Promise<void>;
  recordExport: (projectId: string) => Promise<void>;
  recordImport: (projectId: string) => Promise<void>;
  dismissReminder: () => Promise<void>;
  /** Links the open project to `handle` and writes it at once. */
  link: (handle: FileHandleLike) => Promise<void>;
  unlink: () => Promise<void>;
  /** Asks for write permission again (needs a user gesture) and writes. */
  reconnect: () => Promise<void>;
  saveProfile: (profile: EngineerProfile) => Promise<void>;
  /** Forces a backup of the stored copy of `projectId` (before an import replaces it). */
  backupStoredProject: (projectId: string) => Promise<void>;
  localProjectIds: () => Promise<Set<string>>;
  /** Re-reads the open project from this browser's storage (after another tab saved it). */
  reloadProject: () => Promise<boolean>;
}

/**
 * The live handle objects of this page by project. A stored handle is a structured clone that browsers
 * revive as a working handle; while the page lives the original object is reused.
 */
const liveHandles = new Map<string, FileHandleLike>();

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

let active: ProjectFiles | undefined;

/** The running instance (started once in main.tsx), for the UI. */
export function projectFiles(): ProjectFiles | undefined {
  return active;
}

export function startProjectFiles({
  openDb = () => openTonnageDb(),
  now = () => Date.now(),
  delayMs = LINK_WRITE_DELAY_MS,
  build = defaultBuild,
}: ProjectFilesOptions = {}): ProjectFiles {
  const set = useProjectFilesStore.setState;
  const get = useProjectFilesStore.getState;
  set({
    projectId: null,
    record: undefined,
    linkStatus: 'none',
    linkError: undefined,
    reminderDue: false,
    profile: undefined,
  });

  let db: TonnageDb | undefined;
  let chain: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The document last written to the linked file. */
  let written: ProjectDoc | null = null;
  let stopped = false;
  let unsubscribe = () => {};

  const enqueue = (job: () => Promise<void>) => {
    chain = chain.then(job, job);
    return chain;
  };

  const handleOf = (record: ProjectFileRecord | undefined): FileHandleLike | undefined => {
    if (!record?.link) return undefined;
    return liveHandles.get(record.projectId) ?? (record.link.handle as unknown as FileHandleLike);
  };

  const refreshReminder = () => {
    const doc = selectDoc(useProjectStore.getState());
    const { record, projectId } = get();
    set({
      reminderDue: doc !== null && projectId === doc.id && exportReminderDue(doc.createdAt, record, now()),
    });
  };

  const putRecord = async (record: ProjectFileRecord) => {
    if (db) await putProjectFile(db, record);
    if (get().projectId === record.projectId) set({ record });
    refreshReminder();
  };

  const recordFor = async (projectId: string): Promise<ProjectFileRecord> =>
    (get().projectId === projectId ? get().record : db && (await getProjectFile(db, projectId))) ?? {
      schemaVersion: PROJECT_FILE_SCHEMA_VERSION,
      projectId,
    };

  const permission = async (handle: FileHandleLike): Promise<PermissionState> => {
    try {
      return handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted';
    } catch {
      return 'prompt';
    }
  };

  /** Loads the record of the open project when the project changes. */
  const loadOpen = async () => {
    const doc = selectDoc(useProjectStore.getState());
    const id = doc?.id ?? null;
    if (id === get().projectId) return;
    written = doc;
    if (id === null || !db) {
      set({ projectId: id, record: undefined, linkStatus: 'none', linkError: undefined });
      refreshReminder();
      return;
    }
    const record = await getProjectFile(db, id);
    const handle = handleOf(record);
    const linkStatus: LinkStatus = !handle
      ? 'none'
      : (await permission(handle)) === 'granted'
        ? 'idle'
        : 'needs-permission';
    set({ projectId: id, record, linkStatus, linkError: undefined });
    refreshReminder();
  };

  const write = async () => {
    timer = undefined;
    const doc = selectDoc(useProjectStore.getState());
    const { record, linkStatus } = get();
    const handle = handleOf(record);
    if (!doc || !record || !handle || record.projectId !== doc.id || doc === written) {
      if (linkStatus === 'pending') set({ linkStatus: handle ? 'written' : 'none' });
      return;
    }
    if (!ProjectDocSchema.safeParse(doc).success) return; // the next valid edit is written instead
    if ((await permission(handle)) !== 'granted') {
      set({ linkStatus: 'needs-permission' });
      return;
    }
    set({ linkStatus: 'writing' });
    try {
      const at = now();
      const built = await build(doc, get().profile ?? UNNAMED_SENDER, at);
      if (!built.ok) throw new Error(built.message);
      const w = await handle.createWritable();
      // The kernel's zip bytes are backed by a plain ArrayBuffer (never shared memory).
      await w.write(built.bytes as Uint8Array<ArrayBuffer>);
      await w.close();
      written = doc;
      const iso = new Date(at).toISOString();
      const fresh = await recordFor(doc.id);
      await putRecord({
        ...fresh,
        lastExportedAt: iso,
        link: fresh.link && { ...fresh.link, lastWrittenAt: iso },
      });
      set({ linkStatus: 'written', linkError: undefined });
    } catch (e) {
      set({ linkStatus: 'error', linkError: errorText(e) });
    }
  };

  const schedule = () => {
    if (stopped || !handleOf(get().record) || get().linkStatus === 'needs-permission') return;
    set({ linkStatus: 'pending' });
    timer ??= setTimeout(() => void enqueue(write), delayMs);
  };

  const flushWrite = async () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      await enqueue(write);
    }
    await chain;
  };

  const onPageHide = () => void flushWrite();

  const ready = (async () => {
    try {
      db = await openDb();
    } catch {
      return; // ./session.ts reports storage that is unavailable
    }
    set({ profile: await getMeta(db, 'profile') });
    await loadOpen();
    unsubscribe = useProjectStore.subscribe((s, prev) => {
      const doc = s.history?.present ?? null;
      if (doc === (prev.history?.present ?? null)) return;
      if ((doc?.id ?? null) !== get().projectId) void enqueue(loadOpen);
      else {
        refreshReminder();
        schedule();
      }
    });
    if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide);
  })();

  const withReady =
    <A extends unknown[]>(fn: (...a: A) => Promise<void>) =>
    async (...a: A) => {
      await ready;
      await enqueue(() => fn(...a));
    };

  const api: ProjectFiles = {
    ready,
    flush: async () => {
      await ready;
      await chain;
      await flushWrite();
    },
    stop: async () => {
      await ready;
      await flushWrite();
      stopped = true;
      unsubscribe();
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', onPageHide);
      db?.close();
      db = undefined;
      if (active === api) active = undefined;
    },
    recordExport: withReady(async (projectId: string) => {
      await putRecord({ ...(await recordFor(projectId)), lastExportedAt: new Date(now()).toISOString() });
    }),
    recordImport: withReady(async (projectId: string) => {
      await putRecord({ ...(await recordFor(projectId)), importedAt: new Date(now()).toISOString() });
    }),
    dismissReminder: withReady(async () => {
      const id = get().projectId;
      if (id === null) return;
      await putRecord({ ...(await recordFor(id)), reminderDismissedAt: new Date(now()).toISOString() });
    }),
    link: withReady(async (handle: FileHandleLike) => {
      const doc = selectDoc(useProjectStore.getState());
      if (!doc) return;
      liveHandles.set(doc.id, handle);
      await putRecord({
        ...(await recordFor(doc.id)),
        link: {
          handle: handle as unknown as FileSystemFileHandle,
          fileName: handle.name,
          linkedAt: new Date(now()).toISOString(),
        },
      });
      written = null;
      await write();
    }),
    unlink: withReady(async () => {
      const id = get().projectId;
      if (id === null) return;
      liveHandles.delete(id);
      const { link: _dropped, ...rest } = await recordFor(id);
      await putRecord(rest);
      set({ linkStatus: 'none', linkError: undefined });
    }),
    reconnect: async () => {
      // Ask before queueing: the permission prompt needs the click's user activation.
      const handle = handleOf(get().record);
      if (!handle) return;
      let state: PermissionState;
      try {
        state = handle.requestPermission ? await handle.requestPermission({ mode: 'readwrite' }) : 'granted';
      } catch (e) {
        set({ linkStatus: 'error', linkError: errorText(e) });
        return;
      }
      if (state !== 'granted') {
        set({ linkStatus: 'needs-permission' });
        return;
      }
      set({ linkStatus: 'pending' });
      written = null;
      await ready;
      await enqueue(write);
    },
    saveProfile: withReady(async (profile: EngineerProfile) => {
      if (db) await setMeta(db, 'profile', profile);
      set({ profile });
    }),
    backupStoredProject: withReady(async (projectId: string) => {
      if (!db) return;
      const r = await loadProject(db, projectId);
      if (r.ok) await saveProject(db, r.doc, { now: now(), forceBackup: true });
    }),
    localProjectIds: async () => {
      await ready;
      return new Set(db ? (await listProjects(db)).map((p) => p.id) : []);
    },
    reloadProject: async () => {
      await ready;
      const id = get().projectId;
      if (!db || id === null) return false;
      const r = await loadProject(db, id);
      if (!r.ok) return false;
      openStoredProject(r.doc);
      return true;
    },
  };
  active = api;
  return api;
}
