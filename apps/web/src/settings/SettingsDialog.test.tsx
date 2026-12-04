import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMeta, openTonnageDb } from '../store/db';
import { useEvaluationStore } from '../store/evaluation';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { startProjectFiles, useProjectFilesStore } from '../store/projectFiles';
import { startSession, type Session } from '../store/session';
import { useUiStore } from '../store/ui';
import { WIPE_PHRASE } from './danger';
import { appReloader } from './reloader';
import { SettingsDialog } from './SettingsDialog';

let session: Session | undefined;
let stopFiles: (() => Promise<void> | void) | undefined;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  configureProjectStore({ now: () => Date.parse('2026-12-01T10:00:00Z'), newId: () => crypto.randomUUID() });
  useProjectStore.getState().close();
  useUiStore.setState({ theme: 'light', style: 'drafting', defaultUnitSystem: 'metric', settingsOpen: true });
  useEvaluationStore.setState({ env: null });
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '');
  };
  session = startSession({ delayMs: 0, storage: undefined });
  await session.ready;
});
afterEach(async () => {
  cleanup();
  await stopFiles?.();
  stopFiles = undefined;
  await session?.stop();
  session = undefined;
});

describe('SettingsDialog', () => {
  it('sets the theme and the default unit system', () => {
    render(<SettingsDialog />);
    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'dark' } });
    fireEvent.change(screen.getByLabelText('Unit system for new projects'), {
      target: { value: 'imperial' },
    });
    expect(useUiStore.getState().theme).toBe('dark');
    expect(useUiStore.getState().defaultUnitSystem).toBe('imperial');
  });

  it('lists the four styles with a description each, Drafting sheet selected, and sets the style', () => {
    render(<SettingsDialog />);
    const group = screen.getByRole('group', { name: 'Style' });
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((r) => r.labels?.[0]?.textContent)).toEqual([
      'Drafting sheet',
      'Instrument panel',
      'Workshop ticket',
      'Professional',
    ]);
    // Each card says what the style looks like (ADR-0113); the sentence is the radio's description, not its name.
    const professional = within(group).getByRole('radio', { name: 'Professional' });
    const describedBy = (r: HTMLElement) => document.getElementById(r.getAttribute('aria-describedby') ?? '');
    expect(describedBy(professional)?.textContent).toMatch(/blue and white.*Larger text/);
    for (const r of radios) expect(describedBy(r)?.textContent?.length).toBeGreaterThan(20);
    expect((within(group).getByRole('radio', { name: 'Drafting sheet' }) as HTMLInputElement).checked).toBe(
      true,
    );
    fireEvent.click(professional);
    expect(useUiStore.getState().style).toBe('professional');
    fireEvent.click(within(group).getByRole('radio', { name: 'Workshop ticket' }));
    expect(useUiStore.getState().style).toBe('workshop');
  });

  it('saves the profile that reports and packages use, and needs a name', async () => {
    const files = startProjectFiles({ delayMs: 0 });
    stopFiles = files.stop;
    await files.ready;
    render(<SettingsDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(screen.getByText('Enter a name to save the profile.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' A. Estimator ' } });
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'EPC Ltd' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(screen.getByText('Profile saved.')).toBeTruthy());
    expect(useProjectFilesStore.getState().profile).toEqual({ name: 'A. Estimator', company: 'EPC Ltd' });
    const db = await openTonnageDb();
    expect(await getMeta(db, 'profile')).toEqual({ name: 'A. Estimator', company: 'EPC Ltd' });
  });

  it('lists the loaded datasets with their versions', () => {
    const ds = {
      name: 'pipe.b36',
      group: 'pipe',
      version: '1.0.0',
      kind: 'computed' as const,
      source: 'ASME B36.10M',
      columns: [],
      rows: new Map([['a', { key: 'a', index: 0, values: {}, meta: {} }]]),
    };
    useEvaluationStore.setState({
      env: { datasets: { datasets: new Map([['pipe.b36', ds]]) } },
    });
    render(<SettingsDialog />);
    const table = screen.getByTestId('settings-datasets');
    const row = within(table).getByRole('row', { name: /pipe\.b36/ });
    expect(within(row).getByText('1.0.0')).toBeTruthy();
    expect(within(row).getByText('computed')).toBeTruthy();
  });

  it('wipes only after the export tick and the typed phrase, then reloads', async () => {
    const reload = vi.spyOn(appReloader, 'reload').mockImplementation(() => {});
    act(() => {
      useProjectStore.getState().newProject('Alpha');
    });
    await session?.flush();
    render(<SettingsDialog />);
    expect(screen.queryByRole('button', { name: 'Wipe all data' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Wipe all data…' }));
    const wipe = screen.getByRole('button', { name: 'Wipe all data' }) as HTMLButtonElement;
    expect(wipe.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(`Type "${WIPE_PHRASE}" to confirm`), {
      target: { value: WIPE_PHRASE },
    });
    expect(wipe.disabled).toBe(true); // still needs the export tick
    fireEvent.click(screen.getByRole('checkbox'));
    expect(wipe.disabled).toBe(false);
    fireEvent.click(wipe);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(selectDoc(useProjectStore.getState())).toBeNull();
    const db = await openTonnageDb();
    expect(await db.getAll('projects')).toEqual([]);
    reload.mockRestore();
  });

  it('offers to export the open project before wiping', () => {
    act(() => {
      useProjectStore.getState().newProject('Alpha');
    });
    render(<SettingsDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'Wipe all data…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export the open project first…' }));
    expect(useUiStore.getState().settingsOpen).toBe(false);
  });
});
