// Lookup tables dialog: edit, import CSV, undo, save to library and project (ADR-0051).
import type { Part } from '@oet/tonnage-core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LibraryDialog } from '../library/LibraryDialog';
import { registerLibraryPartSink } from '../parts/save';
import { useEvaluationStore } from '../store/evaluation';
import { startLibrary, useLibraryStore, type Library } from '../store/library';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { PartTablesDialog } from './PartTablesDialog';

const SADDLE: Part = {
  id: 'acme.saddle',
  name: 'ACME saddle',
  version: '1.0.0',
  scope: 'library',
  inputs: [
    { name: 'OD', unit: 'mm', default: 2000, binding: 'shell.OD' },
    { name: 'web_t', unit: 'mm', default: 10 },
    { name: 'n_ribs', unit: 'count', default: 2 },
  ],
  primitives: [{ id: 'web', kind: 'plate-rect', params: { w: '0.3*OD', h: 300, t: 'web_t' }, qty: 1 }],
  category: 'support',
  tags: [],
};

let lib: Library | undefined;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  configureProjectStore({ now: () => Date.parse('2026-12-01T10:00:00Z'), newId: () => crypto.randomUUID() });
  useProjectStore.getState().close();
  useEvaluationStore.setState({ env: { parts: { builtin: [] } } });
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '');
  };
  lib = startLibrary({ createChannel: () => undefined });
  await lib.ready;
  const running = lib;
  registerLibraryPartSink({ save: (p) => running.savePart(p), versions: (id) => running.partVersions(id) });
});
afterEach(() => {
  cleanup();
  registerLibraryPartSink(undefined);
  lib?.stop();
  lib = undefined;
});

const dialog = () => screen.getByTestId('part-tables-dialog');
const importFile = async (text: string, name = 'saddles.csv') => {
  const input = screen.getByTestId('tables-csv-input') as HTMLInputElement;
  const file = new File([text], name, { type: 'text/csv' });
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
  await waitFor(() => expect(screen.getByTestId('csv-import')).toBeTruthy());
};

describe('PartTablesDialog', () => {
  it('imports a CSV as a new table, shows the picked row, and saves to the library', async () => {
    render(<PartTablesDialog part={SADDLE} layer="library" onClose={() => {}} />);
    expect(screen.getByText('This part has no lookup tables yet.')).toBeTruthy();

    // Unsorted file with units in the headers and a column that is no input.
    await importFile('OD (mm),web_t (mm),n_ribs,Remarks\n2000,10,3,std\n1000,8,2,std\n');
    expect(screen.getByTestId('csv-summary').textContent).toMatch(/2 rows; drives web_t, n_ribs\. .*sorted/);
    fireEvent.change(screen.getByLabelText('New table name'), { target: { value: 'saddle_dims' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByText('Imported 2 rows into saddle_dims.')).toBeTruthy();

    const grid = screen.getByRole('grid', { name: 'Rows of table saddle_dims' });
    expect(within(grid).getAllByRole('row')).toHaveLength(3); // header + 2 rows

    // "Try a key" asks the kernel which row a key picks (step: 1500 → row 1000).
    fireEvent.change(screen.getByLabelText('Try a key'), { target: { value: '1500' } });
    expect(screen.getByTestId('tables-try-result').textContent).toBe('Row 1000: web_t = 8, n_ribs = 2');
    fireEvent.change(screen.getByLabelText('Try a key'), { target: { value: '500' } });
    expect(screen.getByTestId('tables-try-result').textContent).toMatch(/^Below the first row: row 1000/);

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save to library' })));
    await waitFor(() => expect(useLibraryStore.getState().parts).toHaveLength(1));
    expect(useLibraryStore.getState().parts[0]!.tables).toEqual([
      {
        name: 'saddle_dims',
        keyInput: 'OD',
        mode: 'step',
        rows: [
          { key: 1000, values: { web_t: 8, n_ribs: 2 } },
          { key: 2000, values: { web_t: 10, n_ribs: 3 } },
        ],
      },
    ]);
  });

  it('adds a table and a column, undoes, refuses to save problems, and saves to the project', async () => {
    useProjectStore.getState().newProject('P');
    render(<PartTablesDialog part={SADDLE} layer="library" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'New table' }));
    expect(screen.getByRole('button', { name: /table_1/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Add a column for an input'), { target: { value: 'web_t' } });
    expect(screen.getByRole('button', { name: 'Remove column web_t' })).toBeTruthy();
    // The new column is filled with the input's default (10).
    const grid = () => screen.getByRole('grid', { name: 'Rows of table table_1' });
    expect(
      within(grid())
        .getAllByRole('gridcell')
        .map((c) => c.textContent),
    ).toContain('10');

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Undo' }));
    expect(screen.queryByRole('button', { name: 'Remove column web_t' })).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('button', { name: 'Remove column web_t' })).toBeTruthy();

    // A bad table name is shown on the field and blocks the save.
    fireEvent.change(screen.getByLabelText('Table name'), { target: { value: '1 dims' } });
    expect(screen.getByText(/letters, digits and _/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save to project' })));
    expect(screen.getByRole('alert').textContent).toMatch(/^Fix these before saving/);
    fireEvent.change(screen.getByLabelText('Table name'), { target: { value: 'dims' } });

    fireEvent.click(screen.getByRole('button', { name: 'Bump to 1.0.1' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save to project' })));
    const doc = selectDoc(useProjectStore.getState())!;
    expect(doc.scoped.parts).toHaveLength(1);
    expect(doc.scoped.parts[0]).toMatchObject({
      id: 'acme.saddle',
      version: '1.0.1',
      scope: 'project',
      tables: [{ name: 'dims', keyInput: 'OD', rows: [{ key: 2000, values: { web_t: 10 } }] }],
    });
    expect(screen.getByText('Saved acme.saddle 1.0.1 to the project.')).toBeTruthy();
  });

  it('asks before closing with unsaved changes', () => {
    let closed = 0;
    render(<PartTablesDialog part={SADDLE} layer="library" onClose={() => (closed += 1)} />);
    fireEvent.click(screen.getByRole('button', { name: 'New table' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
    expect(closed).toBe(0);
    expect(screen.getByText('Unsaved changes. Close without saving?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(closed).toBe(1);
  });

  it('opens from the library dialog for one ticked part', async () => {
    await lib!.savePart(SADDLE);
    useUiStore.setState({ libraryOpen: true });
    render(<LibraryDialog />);
    const edit = () => screen.getByRole('button', { name: 'Edit lookup tables…' }) as HTMLButtonElement;
    expect(edit().disabled).toBe(true);
    const grid = screen.getByRole('grid', { name: /by scope/ });
    const row = within(grid)
      .getAllByRole('row')
      .find((r) => within(r).queryByText('acme.saddle') !== null)!;
    const cell = within(row).getAllByRole('gridcell')[0]!;
    fireEvent.mouseDown(cell);
    fireEvent.keyDown(cell, { key: ' ' });
    expect(edit().disabled).toBe(false);
    fireEvent.click(edit());
    expect(within(dialog()).getByText('Lookup tables: ACME saddle')).toBeTruthy();
  });
});
