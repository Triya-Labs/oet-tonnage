import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { openTonnageDb, setMeta } from './db';
import { loadProfile, saveProfile } from './profile';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('engineer profile', () => {
  it('is undefined until saved, then survives a reopen', async () => {
    expect(await loadProfile()).toBeUndefined();
    expect(await saveProfile({ name: 'A. Engineer', company: 'EPC Ltd' })).toBe(true);
    expect(await loadProfile()).toEqual({ name: 'A. Engineer', company: 'EPC Ltd' });
  });

  it('ignores a stored value that is not a profile', async () => {
    const db = await openTonnageDb();
    await setMeta(db, 'profile', { company: 'no name' } as never);
    db.close();
    expect(await loadProfile()).toBeUndefined();
  });

  it('reports unavailable storage instead of throwing', async () => {
    const broken = () => Promise.reject(new Error('blocked'));
    expect(await loadProfile(broken)).toBeUndefined();
    expect(await saveProfile({ name: 'A' }, broken)).toBe(false);
    expect(await saveProfile({ name: '' })).toBe(false);
  });
});
