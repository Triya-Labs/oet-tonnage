import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { startSession, type Session } from '../store/session';
import { useUiStore } from '../store/ui';
import { HomeScreen } from './HomeScreen';

let session: Session | undefined;
let clock: number;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  clock = Date.parse('2026-12-01T10:00:00Z');
  let n = 0;
  configureProjectStore({
    now: () => clock,
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  useProjectStore.getState().close();
  useUiStore.setState({ homeOpen: false, defaultUnitSystem: 'metric' });
});
afterEach(async () => {
  cleanup();
  await session?.stop();
  session = undefined;
});

async function boot() {
  session = startSession({ delayMs: 0, now: () => clock, storage: undefined });
  await session.ready;
  return session;
}

/** Stores projects with the given names (oldest first) and leaves none open. */
async function seed(names: string[]) {
  const s = await boot();
  const ids: string[] = [];
  for (const name of names) {
    clock += 60_000;
    ids.push(useProjectStore.getState().newProject(name).id);
    await s.flush();
  }
  act(() => useProjectStore.getState().close());
  return ids;
}

describe('HomeScreen', () => {
  it('tells a first-time user how to start', async () => {
    await boot();
    render(<HomeScreen />);
    expect(await screen.findByText(/No projects in this browser yet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New project' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open a project file/ })).toBeTruthy();
  });

  it('lists recents first, then the rest, newest first, and searches by name', async () => {
    await seed(['Alpha', 'Bravo', 'Charlie', 'Delta']);
    render(<HomeScreen />);
    const recent = await screen.findByRole('region', { name: 'Recent' });
    expect(
      within(recent)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringContaining('Delta'),
      expect.stringContaining('Charlie'),
      expect.stringContaining('Bravo'),
    ]);
    expect(
      within(screen.getByRole('region', { name: 'All projects' })).getAllByRole('listitem'),
    ).toHaveLength(1);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'ALP' },
    });
    const results = screen.getByRole('region', { name: 'Results' });
    expect(within(results).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Recent' })).toBeNull();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'zzz' },
    });
    expect(screen.getByText('No project matches "zzz".')).toBeTruthy();
  });

  it('opens a stored project and leaves Home', async () => {
    const [alpha] = await seed(['Alpha', 'Bravo']);
    useUiStore.setState({ homeOpen: true });
    render(<HomeScreen />);
    fireEvent.click(await screen.findByRole('button', { name: /^Open Alpha/ }));
    await waitFor(() => expect(selectDoc(useProjectStore.getState())?.id).toBe(alpha));
    await waitFor(() => expect(useUiStore.getState().homeOpen).toBe(false));
  });

  it('marks the open project and goes back to it without reloading', async () => {
    await seed(['Alpha']);
    act(() => {
      useProjectStore.getState().newProject('Open one');
    });
    await session?.flush();
    useUiStore.setState({ homeOpen: true });
    render(<HomeScreen />);
    const row = (await screen.findByRole('button', { name: /^Open Open one/ })).closest('li')!;
    expect(row.getAttribute('data-open')).toBe('true');
    expect(within(row).getByText('Open now')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: /^Open Open one/ }));
    expect(useUiStore.getState().homeOpen).toBe(false);
  });

  it('deletes a project only after a second confirmation', async () => {
    await seed(['Alpha', 'Bravo']);
    render(<HomeScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Alpha' }));
    expect(screen.getByRole('button', { name: /^Open Alpha/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Delete Alpha' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Open Alpha/ })).toBeNull());
    expect(screen.getByRole('button', { name: /^Open Bravo/ })).toBeTruthy();
  });

  it('creates a project in the default unit system and leaves Home', async () => {
    await boot();
    useUiStore.setState({ homeOpen: true, defaultUnitSystem: 'imperial' });
    render(<HomeScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }));
    expect(selectDoc(useProjectStore.getState())?.unitSystem).toBe('imperial');
    expect(useUiStore.getState().homeOpen).toBe(false);
  });
});
