// The data book on screen: typing, putting back, adding a row, a company table, and where a change is kept.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { EvaluationEnvironment } from '@oet/tonnage-core';
import { loadBaseEnvironment } from '../datasets/environment';
import { useEvaluationStore } from '../store/evaluation';
import { writeXlsx } from '../reports/xlsx/writer';
import { startLibrary, useLibraryStore, type Library } from '../store/library';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import DataBook from './DataBook';

let env: EvaluationEnvironment;
let lib: Library | undefined;
const project = () => useProjectStore.getState();
const scoped = () => selectDoc(project())!.scoped;

beforeAll(async () => {
  env = (await loadBaseEnvironment()).env;
});
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  configureProjectStore({ now: () => Date.parse('2026-12-28T10:00:00Z'), newId: () => crypto.randomUUID() });
  project().close();
  useEvaluationStore.setState({ env });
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

const cell = (r: number, c: number) =>
  screen.getByRole('grid').querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)!;
function typeIn(r: number, c: number, text: string) {
  fireEvent.mouseDown(cell(r, c), { button: 0 });
  fireEvent.keyDown(cell(r, c), { key: 'Enter' });
  const input = document.activeElement as HTMLInputElement;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
}
const open = (tableId?: string) => {
  useUiStore.getState().openDataBook(tableId);
  render(<DataBook />);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('the data book', () => {
  it('keeps a typed flange weight for this project, shows the built-in one and puts it back', () => {
    project().newProject('P');
    open();
    expect(screen.getByLabelText('My changes apply to')).toHaveProperty('value', 'project');
    // First table: weld neck flanges; row 0 is 1/2", column 1 class 150, built in as 2 lb = 0.907 kg.
    expect(cell(0, 1).textContent).toBe('0.907');
    typeIn(0, 1, '1.1');
    expect(cell(0, 1).textContent).toBe('was 0.9071.1');
    expect(scoped().datasetOverrides).toMatchObject([
      { dataset: 'flange.texasflange', key: '1/2|150|WN', values: { massKg: 1.1 } },
    ]);
    expect(screen.getByText(/1 value of yours in this table/)).toBeTruthy();
    expect(useLibraryStore.getState().overrides).toEqual([]);
    fireEvent.click(cell(0, 1).querySelector('button')!);
    expect(cell(0, 1).textContent).toBe('0.907');
    expect(scoped().datasetOverrides).toEqual([]);
  });

  it('without a project a change is for all projects, kept in this browser, and can be undone', async () => {
    open();
    const scope = screen.getByLabelText('My changes apply to');
    expect(scope).toHaveProperty('value', 'all');
    expect(within(scope).getByRole('option', { name: 'This project' })).toHaveProperty('disabled', true);
    typeIn(0, 1, '1.1');
    expect(cell(0, 1).textContent).toContain('1.1');
    await waitFor(() => expect(useLibraryStore.getState().overrides).toHaveLength(1));
    fireEvent.keyDown(cell(0, 1), { key: 'z', ctrlKey: true });
    await waitFor(() => expect(useLibraryStore.getState().overrides).toEqual([]));
    expect(cell(0, 1).textContent).toBe('0.907');
  });

  it('passes the changes of a project on to all projects', async () => {
    project().newProject('P');
    open();
    typeIn(0, 1, '1.1');
    fireEvent.click(button('Use them in all my projects'));
    await waitFor(() => expect(useLibraryStore.getState().overrides).toHaveLength(1));
    expect(scoped().datasetOverrides).toEqual([]);
    expect(screen.getByText(/1 of them is set for all your projects/)).toBeTruthy();
  });

  it('a company saddle table: start blank, fill a cell, go back after a question', () => {
    project().newProject('P');
    open('support:saddle');
    fireEvent.click(button('Make a blank table to fill in'));
    expect(cell(0, 1).textContent).toBe('—');
    typeIn(0, 1, '150');
    expect(cell(0, 1).textContent).toBe('150');
    expect(scoped().sizeTables).toMatchObject([{ table: 'saddle_sizes', whole: true }]);
    fireEvent.click(button('Go back to the general sizes'));
    expect(scoped().sizeTables).toHaveLength(1);
    fireEvent.click(button('Yes, drop it'));
    expect(scoped().sizeTables).toBeUndefined();
    fireEvent.click(button('Undo'));
    expect(scoped().sizeTables).toHaveLength(1);
  });

  it('finds a table by name and a row by its first columns, and shows only changed rows', () => {
    project().newProject('P');
    open();
    fireEvent.change(screen.getByLabelText('Find a table or a row'), { target: { value: 'saddle' } });
    fireEvent.click(button('Saddles'));
    expect(screen.getByRole('grid', { name: 'Saddle sizes' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a table or a row'), { target: { value: 'blind, texas' } });
    fireEvent.click(button('Blind, Texas Flange'));
    fireEvent.change(screen.getByLabelText('Find in this table'), { target: { value: '24' } });
    expect(cell(0, 0).textContent).toBe('24"');
    fireEvent.change(screen.getByLabelText('Find in this table'), { target: { value: '' } });
    typeIn(2, 1, '9');
    fireEvent.click(screen.getByLabelText('Only my changes'));
    expect(within(screen.getByRole('grid')).getAllByRole('row')).toHaveLength(2);
  });

  it('finds the table a size is in, and opens it on that row', () => {
    open();
    fireEvent.change(screen.getByLabelText('Find a table or a row'), { target: { value: 'ismc 200' } });
    fireEvent.click(button('Indian ISMC'));
    expect(screen.getByRole('grid').querySelectorAll('tbody tr').length).toBeLessThan(5);
    expect(cell(0, 0).textContent).toBe('ISMC 200');
  });

  it('a new row waits until it has what it needs', () => {
    project().newProject('P');
    open('section.is:ISMC');
    const n = within(screen.getByRole('grid')).getAllByRole('row').length - 1;
    fireEvent.click(button('Add row'));
    expect(screen.getByText('Fill in the marked cells to add this row.')).toBeTruthy();
    typeIn(n, 0, 'ISMC 90');
    expect(scoped().datasetOverrides).toEqual([]);
    typeIn(n, 1, '8');
    expect(scoped().datasetOverrides).toMatchObject([
      { dataset: 'section.is', key: 'ISMC 90', values: { kgPerM: 8 } },
    ]);
  });

  it('reads a workbook: shows what differs, keeps nothing until asked, and can be undone', async () => {
    project().newProject('P');
    open('section.is:ISMC');
    const file = (kg: number | string) =>
      new File(
        [
          writeXlsx([
            {
              name: 'Channels',
              rows: [
                ['Steel sections: Indian ISMC'],
                ['Section', 'Weight per length (kg/m)'],
                ['ISMC 125', kg],
              ],
            },
          ]) as BlobPart,
        ],
        'company.xlsx',
      );
    const read = (f: File) => fireEvent.change(screen.getByTestId('excel-input'), { target: { files: [f] } });
    read(file(13.7));
    const review = await screen.findByTestId('excel-review');
    expect(within(review).getByText('1 value differs.')).toBeTruthy();
    expect(within(review).getByText(/will apply to this project/)).toBeTruthy();
    expect(scoped().datasetOverrides).toEqual([]);
    fireEvent.click(button('Use these values'));
    expect(scoped().datasetOverrides).toMatchObject([{ key: 'ISMC 125', values: { kgPerM: 13.7 } }]);
    fireEvent.click(button('Undo'));
    expect(scoped().datasetOverrides).toEqual([]);

    read(file('heavy'));
    expect(await screen.findByText(/1 cell could not be used/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use these values' })).toBeNull();
    fireEvent.click(within(screen.getByTestId('excel-review')).getByRole('button', { name: 'Close' }));

    read(new File(['size,kg'], 'a.csv'));
    expect((await screen.findByRole('alert')).textContent).toContain('not an Excel workbook');
  });

  it('a nozzle projection for this project, and allowances new projects start with', async () => {
    project().newProject('First');
    open('rules.projection');
    // Row 0: up to 12 inch, 200 mm.
    expect(cell(0, 1).textContent).toBe('200');
    typeIn(0, 1, '180');
    expect(cell(0, 1).textContent).toBe('was 200180');
    expect(selectDoc(project())!.settings.projectionTable[0]).toEqual({ maxNps: 12, projectionMm: 180 });
    fireEvent.click(button('Use them for new projects'));
    await waitFor(() =>
      expect(useLibraryStore.getState().starting).toMatchObject([
        { projectionTable: [{ maxNps: 12, projectionMm: 180 }, { maxNps: 60 }] },
      ]),
    );
    fireEvent.change(screen.getByLabelText('My changes apply to'), { target: { value: 'all' } });
    expect(screen.getByText(/Projects you already have keep their own/)).toBeTruthy();
    const next = project().newProject('Second');
    expect(next.settings.projectionTable[0]).toEqual({ maxNps: 12, projectionMm: 180 });
    expect(next.settings.rateCard).toBeUndefined();
  });
});
