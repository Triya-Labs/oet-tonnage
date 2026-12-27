import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useEvaluationStore } from '../store/evaluation';
import { startLibrary, useLibraryStore, type Library } from '../store/library';
import { configureProjectStore, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { SettingsDialog } from '../settings/SettingsDialog';
import { RESET_LIBRARY_PHRASE } from '../settings/danger';
import { testPart, testSpec } from './fixtures';
import { LibraryDialog } from './LibraryDialog';
import { importLibraryText } from './file';
import { buildLibraryFile } from './model';

let lib: Library | undefined;
const p = () => useProjectStore.getState();

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  configureProjectStore({ now: () => Date.parse('2026-12-01T10:00:00Z'), newId: () => crypto.randomUUID() });
  p().close();
  useUiStore.setState({ libraryOpen: true, settingsOpen: false });
  // Two built-in parts; built-in specs come from env.materials.
  useEvaluationStore.setState({
    env: {
      parts: { builtin: [testPart({ id: 'builtin.lug', scope: 'builtin' })] },
      materials: { families: [], builtin: [testSpec({ id: 'CS-plate', scope: 'builtin' })] },
    },
  });
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '');
  };
  lib = startLibrary({ createChannel: () => undefined });
  await lib.ready;
});
afterEach(() => {
  cleanup();
  lib?.stop();
  lib = undefined;
});

const grid = () => screen.getByRole('grid', { name: /by scope/ });
const rowOf = (text: string) =>
  within(grid())
    .getAllByRole('row')
    .find((r) => within(r).queryByText(text) !== null)!;
const tick = (text: string) => {
  const cell = within(rowOf(text)).getAllByRole('gridcell')[0]!;
  fireEvent.mouseDown(cell);
  fireEvent.keyDown(cell, { key: ' ' });
};

describe('LibraryDialog', () => {
  it('lists built-in, library and project items and promotes ticked project items', async () => {
    p().newProject('P');
    p().edit((d) => ({
      ...d,
      scoped: { ...d.scoped, parts: [testPart({ id: 'acme.pad', name: 'ACME pad' })] },
    }));
    await lib!.savePart(testPart({ id: 'acme.lug' }));
    render(<LibraryDialog />);

    expect(within(rowOf('builtin.lug')).getByText('Built-in')).toBeTruthy();
    expect(within(rowOf('CS-plate')).getByText('Material')).toBeTruthy();
    expect(within(rowOf('acme.lug')).getByText('In use')).toBeTruthy();
    expect(within(rowOf('acme.pad')).getByText('Project only')).toBeTruthy();

    const promote = () => screen.getByRole('button', { name: /^Promote to library/ });
    expect((promote() as HTMLButtonElement).disabled).toBe(true);
    tick('acme.pad');
    expect(promote().textContent).toBe('Promote to library (1)');
    await act(async () => fireEvent.click(promote()));
    await waitFor(() => expect(screen.getByText(/Promoted: 1 new, 0 replaced/)).toBeTruthy());
    expect(useLibraryStore.getState().parts.map((x) => [x.id, x.scope])).toEqual([
      ['acme.lug', 'library'],
      ['acme.pad', 'library'],
    ]);
    // The project's copy now matches the library's.
    const padRows = within(grid())
      .getAllByRole('row')
      .filter((r) => within(r).queryByText('acme.pad') !== null);
    expect(padRows.map((r) => within(r).queryByText(/^(In use|Also in library)$/)?.textContent)).toEqual([
      'In use',
      'Also in library',
    ]);
  });

  it('removes ticked library items after a confirmation, which resets a replaced built-in', async () => {
    await lib!.savePart(testPart({ id: 'builtin.lug', name: 'My lug' }));
    render(<LibraryDialog />);
    expect(within(rowOf('My lug')).getByText('Replaces built-in')).toBeTruthy();
    tick('My lug');
    fireEvent.click(screen.getByRole('button', { name: 'Remove from library (1)' }));
    expect(screen.getByText(/A removed copy of a built-in resets it/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm remove (1)' })));
    await waitFor(() => expect(useLibraryStore.getState().parts).toEqual([]));
    expect(within(rowOf('builtin.lug')).getByText('In use')).toBeTruthy();
  });

  it('filters by scope and search', async () => {
    await lib!.saveSpec(testSpec());
    render(<LibraryDialog />);
    fireEvent.change(screen.getByLabelText('Scope'), { target: { value: 'library' } });
    expect(within(grid()).queryByText('builtin.lug')).toBeNull();
    expect(within(grid()).getByText('acme.cs-plate')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Scope'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'LUG' } });
    expect(within(grid()).queryByText('acme.cs-plate')).toBeNull();
  });

  it('imports a library file through the running library', async () => {
    const file = buildLibraryFile(
      { parts: [testPart()], specs: [], overrides: [], sizes: [] },
      '2026-12-01T10:00:00Z',
      '0',
    );
    const out = await importLibraryText(JSON.stringify(file));
    expect(out).toMatchObject({ ok: true, report: { added: 1, replaced: 0, unchanged: 0 } });
    expect(await importLibraryText('{}')).toMatchObject({ ok: false });
    expect(useLibraryStore.getState().parts.map((x) => x.id)).toEqual(['acme.lug']);
  });
});

describe('Settings: library section and reset library', () => {
  it('opens the library and resets it behind the typed phrase', async () => {
    useUiStore.setState({ libraryOpen: false, settingsOpen: true });
    render(<SettingsDialog />);
    expect(screen.getByTestId('settings-library-counts').textContent).toBe(
      'Parts 0 · Materials 0 · Dataset overrides 0',
    );
    expect((screen.getByRole('button', { name: 'Reset library' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => lib!.savePart(testPart()));
    expect(screen.getByTestId('settings-library-counts').textContent).toMatch(/^Parts 1 /);

    fireEvent.click(screen.getByRole('button', { name: 'Reset library' }));
    const confirm = () =>
      within(screen.getByTestId('reset-library')).getByRole('button', {
        name: 'Reset library',
      }) as HTMLButtonElement;
    expect(confirm().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/exported the library/));
    fireEvent.change(screen.getByLabelText(/Type/), { target: { value: RESET_LIBRARY_PHRASE } });
    expect(confirm().disabled).toBe(false);
    await act(async () => fireEvent.click(confirm()));
    await waitFor(() => expect(useLibraryStore.getState().parts).toEqual([]));

    fireEvent.click(screen.getByRole('button', { name: 'Open library…' }));
    expect(useUiStore.getState()).toMatchObject({ libraryOpen: true, settingsOpen: false });
  });
});
