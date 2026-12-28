// Settings → My data: how much there is, the file it is saved to and read from (those of release 1.0 included), company
// standards, and deleting it all.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import standardFile from '../../../../reference-cases/fixtures/v1.0/company-standard.json?raw';
import myLibraryFile from '../../../../reference-cases/fixtures/v1.0/my-library.json?raw';
import { testOverride, testPart } from '../library/fixtures';
import { testPack } from '../packs/fixtures';
import { packRef } from '../packs/model';
import { openTonnageDb, saveProject } from '../store/db';
import { startLibrary, useLibraryStore, type Library } from '../store/library';
import { startPacks, usePacksStore, type PackService } from '../store/packs';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { startSession, type Session } from '../store/session';
import { useUiStore } from '../store/ui';
import { MY_DATA_PHRASE } from './danger';
import { SettingsDialog } from './SettingsDialog';

let lib: Library;
let packs: PackService;
let session: Session;
const project = () => useProjectStore.getState();
const used = () => selectDoc(project())!.scoped.packs;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  // The clock moves 5 s per edit, so two ticks are two undo steps.
  let clock = Date.parse('2026-12-28T10:00:00Z');
  configureProjectStore({ now: () => (clock += 5000), newId: () => crypto.randomUUID() });
  project().close();
  useUiStore.setState({ settingsOpen: true, dataBook: null });
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '');
  };
  session = startSession({ delayMs: 0, storage: undefined });
  lib = startLibrary({ createChannel: () => undefined });
  packs = startPacks({ createChannel: () => undefined });
  await Promise.all([session.ready, lib.ready, packs.ready]);
});
afterEach(async () => {
  cleanup();
  lib.stop();
  packs.stop();
  await session.stop();
});

const json = (x: unknown, name = 'acme.json') => new File([JSON.stringify(x)], name);
const pick = async (...files: File[]) => {
  const input = screen.getByTestId('my-data-input');
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => fireEvent.change(input));
};
const notice = (text: string | RegExp) =>
  waitFor(() => expect(screen.getByTestId('my-data-notice').textContent).toMatch(text));
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('my data', () => {
  it('says how much there is and opens the data book', async () => {
    render(<SettingsDialog />);
    expect(screen.getByTestId('my-data-amount').textContent).toBe('Nothing of your own yet.');
    expect(button('Save my data to a file')).toHaveProperty('disabled', true);
    await act(async () => {
      await lib.savePart(testPart());
      await lib.savePart(testPart({ version: '1.0.1' }));
      await lib.saveOverride(testOverride({ values: { massKg: 12.5, od: 279 } }));
    });
    expect(screen.getByTestId('my-data-amount').textContent).toBe('1 part, 2 changed values');
    fireEvent.click(button('Open the data book'));
    expect(useUiStore.getState()).toMatchObject({ settingsOpen: false, dataBook: { tableId: undefined } });
  });

  it('reads the files of release 1.0', async () => {
    project().newProject('P');
    render(<SettingsDialog />);
    await pick(new File([myLibraryFile], 'tonnage-library-2026-12-20.json'));
    await notice('The file is read: 3 new, 0 changed, 0 you already had.');
    expect(screen.getByTestId('my-data-amount').textContent).toBe(
      '1 part, 1 changed value, 1 material grade',
    );
    await pick(new File([standardFile], 'company-standard.json'));
    await notice('ACME standard is read, and this project uses it.');
    expect(used()).toEqual([{ packId: 'acme-standard', name: 'ACME standard', version: '1.0.0' }]);
  });

  it('says what a file is that belongs elsewhere, and why one cannot be read', async () => {
    render(<SettingsDialog />);
    await pick(new File(['x'], 'sizes.xlsx'));
    await notice(/^This is an Excel file/);
    await pick(new File(['x'], 'job.tonnage.zip'));
    await notice(/^This is a project file/);
    await pick(new File(['{nope'], 'a.json'));
    await notice('The file was not read: it is damaged.');
    await pick(json({ format: 'tonnage-library', formatVersion: 99 }));
    await notice(/saved by a newer version of the app/);
    expect(useLibraryStore.getState().parts).toEqual([]);
  });

  it('deletes it after the tick and the typed words', async () => {
    render(<SettingsDialog />);
    expect(button('Delete my data')).toHaveProperty('disabled', true);
    await act(async () => lib.savePart(testPart()));
    fireEvent.click(button('Delete my data'));
    const box = within(screen.getByTestId('delete-my-data'));
    const confirm = () => box.getByRole('button', { name: 'Delete my data' });
    fireEvent.click(box.getByRole('checkbox'));
    expect(confirm()).toHaveProperty('disabled', true);
    fireEvent.change(box.getByRole('textbox'), { target: { value: MY_DATA_PHRASE } });
    await act(async () => fireEvent.click(confirm()));
    await waitFor(() => expect(useLibraryStore.getState().parts).toEqual([]));
  });
});

describe('company standards', () => {
  it('are used where they are ticked, and a newer file takes the place of the earlier one', async () => {
    project().newProject('P');
    render(<SettingsDialog />);
    expect(screen.queryByText('Company standards')).toBeNull();
    await pick(json(testPack()));
    await notice('ACME supports is read, and this project uses it.');
    const tick = () => screen.getByRole('checkbox', { name: 'Use in this project: ACME supports' });
    expect(tick()).toHaveProperty('checked', true);
    fireEvent.click(tick());
    expect(used()).toEqual([]);
    act(() => project().undo());
    expect(used()).toEqual([packRef(testPack())]);

    await pick(json(testPack({ version: '1.1.0' })));
    await notice(/in place of the earlier one/);
    expect(used()).toEqual([packRef(testPack({ version: '1.1.0' }))]);
    await pick(json({ ...testPack(), tables: 'no' }));
    await notice(/^The file was not read: it has 1 mistake: /);
  });

  it('one that a project still uses is not removed; one that was never read is named', async () => {
    const db = await openTonnageDb();
    project().newProject('Other job');
    project().edit((d) => ({ ...d, scoped: { ...d.scoped, packs: [packRef(testPack())] } }));
    await saveProject(db, selectDoc(project())!, { now: Date.now() });
    project().newProject('P');
    project().edit((d) => ({
      ...d,
      scoped: { ...d.scoped, packs: [{ packId: 'gone', name: 'Gone standard', version: '2.0.0' }] },
    }));
    await act(async () => void (await packs.install(testPack(), 'acme.json')));
    render(<SettingsDialog />);
    const list = within(screen.getByTestId('standards'));
    expect(list.getAllByRole('listitem').map((x) => x.textContent)).toEqual([
      expect.stringMatching(/^ACME supports/),
      expect.stringMatching(/^Gone standard Its file has not been read in this browser/),
    ]);
    await act(async () => fireEvent.click(button('Remove ACME supports')));
    await notice('It is still used in Other job. Untick it there first.');
    expect(usePacksStore.getState().packs).toHaveLength(1);
    await db.delete('projects', (await db.getAll('projects')).find((p) => p['name'] === 'Other job')!.id);
    await act(async () => fireEvent.click(button('Remove ACME supports')));
    await notice('ACME supports is removed.');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use in this project: Gone standard' }));
    expect(used()).toEqual([]);
  });
});
