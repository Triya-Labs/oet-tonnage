import { IDBFactory } from 'fake-indexeddb';
import { CURRENT_SCHEMA_VERSION, type ProjectDoc } from '@oet/tonnage-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import v1Project from '../../../../reference-cases/fixtures/schema/v1/project.json';
import {
  BACKUP_INTERVAL_MS,
  BACKUPS_KEPT,
  META_SCHEMA_VERSION,
  deleteProject,
  getMeta,
  listBackups,
  listProjects,
  loadBackup,
  loadProject,
  openTonnageDb,
  putRawProject,
  requestPersistence,
  saveProject,
  setMeta,
  type TonnageDb,
} from './db';
import { createProject } from './defaults';

function ids() {
  let n = 0;
  return () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
}
const T0 = Date.parse('2026-12-01T10:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

let db: TonnageDb;
let newId: () => string;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db = await openTonnageDb();
  newId = ids();
});
afterEach(() => db.close());

function project(name: string, at = T0): ProjectDoc {
  return createProject({ newId, now: iso(at), name });
}

describe('projects store', () => {
  it('saves and loads a project unchanged', async () => {
    const doc = project('Alpha');
    await saveProject(db, doc, { now: T0 });
    const loaded = await loadProject(db, doc.id);
    expect(loaded).toEqual({ ok: true, doc, migratedFrom: undefined });
  });

  it('reports a project that is not there', async () => {
    expect(await loadProject(db, newId())).toEqual({
      ok: false,
      code: 'not-found',
      message: expect.any(String),
    });
  });

  it('migrates an older stored document on read (DATA-MODEL §8)', async () => {
    expect(v1Project.schemaVersion).toBe(1);
    await putRawProject(db, v1Project);
    const loaded = await loadProject(db, v1Project.id);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.doc.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.migratedFrom).toBe(1);
  });

  it('refuses a stored document that does not validate, with the migrate() error', async () => {
    const id = newId();
    await putRawProject(db, { schemaVersion: CURRENT_SCHEMA_VERSION, id, name: 'broken' });
    const loaded = await loadProject(db, id);
    expect(loaded).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('lists projects most recently updated first, with a summary only', async () => {
    const a = project('Alpha', T0);
    const b = project('Bravo', T0 + 60_000);
    await saveProject(db, a, { now: T0 });
    await saveProject(db, b, { now: T0 + 60_000 });
    expect(await listProjects(db)).toEqual([
      { id: b.id, name: 'Bravo', updatedAt: b.updatedAt, equipmentCount: 0 },
      { id: a.id, name: 'Alpha', updatedAt: a.updatedAt, equipmentCount: 0 },
    ]);
  });

  it('deletes a project with its backups', async () => {
    const a = project('Alpha');
    await saveProject(db, a, { now: T0 });
    await deleteProject(db, a.id);
    expect(await listProjects(db)).toEqual([]);
    expect(await listBackups(db, a.id)).toEqual([]);
  });
});

describe('rolling backups (PRD §21)', () => {
  it('backs up the first save of a project', async () => {
    const a = project('Alpha');
    expect(await saveProject(db, a, { now: T0 })).toEqual({ backedUp: true });
    const backups = await listBackups(db, a.id);
    expect(backups).toEqual([{ id: expect.any(Number), projectId: a.id, savedAt: iso(T0), name: 'Alpha' }]);
  });

  it(`backs up again only once ${BACKUP_INTERVAL_MS / 60_000} min have passed since the last backup`, async () => {
    const a = project('Alpha');
    await saveProject(db, a, { now: T0 });
    // 1 ms short of the interval: saved, not backed up.
    expect(await saveProject(db, { ...a, name: 'A2' }, { now: T0 + BACKUP_INTERVAL_MS - 1 })).toEqual({
      backedUp: false,
    });
    // At the interval: backed up.
    expect(await saveProject(db, { ...a, name: 'A3' }, { now: T0 + BACKUP_INTERVAL_MS })).toEqual({
      backedUp: true,
    });
    const names = (await listBackups(db, a.id)).map((b) => b.name);
    expect(names).toEqual(['A3', 'Alpha']); // newest first
  });

  it('forces a backup when asked (before a restore or a destructive action)', async () => {
    const a = project('Alpha');
    await saveProject(db, a, { now: T0 });
    expect(await saveProject(db, a, { now: T0 + 1, forceBackup: true })).toEqual({ backedUp: true });
    expect(await listBackups(db, a.id)).toHaveLength(2);
  });

  it(`keeps the newest ${BACKUPS_KEPT} backups per project, other projects untouched`, async () => {
    const a = project('Alpha');
    const b = project('Bravo');
    await saveProject(db, b, { now: T0 });
    for (let i = 0; i < BACKUPS_KEPT + 3; i++) {
      await saveProject(db, { ...a, name: `A${i}` }, { now: T0 + i * BACKUP_INTERVAL_MS });
    }
    const kept = await listBackups(db, a.id);
    expect(kept).toHaveLength(BACKUPS_KEPT);
    // Saves 0…22 → backups A0…A22; the 3 oldest (A0, A1, A2) were pruned.
    expect(kept[0]!.name).toBe(`A${BACKUPS_KEPT + 2}`);
    expect(kept.at(-1)!.name).toBe('A3');
    expect(await listBackups(db, b.id)).toHaveLength(1);
  });

  it('loads a backup through migrate()', async () => {
    const a = project('Alpha');
    await saveProject(db, a, { now: T0 });
    const [backup] = await listBackups(db, a.id);
    expect(await loadBackup(db, backup!.id)).toEqual({ ok: true, doc: a, migratedFrom: undefined });
  });
});

describe('meta store', () => {
  it('stores small app values with a schema version', async () => {
    expect(await getMeta(db, 'lastProjectId')).toBeUndefined();
    await setMeta(db, 'lastProjectId', 'abc');
    expect(await getMeta(db, 'lastProjectId')).toBe('abc');
    const raw = (await db.get('meta', 'lastProjectId')) as unknown;
    expect(raw).toEqual({ key: 'lastProjectId', schemaVersion: META_SCHEMA_VERSION, value: 'abc' });
  });
});

describe('requestPersistence', () => {
  it('asks once and reports the answer', async () => {
    let asked = 0;
    const storage = {
      persisted: async () => false,
      persist: async () => {
        asked++;
        return true;
      },
    };
    expect(await requestPersistence(storage)).toBe('granted');
    expect(asked).toBe(1);
  });

  it('does not ask again when storage is already persistent', async () => {
    let asked = 0;
    const storage = {
      persisted: async () => true,
      persist: async () => {
        asked++;
        return true;
      },
    };
    expect(await requestPersistence(storage)).toBe('granted');
    expect(asked).toBe(0);
  });

  it('reports a refusal and a browser without the API', async () => {
    expect(await requestPersistence({ persisted: async () => false, persist: async () => false })).toBe(
      'denied',
    );
    expect(await requestPersistence(undefined)).toBe('unsupported');
  });
});
