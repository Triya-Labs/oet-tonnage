// IndexedDB working copy (PRD §21, ARCHITECTURE §4, ADR-0028). Project documents are stored as they are
// (a `ProjectDoc` carries its own `schemaVersion`) and every read goes through the kernel's `migrate()`, so an
// older document opens and a broken one is refused with a reason instead of crashing the app. Rolling
// backups keep the last `BACKUPS_KEPT` copies per project, at most one per `BACKUP_INTERVAL_MS`.
import { migrate, type EngineerProfile, type ProjectDoc } from '@oet/tonnage-core';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export const DB_NAME = 'tonnage';
/** IndexedDB layout version (object stores and indexes); bump with an upgrade step. */
export const DB_VERSION = 1;
/** Shape version of backup and meta records (project documents carry the kernel schema version). */
export const BACKUP_SCHEMA_VERSION = 1;
export const META_SCHEMA_VERSION = 1;

/** Backups kept per project (PRD §21 "last N saves"). */
export const BACKUPS_KEPT = 20;
/** A save becomes a backup when the project's newest backup is at least this old, ms. */
export const BACKUP_INTERVAL_MS = 5 * 60_000;

export interface BackupRecord {
  id?: number;
  schemaVersion: number;
  projectId: string;
  /** ISO date-time of the save. */
  savedAt: string;
  /** The stored project, as saved (migrated on load). */
  doc: unknown;
}

export interface MetaValues {
  /** The project open when the app last ran. */
  lastProjectId: string;
  /** `navigator.storage.persist()` has been asked for (PRD §21: when the first project is created). */
  persistRequested: boolean;
  /** The local engineer profile: "prepared by" and package sender (PRD §17–18). */
  profile: EngineerProfile;
}
export type MetaKey = keyof MetaValues;

interface MetaRecord {
  key: string;
  schemaVersion: number;
  value: unknown;
}

interface TonnageSchema extends DBSchema {
  /** Project documents by id; stored raw so a document from a newer schema is never rewritten. */
  projects: { key: string; value: { id: string } & Record<string, unknown> };
  backups: {
    key: number;
    value: BackupRecord;
    indexes: { 'by-project': [string, string] };
  };
  meta: { key: string; value: MetaRecord };
}

export type TonnageDb = IDBPDatabase<TonnageSchema>;

export function openTonnageDb(name: string = DB_NAME): Promise<TonnageDb> {
  return openDB<TonnageSchema>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('projects', { keyPath: 'id' });
        const backups = db.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
        backups.createIndex('by-project', ['projectId', 'savedAt']);
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    },
  });
}

const projectRange = (projectId: string) => IDBKeyRange.bound([projectId, ''], [projectId, '￿']);

export interface SaveOptions {
  /** Clock, ms since the epoch. */
  now: number;
  /** Back up regardless of the interval (before a restore, an import over the project, a wipe). */
  forceBackup?: boolean | undefined;
}

/**
 * Writes a document in a transaction of its own, committed in this call. The browser finishes a committed transaction
 * after the page is gone; one that still waits for a callback of the page is dropped, and the edit with it.
 */
async function putProject(db: TonnageDb, doc: ProjectDoc): Promise<void> {
  const tx = db.transaction('projects', 'readwrite');
  const put = tx.store.put(doc as unknown as TonnageSchema['projects']['value']);
  tx.commit();
  await Promise.all([put, tx.done]);
}

/** Writes the project, then, when due, a backup of it. */
export async function saveProject(
  db: TonnageDb,
  doc: ProjectDoc,
  { now, forceBackup = false }: SaveOptions,
): Promise<{ backedUp: boolean }> {
  await putProject(db, doc);
  const tx = db.transaction('backups', 'readwrite');
  const index = tx.store.index('by-project');
  const newest = await index.openCursor(projectRange(doc.id), 'prev');
  const due = forceBackup || newest === null || now - Date.parse(newest.value.savedAt) >= BACKUP_INTERVAL_MS;
  if (due) {
    await tx.store.add({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      projectId: doc.id,
      savedAt: new Date(now).toISOString(),
      doc,
    });
    // Prune: walk newest → oldest and delete past the limit.
    let cursor = await index.openCursor(projectRange(doc.id), 'prev');
    let seen = 0;
    while (cursor) {
      if (++seen > BACKUPS_KEPT) await cursor.delete();
      cursor = await cursor.continue();
    }
  }
  await tx.done;
  return { backedUp: due };
}

/**
 * Writes a document while the page is being left (closed, reloaded, hidden). The document also becomes the last open
 * project, so one that was never saved before opens again. No backup is kept: the next ordinary save looks after it.
 */
export async function saveProjectOnLeave(db: TonnageDb, doc: ProjectDoc): Promise<void> {
  // Two transactions, both started in this call: neither may wait for the other's store.
  await Promise.all([putProject(db, doc), setMeta(db, 'lastProjectId', doc.id)]);
}

/** Stores a document exactly as given (tests and importers of raw files; no validation). */
export async function putRawProject(
  db: TonnageDb,
  raw: { id: string } & Record<string, unknown>,
): Promise<void> {
  await db.put('projects', raw);
}

export type LoadResult =
  | { ok: true; doc: ProjectDoc; migratedFrom: number | undefined }
  | {
      ok: false;
      code:
        | 'not-found'
        | 'not-an-object'
        | 'bad-schema-version'
        | 'newer-version'
        | 'no-migration-path'
        | 'migration-failed'
        | 'invalid';
      message: string;
    };

function fromStored(raw: unknown): LoadResult {
  const m = migrate(raw);
  if (!m.ok) {
    const detail = m.error.issues?.length
      ? ` (${m.error.issues
          .slice(0, 3)
          .map((i) => `${i.path || '(root)'}: ${i.message}`)
          .join('; ')})`
      : '';
    return { ok: false, code: m.error.code, message: `${m.error.message}${detail}` };
  }
  return { ok: true, doc: m.doc, migratedFrom: m.applied.length > 0 ? m.fromVersion : undefined };
}

/** Reads a project through `migrate()` (DATA-MODEL §8). The stored copy is not rewritten until the next save. */
export async function loadProject(db: TonnageDb, id: string): Promise<LoadResult> {
  const raw = await db.get('projects', id);
  if (raw === undefined)
    return { ok: false, code: 'not-found', message: `No project ${id} in this browser.` };
  return fromStored(raw);
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  equipmentCount: number;
}

/** Every stored project, most recently updated first. Unreadable records are listed by id. */
export async function listProjects(db: TonnageDb): Promise<ProjectSummary[]> {
  const all = await db.getAll('projects');
  return all
    .map((p) => ({
      id: p.id,
      name: typeof p['name'] === 'string' ? p['name'] : p.id,
      updatedAt: typeof p['updatedAt'] === 'string' ? p['updatedAt'] : '',
      equipmentCount: Array.isArray(p['equipment']) ? p['equipment'].length : 0,
    }))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

export async function deleteProject(db: TonnageDb, id: string): Promise<void> {
  const tx = db.transaction(['projects', 'backups', 'meta'], 'readwrite');
  await tx.objectStore('projects').delete(id);
  await tx.objectStore('meta').delete(projectFileKey(id));
  let cursor = await tx.objectStore('backups').index('by-project').openCursor(projectRange(id));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

/** Empties every store: projects, backups and meta (profile, file records). The danger zone's "wipe all data". */
export async function clearAllData(db: TonnageDb): Promise<void> {
  const tx = db.transaction(['projects', 'backups', 'meta'], 'readwrite');
  await Promise.all([
    tx.objectStore('projects').clear(),
    tx.objectStore('backups').clear(),
    tx.objectStore('meta').clear(),
  ]);
  await tx.done;
}

export interface BackupSummary {
  id: number;
  projectId: string;
  savedAt: string;
  name: string;
}

/** A project's backups, newest first. */
export async function listBackups(db: TonnageDb, projectId: string): Promise<BackupSummary[]> {
  const records = await db.getAllFromIndex('backups', 'by-project', projectRange(projectId));
  return records.reverse().map((r) => {
    const doc = r.doc as { name?: unknown } | null;
    return {
      id: r.id!,
      projectId: r.projectId,
      savedAt: r.savedAt,
      name: typeof doc?.name === 'string' ? doc.name : r.projectId,
    };
  });
}

export async function loadBackup(db: TonnageDb, backupId: number): Promise<LoadResult> {
  const r = await db.get('backups', backupId);
  if (r === undefined) return { ok: false, code: 'not-found', message: `No backup ${backupId}.` };
  return fromStored(r.doc);
}

export async function getMeta<K extends MetaKey>(db: TonnageDb, key: K): Promise<MetaValues[K] | undefined> {
  const r = await db.get('meta', key);
  return r?.value as MetaValues[K] | undefined;
}

export async function setMeta<K extends MetaKey>(db: TonnageDb, key: K, value: MetaValues[K]): Promise<void> {
  // Committed at once, for the same reason as `putProject`.
  const tx = db.transaction('meta', 'readwrite');
  const put = tx.store.put({ key, schemaVersion: META_SCHEMA_VERSION, value });
  tx.commit();
  await Promise.all([put, tx.done]);
}

/** Per-project file state (ADR-0031), kept in the `meta` store under `projectFile:<projectId>`. */
export interface ProjectFileRecord {
  schemaVersion: number;
  projectId: string;
  /** ISO time of the last package written for this project (download or linked file). */
  lastExportedAt?: string | undefined;
  /** ISO time the project was opened from a package. */
  importedAt?: string | undefined;
  /** ISO time the export reminder was last dismissed. */
  reminderDismissedAt?: string | undefined;
  /** The linked local file (File System Access API). The handle is structured-cloneable. */
  link?:
    | {
        handle: FileSystemFileHandle;
        fileName: string;
        linkedAt: string;
        lastWrittenAt?: string | undefined;
      }
    | undefined;
}
export const PROJECT_FILE_SCHEMA_VERSION = 1;
const projectFileKey = (projectId: string) => `projectFile:${projectId}`;

export async function getProjectFile(
  db: TonnageDb,
  projectId: string,
): Promise<ProjectFileRecord | undefined> {
  const r = await db.get('meta', projectFileKey(projectId));
  return r?.value as ProjectFileRecord | undefined;
}

export async function putProjectFile(db: TonnageDb, record: ProjectFileRecord): Promise<void> {
  await db.put('meta', {
    key: projectFileKey(record.projectId),
    schemaVersion: META_SCHEMA_VERSION,
    value: record,
  });
}

/**
 * User-library records (ADR-0049) live in the `meta` store under `library:<kind>:<identity>`: a prefix range
 * gives per-record reads and writes without an IndexedDB version bump (a bump blocks while another tab holds
 * the old version open). Values are stored as given and validated on read by the library service.
 */
export type LibraryKind = 'part' | 'spec' | 'override' | 'sizes' | 'starting';
export const LIBRARY_RECORD_SCHEMA_VERSION = 1;
export const LIBRARY_KEY_PREFIX = 'library:';

export interface LibraryRecord {
  key: string;
  schemaVersion: number;
  kind: LibraryKind;
  /** ISO date-time of the last write. */
  savedAt: string;
  /** The stored item (a `Part`, `MaterialSpec`, `DatasetOverride`, `SizeTable` or `StartingValues`), validated on read. */
  item: unknown;
}

/** `library:part:<id>@<version>`, `library:spec:<id>`, `library:override:<id>`, `library:sizes:<table>`, `library:starting:project`. */
export function libraryKey(kind: LibraryKind, identity: string): string {
  return `${LIBRARY_KEY_PREFIX}${kind}:${identity}`;
}

const libraryRange = () => IDBKeyRange.bound(LIBRARY_KEY_PREFIX, `${LIBRARY_KEY_PREFIX}\uffff`);

/** Every library record, in key order. */
export async function listLibraryRecords(db: TonnageDb): Promise<LibraryRecord[]> {
  const rows = await db.getAll('meta', libraryRange());
  return rows.map((r) => r.value as LibraryRecord);
}

/** Writes several records and deletes several keys in one transaction. */
export async function writeLibraryRecords(
  db: TonnageDb,
  put: readonly LibraryRecord[],
  remove: readonly string[] = [],
): Promise<void> {
  const tx = db.transaction('meta', 'readwrite');
  for (const key of remove) await tx.store.delete(key);
  for (const record of put)
    await tx.store.put({ key: record.key, schemaVersion: META_SCHEMA_VERSION, value: record });
  await tx.done;
}

/** Danger zone "reset library": deletes every library record, nothing else. */
export async function clearLibrary(db: TonnageDb): Promise<void> {
  await db.delete('meta', libraryRange());
}

/**
 * User equipment templates (ADR-0095) live in the `meta` store under `template:<id>`, one record per template, the
 * same prefix-range pattern as the library and packs (no IndexedDB version bump). Validated on read by the service.
 */
export const TEMPLATE_RECORD_SCHEMA_VERSION = 1;
export const TEMPLATE_KEY_PREFIX = 'template:';

export interface TemplateRecord {
  key: string;
  schemaVersion: number;
  /** The stored `UserTemplate`, validated on read. */
  template: unknown;
}

export function templateKey(id: string): string {
  return `${TEMPLATE_KEY_PREFIX}${id}`;
}

const templateRange = () => IDBKeyRange.bound(TEMPLATE_KEY_PREFIX, `${TEMPLATE_KEY_PREFIX}\uffff`);

export async function listTemplateRecords(db: TonnageDb): Promise<TemplateRecord[]> {
  const rows = await db.getAll('meta', templateRange());
  return rows.map((r) => r.value as TemplateRecord);
}

export async function writeTemplateRecords(
  db: TonnageDb,
  put: readonly TemplateRecord[],
  remove: readonly string[] = [],
): Promise<void> {
  const tx = db.transaction('meta', 'readwrite');
  for (const key of remove) await tx.store.delete(key);
  for (const record of put)
    await tx.store.put({ key: record.key, schemaVersion: META_SCHEMA_VERSION, value: record });
  await tx.done;
}

/**
 * Installed standard packs (ADR-0053) live in the `meta` store under `pack:<id>`, one installed version per pack
 * id (the kernel picks an installed pack by id, KERNEL §16.1). Same prefix-range pattern as the library records;
 * values are validated on read (`loadPack`) by the pack service.
 */
export const PACK_RECORD_SCHEMA_VERSION = 1;
export const PACK_KEY_PREFIX = 'pack:';

export interface PackRecord {
  key: string;
  schemaVersion: number;
  /** ISO date-time of the install. */
  savedAt: string;
  /** Where it came from: the file name(s) or the package it travelled in. */
  source: string;
  /** The stored `Pack`, validated on read. */
  pack: unknown;
}

/** `pack:<id>`. */
export function packKey(id: string): string {
  return `${PACK_KEY_PREFIX}${id}`;
}

const packRange = () => IDBKeyRange.bound(PACK_KEY_PREFIX, `${PACK_KEY_PREFIX}\uffff`);

/** Every installed-pack record, in key order. */
export async function listPackRecords(db: TonnageDb): Promise<PackRecord[]> {
  const rows = await db.getAll('meta', packRange());
  return rows.map((r) => r.value as PackRecord);
}

/** Writes several pack records and deletes several keys in one transaction. */
export async function writePackRecords(
  db: TonnageDb,
  put: readonly PackRecord[],
  remove: readonly string[] = [],
): Promise<void> {
  const tx = db.transaction('meta', 'readwrite');
  for (const key of remove) await tx.store.delete(key);
  for (const record of put)
    await tx.store.put({ key: record.key, schemaVersion: META_SCHEMA_VERSION, value: record });
  await tx.done;
}

/** The two `StorageManager` methods used, so tests can pass a stand-in. */
export interface PersistApi {
  persisted: () => Promise<boolean>;
  persist: () => Promise<boolean>;
}

/**
 * Asks the browser not to evict this origin's storage (PRD §21: when the first project is created).
 * Browsers may grant silently, prompt, or refuse; the answer is only informative.
 */
export async function requestPersistence(
  storage: PersistApi | undefined,
): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!storage || typeof storage.persist !== 'function') return 'unsupported';
  try {
    if (await storage.persisted()) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}
