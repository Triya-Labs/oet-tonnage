import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testPack } from '../packs/fixtures';
import { libraryKey, listLibraryRecords, openTonnageDb, packKey, writePackRecords } from './db';
import { startPacks, usePacksStore, type PackService } from './packs';
import type { LibraryChannel } from './library';

const s = () => usePacksStore.getState();
const T0 = Date.parse('2026-12-01T10:00:00Z');
const started: PackService[] = [];
const start = (opts: Parameters<typeof startPacks>[0] = {}) => {
  const svc = startPacks({ now: () => T0, createChannel: () => undefined, ...opts });
  started.push(svc);
  return svc;
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  for (const p of started.splice(0)) p.stop();
});

describe('installed packs store', () => {
  it('starts empty, installs a pack that survives a restart, one version per id', async () => {
    const svc = start();
    await svc.ready;
    expect(s()).toMatchObject({ status: 'ready', installed: [], packs: [], problems: [] });
    expect(await svc.install(testPack(), 'acme.json')).toEqual({ kind: 'new' });
    expect(s().installed).toEqual([
      { pack: testPack(), source: 'acme.json', savedAt: '2026-12-01T10:00:00.000Z' },
    ]);
    expect(await svc.install(testPack({ version: '1.1.0' }), 'acme-1.1.json')).toEqual({
      kind: 'replace',
      previous: '1.0.0',
      change: 'upgrade',
    });
    svc.stop();

    const again = start();
    await again.ready;
    expect(s().packs).toEqual([testPack({ version: '1.1.0' })]);
    expect(s().installed[0]!.source).toBe('acme-1.1.json');
  });

  it('an identical re-install writes nothing and keeps the same packs array (no re-evaluation)', async () => {
    const svc = start();
    await svc.ready;
    await svc.install(testPack(), 'a.json');
    const before = s().packs;
    expect(await svc.install(testPack(), 'b.json')).toEqual({ kind: 'same' });
    expect(s().packs).toBe(before);
    expect(s().installed[0]!.source).toBe('a.json');
  });

  it('removes packs by id, sorted by id, and leaves the user library alone', async () => {
    const svc = start();
    await svc.ready;
    await svc.install(testPack({ id: 'zeta' }), 'z.json');
    await svc.install(testPack(), 'a.json');
    expect(s().packs.map((p) => p.id)).toEqual(['acme-supports', 'zeta']);
    await svc.remove(['zeta']);
    expect(s().packs.map((p) => p.id)).toEqual(['acme-supports']);
    const db = await openTonnageDb();
    expect(await listLibraryRecords(db)).toEqual([]);
    expect(libraryKey('part', 'x')).not.toMatch(/^pack:/);
    db.close();
  });

  it('installs the packs a package carries unless that id is installed; another installed version is kept', async () => {
    const svc = start();
    await svc.ready;
    await svc.install(testPack({ id: 'kept', version: '2.0.0' }), 'k.json');
    await svc.install(testPack({ id: 'same' }), 's.json');
    const out = await svc.installCarried(
      [
        testPack({ id: 'fresh' }),
        testPack({ id: 'kept' }),
        testPack({ id: 'same' }),
        testPack({ id: 'fresh' }),
      ],
      'V-101.tonnage.zip',
    );
    expect(out.map((o) => [o.pack.id, o.outcome, o.installedVersion ?? null])).toEqual([
      ['fresh', 'installed', null],
      ['kept', 'other-version-kept', '2.0.0'],
      ['same', 'already-installed', null],
    ]);
    expect(s().installed.map((i) => [i.pack.id, i.pack.version, i.source])).toEqual([
      ['fresh', '1.0.0', 'V-101.tonnage.zip'],
      ['kept', '2.0.0', 'k.json'],
      ['same', '1.0.0', 's.json'],
    ]);
  });

  it('unreadable and newer-version records are problems, not crashes', async () => {
    const db = await openTonnageDb();
    await writePackRecords(db, [
      { key: packKey('bad'), schemaVersion: 1, savedAt: '', source: '', pack: { id: 'bad' } },
      { key: packKey('new'), schemaVersion: 99, savedAt: '', source: '', pack: testPack() },
      { key: packKey('ok'), schemaVersion: 1, savedAt: 'x', source: 'f', pack: testPack({ id: 'ok' }) },
    ]);
    db.close();
    const svc = start();
    await svc.ready;
    expect(s().packs.map((p) => p.id)).toEqual(['ok']);
    expect(s().problems).toEqual([
      expect.stringMatching(/^pack:bad: /),
      'pack:new: written by a newer version of Tonnage',
    ]);
  });

  it('is unavailable without IndexedDB, and install then fails with a reason', async () => {
    const svc = start({ openDb: () => Promise.reject(new Error('blocked')) });
    await svc.ready;
    expect(s()).toMatchObject({ status: 'unavailable', error: 'blocked' });
    await expect(svc.install(testPack(), 'a.json')).rejects.toThrow(
      'Packs cannot be stored in this browser.',
    );
  });

  it('announces writes on the channel and re-reads when another tab writes', async () => {
    const channel: LibraryChannel = { postMessage: vi.fn(), onmessage: null, close: vi.fn() };
    const svc = start({ createChannel: () => channel });
    await svc.ready;
    await svc.install(testPack(), 'a.json');
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'changed' });
    const db = await openTonnageDb();
    await writePackRecords(db, [], [packKey('acme-supports')]);
    db.close();
    channel.onmessage!({ data: { type: 'changed' } });
    await svc.reload();
    expect(s().packs).toEqual([]);
  });
});
