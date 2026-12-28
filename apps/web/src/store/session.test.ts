import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getMeta, listBackups, listProjects, loadProject, openTonnageDb, putRawProject, setMeta } from './db';
import { configureProjectStore, selectDoc, useProjectStore } from './project';
import {
  deleteStoredProject,
  eraseAllData,
  listStoredProjects,
  openStoredProject,
  openStoredProjectById,
  startSession,
  useSessionStore,
  type Session,
} from './session';

let clock: number;
let session: Session | undefined;
let persistCalls: number;
const storage = {
  persisted: async () => false,
  persist: async () => {
    persistCalls++;
    return true;
  },
};
const p = () => useProjectStore.getState();

async function boot(opts: Partial<Parameters<typeof startSession>[0]> = {}) {
  session = startSession({ delayMs: 0, storage, now: () => clock, ...opts });
  await session.ready;
  return session;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  clock = Date.parse('2026-12-01T10:00:00Z');
  persistCalls = 0;
  let n = 0;
  configureProjectStore({
    now: () => clock,
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  p().close();
});
afterEach(async () => {
  await session?.stop();
  session = undefined;
});

describe('session: boot, autosave, reopen (PRD §21)', () => {
  it('boots with no project when the browser has none', async () => {
    await boot();
    expect(useSessionStore.getState().boot).toBe('ready');
    expect(selectDoc(p())).toBeNull();
    expect(useSessionStore.getState().saveStatus).toBe('idle');
  });

  it('saves a new project, remembers it as the last project and asks for persistent storage once', async () => {
    const s = await boot();
    const doc = p().newProject('Alpha');
    await s.flush();
    const db = await openTonnageDb();
    expect(await loadProject(db, doc.id)).toMatchObject({ ok: true, doc });
    expect(await getMeta(db, 'lastProjectId')).toBe(doc.id);
    expect(await getMeta(db, 'persistRequested')).toBe(true);
    expect(persistCalls).toBe(1);
    p().newProject('Bravo');
    await s.flush();
    expect(persistCalls).toBe(1);
    expect(useSessionStore.getState().saveStatus).toBe('saved');
    db.close();
  });

  it('autosaves every edit and reopens the last project with its edits after a reload', async () => {
    const s = await boot();
    p().newProject('Alpha');
    const id = p().addEquipment();
    clock += 2000;
    p().updateEquipment(id, { tag: 'V-101' });
    await s.flush();
    await s.stop();
    p().close();

    await boot();
    const doc = selectDoc(p());
    expect(doc?.name).toBe('Alpha');
    expect(doc?.equipment.map((e) => e.tag)).toEqual(['V-101']);
    expect(p().selectedEquipmentId).toBe(id);
    // Opening a stored project does not rewrite it.
    expect(useSessionStore.getState().saveStatus).toBe('idle');
  });

  it('an undo is saved like any other change', async () => {
    const s = await boot();
    p().newProject('Alpha');
    p().addEquipment();
    await s.flush();
    p().undo();
    await s.flush();
    const db = await openTonnageDb();
    const [summary] = await listProjects(db);
    expect(summary!.equipmentCount).toBe(0);
    db.close();
  });

  it('takes a backup on the first save', async () => {
    const s = await boot();
    const doc = p().newProject('Alpha');
    await s.flush();
    const db = await openTonnageDb();
    expect(await listBackups(db, doc.id)).toHaveLength(1);
    db.close();
  });

  it('falls back to the most recent readable project when the last one cannot be read, and says so', async () => {
    const db = await openTonnageDb();
    const s = await boot();
    const good = p().newProject('Good');
    await s.flush();
    await s.stop();
    p().close();
    const badId = '0190a1b2-0000-7000-8000-00000000bad0';
    await putRawProject(db, {
      schemaVersion: 2,
      id: badId,
      name: 'Broken',
      updatedAt: '2027-01-01T00:00:00Z',
    });
    const { setMeta } = await import('./db');
    await setMeta(db, 'lastProjectId', badId);
    db.close();

    await boot();
    expect(selectDoc(p())?.id).toBe(good.id);
    expect(useSessionStore.getState().loadError).toMatch(/Broken/);
  });

  it('refuses to store a document that would not validate, and saves the next valid one', async () => {
    const s = await boot();
    const doc = p().newProject('Alpha');
    await s.flush();
    const id = p().addEquipment();
    p().updateEquipment(id, { qty: 0 }); // qty must be ≥ 1
    await s.flush();
    expect(useSessionStore.getState().saveStatus).toBe('error');
    expect(useSessionStore.getState().saveError).toMatch(/equipment\.0\.qty/);
    const db = await openTonnageDb();
    expect((await listProjects(db))[0]!.equipmentCount).toBe(0);
    clock += 5000;
    p().updateEquipment(id, { qty: 2 });
    await s.flush();
    expect(useSessionStore.getState().saveStatus).toBe('saved');
    const loaded = await loadProject(db, doc.id);
    expect(loaded.ok && loaded.doc.equipment[0]!.qty).toBe(2);
    db.close();
  });

  it('keeps working in memory when IndexedDB cannot be opened', async () => {
    const s = await boot({
      openDb: () => Promise.reject(new Error('blocked by policy')),
    });
    expect(useSessionStore.getState().saveStatus).toBe('unavailable');
    p().newProject('Alpha');
    await s.flush();
    expect(selectDoc(p())?.name).toBe('Alpha');
    expect(useSessionStore.getState().saveStatus).toBe('unavailable');
  });
});

describe('session: openStoredProject (ADR-0031)', () => {
  it('opens a document read from storage without writing it again', async () => {
    const s = await boot();
    const doc = p().newProject('Alpha');
    await s.flush();
    const before = useSessionStore.getState().lastSavedAt;
    clock += 60_000;
    const db = await openTonnageDb();
    const stored = await loadProject(db, doc.id);
    db.close();
    if (!stored.ok) throw new Error(stored.message);
    openStoredProject(stored.doc);
    await s.flush();
    expect(selectDoc(p())).toBe(stored.doc);
    expect(useSessionStore.getState().lastSavedAt).toBe(before);
    // The next edit is saved as usual.
    p().renameProject('Alpha 2');
    await s.flush();
    expect(useSessionStore.getState().lastSavedAt).not.toBe(before);
  });
});

describe('session: Home screen and danger zone (PRD §21–22)', () => {
  it('lists stored projects, opens one by id after saving the open project, and deletes one', async () => {
    const s = await boot();
    const a = p().newProject('Alpha');
    await s.flush();
    clock += 60_000;
    const b = p().newProject('Bravo');
    p().renameProject('Bravo 2');
    await s.flush();
    expect((await listStoredProjects()).map((x) => x.name)).toEqual(['Bravo 2', 'Alpha']);

    clock += 60_000;
    p().renameProject('Bravo 3'); // an unsaved edit must survive switching away
    expect(await openStoredProjectById(a.id)).toEqual({ ok: true });
    expect(selectDoc(p())?.id).toBe(a.id);
    const db = await openTonnageDb();
    expect(await getMeta(db, 'lastProjectId')).toBe(a.id);
    expect(await loadProject(db, b.id)).toMatchObject({ ok: true, doc: { name: 'Bravo 3' } });

    await deleteStoredProject(a.id); // the open project: it is closed first
    expect(selectDoc(p())).toBeNull();
    expect((await listStoredProjects()).map((x) => x.id)).toEqual([b.id]);
    expect(await getMeta(db, 'lastProjectId')).toBeUndefined();
  });

  it('writes an unsaved edit in one step when the page is left, without waiting for the timer', async () => {
    await boot({ delayMs: 60_000 });
    const doc = p().newProject('Alpha');
    window.dispatchEvent(new Event('pagehide'));
    // Nothing of the session is awaited, as in a page that is gone: a second connection reads what was committed.
    const db = await openTonnageDb();
    expect(await loadProject(db, doc.id)).toMatchObject({ ok: true, doc: { name: 'Alpha' } });
    expect(await getMeta(db, 'lastProjectId')).toBe(doc.id);
    // The ordinary save (backup, status) is still to come when the page stays after all.
    expect(await listBackups(db, doc.id)).toEqual([]);
    expect(useSessionStore.getState().saveStatus).toBe('pending');
    db.close();
  });

  it('reports a project that is gone instead of throwing', async () => {
    await boot();
    expect(await openStoredProjectById('nope')).toMatchObject({ ok: false });
  });

  it('wipes projects, backups, profile and file records, and stays empty', async () => {
    const s = await boot();
    p().newProject('Alpha');
    await s.flush();
    const db = await openTonnageDb();
    await setMeta(db, 'profile', { name: 'A. Estimator' });
    await eraseAllData();
    await new Promise((r) => setTimeout(r, 20));
    expect(selectDoc(p())).toBeNull();
    expect(await listStoredProjects()).toEqual([]);
    expect(await getMeta(db, 'profile')).toBeUndefined();
    expect(await getMeta(db, 'lastProjectId')).toBeUndefined();
    expect(await db.getAll('backups')).toEqual([]);
  });
});
