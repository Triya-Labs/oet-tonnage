import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getProjectFile, listBackups, openTonnageDb, saveProject } from './db';
import { configureProjectStore, selectDoc, useProjectStore } from './project';
import {
  EXPORT_REMINDER_DAYS,
  exportReminderDue,
  startProjectFiles,
  useProjectFilesStore,
  type FileHandleLike,
  type ProjectFiles,
} from './projectFiles';

const DAY = 86_400_000;
let clock: number;
let files: ProjectFiles | undefined;
let builds: number;
const p = () => useProjectStore.getState();
const f = () => useProjectFilesStore.getState();

/** An in-memory stand-in for a `FileSystemFileHandle`. */
class FakeHandle implements FileHandleLike {
  written: Uint8Array[] = [];
  failWrites = false;
  constructor(
    public name: string,
    public permission: PermissionState = 'granted',
  ) {}
  async queryPermission() {
    return this.permission;
  }
  async requestPermission() {
    this.permission = 'granted';
    return this.permission;
  }
  async createWritable() {
    if (this.failWrites) throw new Error('The file is locked by another program');
    let data: Uint8Array | undefined;
    return {
      write: async (bytes: Uint8Array) => {
        data = bytes;
      },
      close: async () => {
        if (data) this.written.push(data);
      },
    };
  }
}

async function boot() {
  files = startProjectFiles({
    delayMs: 0,
    now: () => clock,
    build: async (doc) => {
      builds++;
      return { ok: true, bytes: new TextEncoder().encode(`${doc.name}@${doc.updatedAt}`) };
    },
  });
  await files.ready;
  return files;
}
const text = (b: Uint8Array | undefined) => (b ? new TextDecoder().decode(b) : undefined);

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  clock = Date.parse('2026-12-01T10:00:00Z');
  builds = 0;
  let n = 0;
  configureProjectStore({
    now: () => clock,
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  p().close();
});
afterEach(async () => {
  await files?.stop();
  files = undefined;
});

describe('exportReminderDue (PRD §21: banner when not exported for X days, default 7)', () => {
  const created = '2026-12-01T00:00:00.000Z';
  const t0 = Date.parse(created);
  it('counts from creation when the project was never exported', () => {
    expect(EXPORT_REMINDER_DAYS).toBe(7);
    expect(exportReminderDue(created, undefined, t0 + 7 * DAY - 1)).toBe(false);
    expect(exportReminderDue(created, undefined, t0 + 7 * DAY)).toBe(true);
  });
  it('counts from the latest of export, import and dismissal', () => {
    const rec = (r: object) => ({ schemaVersion: 1, projectId: 'p', ...r });
    const at = (d: number) => new Date(t0 + d * DAY).toISOString();
    expect(exportReminderDue(created, rec({ lastExportedAt: at(5) }), t0 + 11 * DAY)).toBe(false);
    expect(exportReminderDue(created, rec({ lastExportedAt: at(5) }), t0 + 12 * DAY)).toBe(true);
    expect(exportReminderDue(created, rec({ importedAt: at(10) }), t0 + 12 * DAY)).toBe(false);
    expect(
      exportReminderDue(created, rec({ lastExportedAt: at(1), reminderDismissedAt: at(9) }), t0 + 12 * DAY),
    ).toBe(false);
    expect(exportReminderDue(created, undefined, t0 + 3 * DAY, 2)).toBe(true);
  });
});

describe('project file state: export record, reminder, profile', () => {
  it('shows the reminder for an old project and clears it on export or dismissal', async () => {
    const fx = await boot();
    const doc = p().newProject('Alpha');
    await fx.flush();
    expect(f().projectId).toBe(doc.id);
    expect(f().reminderDue).toBe(false);
    clock += 8 * DAY;
    p().renameProject('Alpha 2');
    await fx.flush();
    expect(f().reminderDue).toBe(true);
    await fx.recordExport(doc.id);
    expect(f().reminderDue).toBe(false);
    expect(f().record?.lastExportedAt).toBe(new Date(clock).toISOString());
    clock += 8 * DAY;
    p().renameProject('Alpha 3');
    await fx.flush();
    expect(f().reminderDue).toBe(true);
    await fx.dismissReminder();
    expect(f().reminderDue).toBe(false);
    const db = await openTonnageDb();
    expect((await getProjectFile(db, doc.id))?.reminderDismissedAt).toBe(new Date(clock).toISOString());
    db.close();
  });

  it('keeps the engineer profile across restarts', async () => {
    const fx = await boot();
    expect(f().profile).toBeUndefined();
    await fx.saveProfile({ name: 'A. Estimator', company: 'EPC Ltd' });
    await fx.stop();
    await boot();
    expect(f().profile).toEqual({ name: 'A. Estimator', company: 'EPC Ltd' });
  });

  it('backs up the stored copy before a package replaces it', async () => {
    const fx = await boot();
    const doc = p().newProject('Alpha');
    const db = await openTonnageDb();
    await saveProject(db, doc, { now: clock });
    expect(await listBackups(db, doc.id)).toHaveLength(1);
    clock += 60_000;
    await fx.backupStoredProject(doc.id);
    expect(await listBackups(db, doc.id)).toHaveLength(2);
    expect(await fx.localProjectIds()).toEqual(new Set([doc.id]));
    db.close();
  });
});

describe('linked local file (PRD §21, File System Access API)', () => {
  it('writes the package when linked and after every change, coalescing a burst', async () => {
    const fx = await boot();
    const doc = p().newProject('Alpha');
    const handle = new FakeHandle('Alpha.tonnage.zip');
    await fx.link(handle);
    expect(handle.written.map(text)).toEqual([`Alpha@${doc.updatedAt}`]);
    expect(f().linkStatus).toBe('written');
    expect(f().record?.link).toMatchObject({ fileName: 'Alpha.tonnage.zip', linkedAt: doc.updatedAt });
    expect(f().record?.lastExportedAt).toBe(new Date(clock).toISOString());
    p().renameProject('Alph');
    p().renameProject('Alpha 2');
    await fx.flush();
    expect(handle.written.map(text).slice(1)).toEqual([`Alpha 2@${selectDoc(p())!.updatedAt}`]);
    expect(builds).toBe(2);
  });

  it('asks again for permission after a restart instead of failing silently', async () => {
    let fx = await boot();
    const doc = p().newProject('Alpha');
    const handle = new FakeHandle('Alpha.tonnage.zip');
    await fx.link(handle);
    await fx.stop();
    handle.permission = 'prompt';
    fx = await boot();
    expect(f().projectId).toBe(doc.id);
    expect(f().linkStatus).toBe('needs-permission');
    p().renameProject('Alpha 2');
    await fx.flush();
    expect(handle.written).toHaveLength(1);
    expect(f().linkStatus).toBe('needs-permission');
    await fx.reconnect();
    expect(f().linkStatus).toBe('written');
    expect(handle.written.map(text).at(-1)).toMatch(/^Alpha 2@/);
  });

  it('writes only for the linked project, and stops after unlink', async () => {
    const fx = await boot();
    const a = p().newProject('Alpha');
    const handle = new FakeHandle('Alpha.tonnage.zip');
    await fx.link(handle);
    p().newProject('Bravo');
    await fx.flush();
    expect(f().linkStatus).toBe('none');
    p().renameProject('Bravo 2');
    await fx.flush();
    expect(handle.written).toHaveLength(1);
    // Back to Alpha: linked again.
    const db = await openTonnageDb();
    await saveProject(db, a, { now: clock });
    db.close();
    p().open(a);
    await fx.flush();
    expect(f().linkStatus).toBe('idle');
    await fx.unlink();
    expect(f().record?.link).toBeUndefined();
    p().renameProject('Alpha 2');
    await fx.flush();
    expect(handle.written).toHaveLength(1);
  });

  it('reports a write that fails and recovers on the next change', async () => {
    const fx = await boot();
    p().newProject('Alpha');
    const handle = new FakeHandle('Alpha.tonnage.zip');
    await fx.link(handle);
    handle.failWrites = true;
    p().renameProject('Alpha 2');
    await fx.flush();
    expect(f().linkStatus).toBe('error');
    expect(f().linkError).toMatch(/locked/);
    handle.failWrites = false;
    p().renameProject('Alpha 3');
    await fx.flush();
    expect(f().linkStatus).toBe('written');
  });
});
