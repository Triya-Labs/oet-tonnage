import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { evaluateProject, type ProjectDoc } from '@oet/tonnage-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENV, fixtureProject } from '../reports/__fixtures__/project';
import { useEvaluationStore } from '../store/evaluation';
import { startProjectFiles, useProjectFilesStore, type ProjectFiles } from '../store/projectFiles';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { RevisionsDialog } from './RevisionsDialog';

const T0 = Date.parse('2026-12-01T10:00:00Z');
const loadEnv = () => Promise.resolve({ env: ENV, diagnostics: [] });
const s = () => useProjectStore.getState();

function evaluate(doc: ProjectDoc) {
  useEvaluationStore.setState({ envStatus: 'ready', result: evaluateProject(doc, ENV), evaluated: doc });
}

let closed = 0;
let files: ProjectFiles;
function open() {
  const doc = fixtureProject();
  s().open(doc);
  evaluate(doc);
  const eqId = doc.equipment[0]!.id;
  render(<RevisionsDialog equipmentId={eqId} onClose={() => closed++} loadEnv={loadEnv} now={() => T0} />);
  return { eqId, dialog: screen.getByRole('dialog', { name: 'Revisions · V-101' }) };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  let n = 0;
  configureProjectStore({
    now: () => T0,
    newId: () => `0190a1b2-0000-7000-8000-${(0xe00 + ++n).toString(16).padStart(12, '0')}`,
  });
  closed = 0;
  files = startProjectFiles({ now: () => T0 });
});
afterEach(async () => {
  cleanup();
  s().close();
  await files.stop();
});

describe('RevisionsDialog', () => {
  it('opens on the issue form with rev = working rev and focus in the first field', () => {
    const { dialog } = open();
    const rev = within(dialog).getByRole('textbox', { name: 'Rev' });
    expect((rev as HTMLInputElement).value).toBe('A');
    expect(document.activeElement).toBe(rev);
    expect(
      (within(dialog).getByRole('textbox', { name: 'Next working rev' }) as HTMLInputElement).value,
    ).toBe('B');
    expect(within(dialog).getByText(/No revision issued yet/)).toBeTruthy();
  });

  it('asks for a name before issuing, then issues, lists, verifies and remembers the profile', async () => {
    const { dialog, eqId } = open();
    s().edit((d) => ({ ...d, name: 'Edited' }));
    expect(s().canUndo).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue rev A' }));
    expect(within(dialog).getByText('Required.')).toBeTruthy();
    expect(selectDoc(s())!.snapshots).toHaveLength(0);

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Prepared by' }), {
      target: { value: 'A. Engineer' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason' }), {
      target: { value: 'For enquiry' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Issue rev A' }));
    });
    const doc = selectDoc(s())!;
    expect(doc.snapshots).toHaveLength(1);
    expect(doc.snapshots[0]).toMatchObject({
      rev: 'A',
      reason: 'For enquiry',
      issuedAt: '2026-12-01T10:00:00.000Z',
      preparedBy: { name: 'A. Engineer' },
    });
    expect(doc.equipment.find((e) => e.id === eqId)!.workingRev).toBe('B');
    // Issuing is a checkpoint: undo cannot take the revision back.
    expect(s().canUndo).toBe(false);
    expect(within(dialog).getByRole('status').textContent).toMatch(
      /^Rev A issued\. Working rev is now B\. Content hash sha256-[0-9a-f]{8}…$/,
    );

    const list = within(dialog).getByRole('grid', { name: 'Issued revisions of V-101' });
    expect(within(list).getAllByRole('row')).toHaveLength(2);
    expect(within(list).getByText('Verified')).toBeTruthy();
    // The form moves on to the next rev.
    expect((within(dialog).getByRole('textbox', { name: 'Rev' }) as HTMLInputElement).value).toBe('B');
    await waitFor(() => expect(useProjectFilesStore.getState().profile).toEqual({ name: 'A. Engineer' }));
  });

  it('refuses a rev label already issued as you type', async () => {
    const { dialog } = open();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Prepared by' }), {
      target: { value: 'X' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Issue rev A' }));
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Rev' }), { target: { value: 'A' } });
    expect(within(dialog).getByText('Rev A is already issued for this equipment.')).toBeTruthy();
  });

  it('fills prepared-by from the stored profile', async () => {
    const { dialog } = open();
    await files.ready;
    await act(() => files.saveProfile({ name: 'Stored Person', company: 'EPC' }));
    await waitFor(() =>
      expect((within(dialog).getByRole('textbox', { name: 'Prepared by' }) as HTMLInputElement).value).toBe(
        'Stored Person',
      ),
    );
    expect((within(dialog).getByRole('textbox', { name: 'Company' }) as HTMLInputElement).value).toBe('EPC');
  });

  it('compares the issued revision with the working state', async () => {
    const { dialog, eqId } = open();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Prepared by' }), {
      target: { value: 'X' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Issue rev A' }));
    });
    // Working state: qty 3 (per-unit weights unchanged) and evaluated.
    act(() => s().updateEquipment(eqId, { qty: 3 }));
    act(() => evaluate(selectDoc(s())!));
    expect(within(dialog).getByRole('combobox', { name: 'From' })).toHaveProperty(
      'value',
      selectDoc(s())!.snapshots[0]!.id,
    );
    expect(within(dialog).getByRole('combobox', { name: 'To' })).toHaveProperty('value', 'working');
    expect(
      within(dialog).getByText(
        /^Inputs changed: qty\. 0 added · 0 removed · 0 changed · 4 unchanged lines\.$/,
      ),
    ).toBeTruthy();
    const weights = within(dialog).getByRole('grid', { name: 'Weights per unit, Rev A → B (working)' });
    expect(within(weights).getAllByRole('row')).toHaveLength(6);
    expect(within(dialog).getByText('No line weighs differently.')).toBeTruthy();
  });

  it('closes with Escape and keeps keys away from the workbench', () => {
    const { dialog } = open();
    let reached = 0;
    const onKey = () => reached++;
    window.addEventListener('keydown', onKey);
    fireEvent.keyDown(dialog, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    window.removeEventListener('keydown', onKey);
    expect(reached).toBe(0);
    expect(closed).toBe(1);
  });
});
