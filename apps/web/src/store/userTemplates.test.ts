import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEquipment } from './defaults';
import { openTonnageDb, templateKey, writeTemplateRecords } from './db';
import { makeUserTemplate } from '../templates/user/model';
import { startUserTemplates, useUserTemplatesStore, type UserTemplatesService } from './userTemplates';

const s = () => useUserTemplatesStore.getState();
const started: UserTemplatesService[] = [];
const start = () => {
  const svc = startUserTemplates({ createChannel: () => undefined });
  started.push(svc);
  return svc;
};
const ID = (n: number) => `0190a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const tpl = (n: number, name: string) =>
  makeUserTemplate({
    id: ID(n),
    name,
    savedAt: '2026-12-02T10:00:00.000Z',
    equipment: createEquipment({ newId: () => ID(900 + n), subCategoryId: ID(800), tag: 'EQ-1' }),
    parts: [],
    specs: [],
  });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  for (const x of started.splice(0)) x.stop();
});

describe('user templates store', () => {
  it('starts empty and ready, keeps saved templates across restarts, sorted by name', async () => {
    const svc = start();
    await svc.ready;
    expect(s()).toMatchObject({ status: 'ready', templates: [], problems: [] });
    await svc.save(tpl(2, 'Reactor'));
    await svc.save(tpl(1, 'Drum'));
    expect(s().templates.map((x) => x.name)).toEqual(['Drum', 'Reactor']);
    svc.stop();

    const again = start();
    await again.ready;
    expect(s().templates.map((x) => x.name)).toEqual(['Drum', 'Reactor']);
  });

  it('replaces the same id and removes by id', async () => {
    const svc = start();
    await svc.ready;
    await svc.save(tpl(1, 'Drum'));
    await svc.save({ ...tpl(1, 'Drum v2'), description: 'new' });
    expect(s().templates.map((x) => [x.name, x.description])).toEqual([['Drum v2', 'new']]);
    await svc.remove(ID(1));
    expect(s().templates).toEqual([]);
  });

  it('lists unreadable and newer records as problems and still loads the rest', async () => {
    const db = await openTonnageDb();
    await writeTemplateRecords(db, [
      { key: templateKey('ok'), schemaVersion: 1, template: tpl(1, 'Fine') },
      { key: templateKey('broken'), schemaVersion: 1, template: { id: 'x', name: 'Broken' } },
      { key: templateKey('newer'), schemaVersion: 99, template: tpl(2, 'Newer') },
    ]);
    db.close();
    const svc = start();
    await svc.ready;
    expect(s().templates.map((x) => x.name)).toEqual(['Fine']);
    expect(s().problems).toHaveLength(2);
    expect(s().problems.join('|')).toMatch(/template:broken: .*savedAt|template:newer: written by a newer/);
  });

  it('reports an unavailable database', async () => {
    const svc = startUserTemplates({
      openDb: () => Promise.reject(new Error('blocked')),
      createChannel: () => undefined,
    });
    started.push(svc);
    await svc.ready;
    expect(s()).toMatchObject({ status: 'unavailable', error: 'blocked' });
    await expect(svc.save(tpl(1, 'x'))).rejects.toThrow(/not available/);
  });
});
