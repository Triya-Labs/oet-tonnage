// "My parts" in the data book: what is listed, using a part in all projects, opening it, and what may be deleted.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withRow } from '../customparts/project';
import { useCustomPartStore } from '../customparts/store';
import { testPart, testSpec } from '../library/fixtures';
import { openTonnageDb, saveProject } from '../store/db';
import { useEvaluationStore } from '../store/evaluation';
import { startLibrary, useLibraryStore, type Library } from '../store/library';
import { configureProjectStore, newId, selectDoc, useProjectStore } from '../store/project';
import { startSession, type Session } from '../store/session';
import { useUiStore } from '../store/ui';
import DataBook from './DataBook';
import { MY_PARTS } from './ownParts';

let lib: Library;
let session: Session;
const project = () => useProjectStore.getState();
const doc = () => selectDoc(project())!;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  configureProjectStore({ now: () => Date.parse('2026-12-28T10:00:00Z'), newId: () => crypto.randomUUID() });
  project().close();
  useEvaluationStore.setState({ env: { datasets: { datasets: new Map() }, parts: { builtin: [] } } });
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '');
  };
  session = startSession({ delayMs: 0, storage: undefined });
  lib = startLibrary({ createChannel: () => undefined });
  await Promise.all([session.ready, lib.ready]);
});
afterEach(async () => {
  cleanup();
  lib.stop();
  await session.stop();
});

const open = () => {
  useUiStore.getState().openDataBook(MY_PARTS);
  render(<DataBook />);
};
const parts = () => within(screen.getByTestId('my-parts'));
const rows = () =>
  parts()
    .queryAllByRole('row')
    .slice(1)
    .map((r) => within(r).getByRole('rowheader').textContent);
const press = (name: string) => act(async () => fireEvent.click(parts().getByRole('button', { name })));
const scope = (value: 'project' | 'all') =>
  fireEvent.change(screen.getByLabelText('My changes apply to'), { target: { value } });
/** A project with the lug on V-101 and a pad that is not used. */
const start = () => {
  project().newProject('P');
  const equipmentId = project().addEquipment();
  project().edit((d) =>
    withRow(
      {
        ...d,
        equipment: d.equipment.map((e) => ({ ...e, tag: 'V-101' })),
        scoped: { ...d.scoped, parts: [testPart(), testPart({ id: 'acme.pad', name: 'ACME pad' })] },
      },
      { equipmentId, section: 'attachments', rowId: newId() },
      testPart(),
    ),
  );
};

describe('my parts', () => {
  it('lists the parts of the project, and one goes to all projects', async () => {
    start();
    open();
    expect(rows()).toEqual(['ACME lug', 'ACME pad']);
    const lug = parts().getByRole('row', { name: /ACME lug/ });
    expect(within(lug).getByText('Welded outside')).toBeTruthy();
    expect(within(lug).getByText('V-101')).toBeTruthy();
    await press('Use in all my projects: ACME lug');
    await waitFor(() => expect(useLibraryStore.getState().parts.map((p) => p.id)).toEqual(['acme.lug']));
    expect(parts().queryByRole('button', { name: 'Use in all my projects: ACME lug' })).toBeNull();
    scope('all');
    expect(rows()).toEqual(['ACME lug']);
  });

  it('opens a part on its own sheet, with the equipment it is used on', async () => {
    start();
    open();
    await press('Open ACME lug');
    expect(useUiStore.getState().dataBook).toBeNull();
    expect(useCustomPartStore.getState().open).toMatchObject({
      id: 'acme.lug',
      equipmentId: doc().equipment[0]!.id,
    });
    useCustomPartStore.setState({ open: null });
  });

  it('deletes a part that is not used, with a way back, and keeps one that is', async () => {
    start();
    open();
    await press('Delete ACME lug');
    await press('Yes, delete');
    expect(parts().getByRole('status').textContent).toBe(
      'It is still used in V-101. Take it out there first.',
    );
    await press('Delete ACME pad');
    await press('Yes, delete');
    expect(rows()).toEqual(['ACME lug']);
    await press('Undo');
    expect(rows()).toEqual(['ACME lug', 'ACME pad']);
  });

  it('a part for all projects stays while another project needs it', async () => {
    start();
    await lib.savePart(testPart());
    await lib.savePart(testPart({ version: '1.1.0' }));
    // The other project uses the shared part and has no copy of its own.
    project().edit((d) => ({ ...d, name: 'Other job', scoped: { ...d.scoped, parts: [] } }));
    const db = await openTonnageDb();
    await saveProject(db, doc(), { now: Date.now() });
    project().newProject('P');
    open();
    scope('all');
    expect(rows()).toEqual(['ACME lug']);
    await press('Delete ACME lug');
    await press('Yes, delete');
    await waitFor(() => expect(parts().getByRole('status').textContent).toMatch(/still used in Other job/));
    await db.delete('projects', (await db.getAll('projects')).find((p) => p['name'] === 'Other job')!.id);
    await press('Delete ACME lug');
    await press('Yes, delete');
    await waitFor(() => expect(useLibraryStore.getState().parts).toEqual([]));
    expect(parts().getByText(/^Nothing here yet/)).toBeTruthy();
  });

  it('lists grades that came with a file, and keeps one that is in use', async () => {
    project().newProject('P');
    project().edit((d) => ({
      ...d,
      settings: { ...d.settings, formDefaults: { ...d.settings.formDefaults, plate: 'acme.cs-plate' } },
      scoped: { ...d.scoped, specs: [testSpec(), testSpec({ id: 'acme.other', name: 'ACME other' })] },
    }));
    open();
    await press('Use in all my projects: ACME other');
    await waitFor(() => expect(useLibraryStore.getState().specs.map((s) => s.id)).toEqual(['acme.other']));
    await press('Delete ACME CS plate');
    await press('Yes, delete');
    expect(parts().getByRole('status').textContent).toMatch(/still used in P/);
    await press('Delete ACME other');
    await press('Yes, delete');
    expect(doc().scoped.specs.map((s) => s.id)).toEqual(['acme.cs-plate']);
  });
});
