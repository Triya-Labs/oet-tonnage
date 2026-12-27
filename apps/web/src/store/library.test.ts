import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testOverride, testPart, testSpec } from '../library/fixtures';
import { getMeta, libraryKey, openTonnageDb, setMeta, writeLibraryRecords } from './db';
import { startLibrary, useLibraryStore, type Library, type LibraryChannel } from './library';

const s = () => useLibraryStore.getState();
const T0 = Date.parse('2026-12-01T10:00:00Z');
const started: Library[] = [];
const start = (opts: Parameters<typeof startLibrary>[0] = {}) => {
  const lib = startLibrary({ now: () => T0, createChannel: () => undefined, ...opts });
  started.push(lib);
  return lib;
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  for (const l of started.splice(0)) l.stop();
});

describe('user library store', () => {
  it('starts empty and ready, then keeps saved parts across restarts with library scope', async () => {
    const lib = start();
    await lib.ready;
    expect(s()).toMatchObject({ status: 'ready', parts: [], specs: [], overrides: [], problems: [] });
    await lib.savePart(testPart({ version: '1.10.0' }));
    await lib.savePart(testPart({ version: '1.2.0' }));
    expect(s().parts.map((p) => [p.version, p.scope])).toEqual([
      ['1.2.0', 'library'],
      ['1.10.0', 'library'],
    ]);
    expect(lib.partVersions('acme.lug')).toEqual(['1.2.0', '1.10.0']);
    lib.stop();

    const again = start();
    await again.ready;
    expect(s().parts.map((p) => p.version)).toEqual(['1.2.0', '1.10.0']);
  });

  it('replaces the same part id + version, and deletes by identity', async () => {
    const lib = start();
    await lib.ready;
    await lib.savePart(testPart());
    await lib.savePart(testPart({ name: 'Renamed' }));
    expect(s().parts.map((p) => p.name)).toEqual(['Renamed']);
    await lib.saveSpec(testSpec());
    await lib.saveOverride(testOverride());
    expect(s().specs[0]!.scope).toBe('library');
    await lib.deletePart('acme.lug', '1.0.0');
    await lib.deleteSpec('acme.cs-plate');
    await lib.deleteOverride('flange.texasflange', '6|150|WN');
    expect(s()).toMatchObject({ parts: [], specs: [], overrides: [] });
  });

  it('keeps the changes of the data book: only what differs, in the order it was typed', async () => {
    const lib = start();
    await lib.ready;
    const sizes = [
      {
        id: '0190a1b2-0000-7000-8000-0000000000dd',
        table: 'saddle_sizes',
        whole: false,
        rows: [{ key: 0, values: { t_p: 12 } }],
      },
    ];
    // Not awaited between: the second call must see what the first one writes.
    const first = lib.replaceBook({ overrides: [testOverride()], sizes });
    const second = lib.replaceBook({ overrides: [], sizes });
    await Promise.all([first, second]);
    expect(s()).toMatchObject({ overrides: [], sizes });
    lib.stop();
    const again = start();
    await again.ready;
    expect(s()).toMatchObject({ overrides: [], sizes, problems: [] });
  });

  it('promotes project items: new ones added, different ones replaced, identical ones left alone', async () => {
    const lib = start();
    await lib.ready;
    await lib.savePart(testPart());
    await lib.saveSpec(testSpec({ density: 7800 }));
    const report = await lib.merge({
      parts: [testPart(), testPart({ id: 'acme.pad' })],
      specs: [testSpec({ density: 7850 })],
      overrides: [testOverride(), testOverride({ id: '0190a1b2-0000-7000-8000-0000000000cc' })],
      sizes: [],
    });
    // acme.lug identical → unchanged; acme.pad and the override (second one same row → skipped) new; spec replaced.
    expect(report).toEqual({ added: 2, replaced: 1, unchanged: 1 });
    expect(s().parts.map((p) => [p.id, p.scope])).toEqual([
      ['acme.lug', 'library'],
      ['acme.pad', 'library'],
    ]);
    expect(s().specs[0]!.density).toBe(7850);
    expect(s().overrides).toHaveLength(1);
    await lib.remove([{ kind: 'part', identity: 'acme.pad@1.0.0' }]);
    expect(s().parts.map((p) => p.id)).toEqual(['acme.lug']);
  });

  it('lists unreadable records as problems and loads the rest', async () => {
    const db = await openTonnageDb();
    await writeLibraryRecords(db, [
      {
        key: libraryKey('part', 'bad@1.0.0'),
        schemaVersion: 1,
        kind: 'part',
        savedAt: '',
        item: { id: 'bad' },
      },
      { key: libraryKey('spec', 'future'), schemaVersion: 99, kind: 'spec', savedAt: '', item: testSpec() },
      {
        key: libraryKey('part', 'acme.lug@1.0.0'),
        schemaVersion: 1,
        kind: 'part',
        savedAt: '',
        item: testPart(),
      },
    ]);
    db.close();
    const lib = start();
    await lib.ready;
    expect(s().parts.map((p) => p.id)).toEqual(['acme.lug']);
    expect(s().specs).toEqual([]);
    expect(s().problems).toHaveLength(2);
    expect(s().problems.join(' ')).toMatch(/library:part:bad@1\.0\.0/);
    expect(s().problems.join(' ')).toMatch(/newer version/);
  });

  it('reset deletes the library and nothing else', async () => {
    const lib = start();
    await lib.ready;
    const db = await openTonnageDb();
    await setMeta(db, 'profile', { name: 'A. Engineer' });
    await lib.savePart(testPart());
    await lib.reset();
    expect(s().parts).toEqual([]);
    expect(await getMeta(db, 'profile')).toEqual({ name: 'A. Engineer' });
    db.close();
  });

  it('re-reads the library when another tab says it changed', async () => {
    const bus: LibraryChannel[] = [];
    const channel = (): LibraryChannel => {
      const c: LibraryChannel = {
        onmessage: null,
        postMessage: (data) => bus.filter((o) => o !== c).forEach((o) => o.onmessage?.({ data })),
        close: () => bus.splice(bus.indexOf(c), 1),
      };
      bus.push(c);
      return c;
    };
    const mine = start({ createChannel: channel });
    await mine.ready;
    // Another tab writes the shared database, then announces it on its own channel.
    const writer = await openTonnageDb();
    await writeLibraryRecords(writer, [
      {
        key: libraryKey('part', 'acme.lug@1.0.0'),
        schemaVersion: 1,
        kind: 'part',
        savedAt: '',
        item: testPart(),
      },
    ]);
    writer.close();
    expect(s().parts).toEqual([]);
    const otherTab = channel();
    otherTab.postMessage({ type: 'changed' });
    await vi.waitFor(() => expect(s().parts.map((p) => p.id)).toEqual(['acme.lug']));
  });

  it('reports the library unavailable when IndexedDB cannot open', async () => {
    const lib = start({ openDb: () => Promise.reject(new Error('blocked')) });
    await lib.ready;
    expect(s()).toMatchObject({ status: 'unavailable', error: 'blocked' });
    await expect(lib.savePart(testPart())).rejects.toThrow(/not available/);
  });
});
