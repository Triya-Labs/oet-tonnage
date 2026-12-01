import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsDialog } from '../settings/SettingsDialog';
import { packService, startPacks, usePacksStore, type PackService } from '../store/packs';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { testPack } from './fixtures';
import { packRef } from './model';
import { PacksDialog } from './PacksDialog';

let svc: PackService | undefined;
const p = () => useProjectStore.getState();
const refs = () => selectDoc(p())!.scoped.packs;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  // The clock moves 5 s per edit, so two Use clicks are two undo steps.
  let clock = Date.parse('2026-12-01T10:00:00Z');
  configureProjectStore({ now: () => (clock += 5000), newId: () => crypto.randomUUID() });
  p().close();
  useUiStore.setState({ packsOpen: true, settingsOpen: false, libraryOpen: false });
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '');
  };
  svc = startPacks({ createChannel: () => undefined });
  await svc.ready;
});
afterEach(() => {
  cleanup();
  svc?.stop();
  svc = undefined;
});

const grid = () => screen.getByRole('grid', { name: 'Installed standard packs' });
const rowOf = (text: string) =>
  within(grid())
    .getAllByRole('row')
    .find((r) => within(r).queryByText(text) !== null)!;
/** Toggles the checkbox in column `col` (0 = Use when a project is open) of the row showing `text`. */
const toggle = (text: string, col: number) => {
  const cell = within(rowOf(text)).getAllByRole('gridcell')[col]!;
  fireEvent.mouseDown(cell);
  fireEvent.keyDown(cell, { key: ' ' });
};
const pick = async (files: File[]) => {
  const input = screen.getByTestId('packs-install-input') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => fireEvent.change(input));
};
const packFile = (pack: unknown, name = 'acme.json') =>
  new File([JSON.stringify(pack)], name, { type: 'application/json' });

describe('PacksDialog', () => {
  it('installs a pack file and, with a project open, uses it there (an undoable project edit)', async () => {
    p().newProject('P');
    render(<PacksDialog />);
    expect(screen.getByText(/No packs installed/)).toBeTruthy();
    await pick([packFile(testPack())]);
    await waitFor(() =>
      expect(screen.getByTestId('packs-notice').textContent).toBe(
        'Installed ACME supports v1.0.0; the open project now uses it.',
      ),
    );
    expect(usePacksStore.getState().packs).toEqual([testPack()]);
    expect(refs()).toEqual([packRef(testPack())]);
    expect(within(rowOf('acme-supports')).getByText('Used by project')).toBeTruthy();
    expect(within(rowOf('acme-supports')).getByText('Tables 1 · parts 1')).toBeTruthy();
    expect(screen.getByTestId('packs-counts').textContent).toBe('Installed 1 · used by this project 1');

    // Untick Use: the project stops referencing it; undo brings the reference back.
    toggle('acme-supports', 0);
    expect(refs()).toEqual([]);
    expect(within(rowOf('acme-supports')).getByText('Installed')).toBeTruthy();
    act(() => p().undo());
    expect(refs()).toEqual([packRef(testPack())]);
  });

  it('a newer version replaces the installed one and repins the open project; an invalid file is refused', async () => {
    p().newProject('P');
    await svc!.install(testPack(), 'acme.json');
    p().edit((d) => ({ ...d, scoped: { ...d.scoped, packs: [packRef(testPack())] } }));
    render(<PacksDialog />);
    await pick([packFile(testPack({ version: '1.1.0' }), 'acme-1.1.json')]);
    await waitFor(() =>
      expect(screen.getByTestId('packs-notice').textContent).toBe(
        'Installed ACME supports v1.1.0 in place of v1.0.0.',
      ),
    );
    expect(refs()).toEqual([packRef(testPack({ version: '1.1.0' }))]);

    await pick([packFile({ ...testPack(), tables: 'no' }, 'bad.json')]);
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/^Not installed: bad\.json is not a valid pack/),
    );
    expect(usePacksStore.getState().packs.map((x) => x.version)).toEqual(['1.1.0']);
  });

  it('shows a referenced pack that is not installed, and removes ticked packs after a confirm', async () => {
    p().newProject('P');
    await svc!.install(testPack({ id: 'zeta', name: 'Zeta' }), 'z.json');
    p().edit((d) => ({
      ...d,
      scoped: { ...d.scoped, packs: [{ packId: 'gone', name: 'Gone pack', version: '2.0.0' }] },
    }));
    render(<PacksDialog />);
    expect(within(rowOf('gone')).getByText('Not installed')).toBeTruthy();

    toggle('zeta', 1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove (1)' }));
    expect(screen.getByText(/Projects that use a removed pack keep their reference/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm remove (1)' })));
    await waitFor(() =>
      expect(screen.getByTestId('packs-notice').textContent).toBe('Removed 1 pack(s) from this browser.'),
    );
    expect(usePacksStore.getState().packs).toEqual([]);

    // Unticking Use on the missing pack drops the project's reference.
    toggle('gone', 0);
    expect(refs()).toEqual([]);
  });

  it('without a project: no Use column, installs without touching any project', async () => {
    render(<PacksDialog />);
    expect(screen.getByText('Open a project to choose which packs it uses.')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: /^Use/ })).toBeNull();
    await pick([packFile(testPack())]);
    await waitFor(() =>
      expect(screen.getByTestId('packs-notice').textContent).toBe('Installed ACME supports v1.0.0.'),
    );
    expect(packService()).toBe(svc);
  });

  it('Settings lists the installed count and opens the dialog', async () => {
    await svc!.install(testPack(), 'acme.json');
    useUiStore.setState({ packsOpen: false, settingsOpen: true });
    render(<SettingsDialog />);
    expect(screen.getByTestId('settings-packs-counts').textContent).toBe('Installed 1');
    fireEvent.click(screen.getByRole('button', { name: 'Manage packs…' }));
    expect(useUiStore.getState()).toMatchObject({ packsOpen: true, settingsOpen: false });
  });
});
