import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startEvaluation } from '../store/evaluation';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { App } from './App';

beforeAll(() => {
  // jsdom has no matchMedia; the shell asks it whether the OS prefers dark.
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;
});

describe('workbench shell', () => {
  beforeEach(() => {
    localStorage.clear();
    act(() =>
      useUiStore.setState({
        theme: 'light',
        style: 'drafting',
        livePanelOpen: false,
        treeOpen: false,
        quickStart: null,
      }),
    );
    act(() => useProjectStore.getState().close());
  });
  afterEach(cleanup);

  it('renders the three panes as labelled landmarks', () => {
    render(<App />);
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Project tree' })).toBeTruthy();
    // With no project open the editor's place is the Home screen (PRD §22).
    expect(screen.getByRole('main', { name: 'Home' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Live panel' })).toBeTruthy();
    act(() => {
      useProjectStore.getState().newProject('Test');
    });
    expect(screen.getByRole('main', { name: 'Equipment editor' })).toBeTruthy();
  });

  it('shows the five weights as not computed, never as numbers the UI made up', () => {
    render(<App />);
    for (const id of ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro']) {
      expect(screen.getByTestId(`weight-${id}`).querySelector('dd')?.textContent).toMatch(/^—/);
    }
  });

  it('starts light and the toggle switches <html data-theme> to dark and back', () => {
    render(<App />);
    expect(document.documentElement.dataset['theme']).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('writes the style preference to <html data-style> and follows changes', () => {
    render(<App />);
    expect(document.documentElement.dataset['style']).toBe('drafting');
    act(() => useUiStore.getState().setStyle('workshop'));
    expect(document.documentElement.dataset['style']).toBe('workshop');
    act(() => useUiStore.getState().setStyle('drafting'));
    expect(document.documentElement.dataset['style']).toBe('drafting');
  });

  it('has a unit toggle only with a project open; it switches the project between metric and imperial', () => {
    render(<App />);
    expect(screen.queryByRole('group', { name: 'Units' })).toBeNull();
    act(() => {
      useProjectStore.getState().newProject('Test');
    });
    const group = screen.getByRole('group', { name: 'Units' });
    const metric = within(group).getByRole('button', { name: 'Metric' });
    const imperial = within(group).getByRole('button', { name: 'Imperial' });
    expect(metric.getAttribute('aria-pressed')).toBe('true');
    expect(imperial.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(imperial);
    expect(selectDoc(useProjectStore.getState())!.unitSystem).toBe('imperial');
    expect(within(group).getByRole('button', { name: 'Imperial' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(group).getByRole('button', { name: 'Metric' }));
    expect(selectDoc(useProjectStore.getState())!.unitSystem).toBe('metric');
  });

  it('opens the live-panel drawer from the top bar and closes it with Escape', () => {
    render(<App />);
    const toggle = screen.getByRole('button', { name: 'Show live panel' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide live panel' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Show live panel' })).toBeTruthy();
  });
});

describe('workbench wired to the project store', () => {
  let stopEvaluation: (() => void) | undefined;
  beforeEach(() => {
    let n = 0;
    let clock = Date.parse('2026-12-01T10:00:00Z');
    configureProjectStore({
      now: () => (clock += 5000),
      newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
    });
    act(() => useProjectStore.getState().close());
    act(() =>
      useUiStore.setState({
        theme: 'light',
        style: 'drafting',
        livePanelOpen: false,
        treeOpen: false,
        quickStart: null,
      }),
    );
  });
  afterEach(() => {
    stopEvaluation?.();
    stopEvaluation = undefined;
    cleanup();
  });

  it('creates a project from the empty state and lists its sub-categories in the tree', () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'New project' }));
    const tree = screen.getByRole('navigation', { name: 'Project tree' });
    for (const g of ['Columns', 'Vessels', 'Exchangers', 'Tanks']) {
      expect(within(tree).getByRole('heading', { name: g })).toBeTruthy();
    }
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveProperty('value', 'Untitled project');
  });

  it('adds equipment from the tree, opens it in the editor and edits it with undo/redo', () => {
    render(<App />);
    act(() => void useProjectStore.getState().newProject('P'));
    fireEvent.click(screen.getByRole('button', { name: 'Add an equipment to Vessels' }));
    // The quick-start dialog opens; a blank custom equipment is one click away.
    const dialog = screen.getByRole('dialog', { name: 'New equipment' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Blank custom equipment' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const tag = screen.getByRole('textbox', { name: 'Tag' });
    expect(tag).toHaveProperty('value', 'EQ-1');
    fireEvent.change(tag, { target: { value: 'V-101' } });
    expect(within(screen.getByRole('navigation', { name: 'Project tree' })).getByText('V-101')).toBeTruthy();
    // Ctrl+Z outside a text field undoes the project edit.
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(screen.getByRole('textbox', { name: 'Tag' })).toHaveProperty('value', 'EQ-1');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(screen.getByRole('textbox', { name: 'Tag' })).toHaveProperty('value', 'V-101');
    // The top-bar buttons do the same.
    fireEvent.click(screen.getByRole('button', { name: 'Undo (Ctrl+Z)' }));
    expect(screen.getByRole('textbox', { name: 'Tag' })).toHaveProperty('value', 'EQ-1');
    fireEvent.click(screen.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)' }));
    expect(screen.getByRole('textbox', { name: 'Tag' })).toHaveProperty('value', 'V-101');
  });

  it('creates a vessel with the quick-start dialog: element rows, kernel weights and the sketch', async () => {
    stopEvaluation = startEvaluation({ delayMs: 0 });
    render(<App />);
    act(() => void useProjectStore.getState().newProject('P'));
    fireEvent.click(screen.getByRole('button', { name: 'Add an equipment to Columns' }));
    const dialog = screen.getByRole('dialog', { name: 'New equipment' });
    const create = within(dialog).getByRole('button', { name: 'Create' });
    await waitFor(() => expect(create).toHaveProperty('disabled', false), { timeout: 10_000 });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Tag/ }), { target: { value: 'C-101' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Inside diameter/ }), {
      target: { value: '1800' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Length TL–TL/ }), {
      target: { value: '24000' },
    });
    fireEvent.click(create);
    expect(screen.queryByRole('dialog')).toBeNull();
    const doc = selectDoc(useProjectStore.getState())!;
    expect(doc.equipment.map((e) => [e.tag, e.type])).toEqual([['C-101', 'vessel-vertical']]);
    // Skirt, two heads and a shell, one row each in the Elements grid.
    const grid = screen.getByRole('grid', { name: 'Elements' });
    expect(within(grid).getAllByRole('row')).toHaveLength(5);
    await waitFor(() =>
      expect(screen.getByTestId('weight-fabrication').querySelector('dd')?.getAttribute('data-live')).toBe(
        'true',
      ),
    );
    expect(screen.getByRole('img', { name: 'Elevation sketch of C-101' })).toBeTruthy();
  });

  it('never commits an empty tag or a bad qty, and says what to change', () => {
    render(<App />);
    act(() => {
      useProjectStore.getState().newProject('P');
      useProjectStore.getState().addEquipment();
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Tag' }), { target: { value: ' ' } });
    expect(screen.getByRole('alert').textContent).toBe('Tag cannot be empty.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Qty' }), { target: { value: '0' } });
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toContain(
      'Qty must be a whole number of 1 or more.',
    );
    const eq = selectDoc(useProjectStore.getState())!.equipment[0]!;
    expect(eq.tag).toBe('EQ-1');
    expect(eq.qty).toBe(1);
  });

  it('moves between section tabs with the arrow keys', () => {
    render(<App />);
    act(() => {
      useProjectStore.getState().newProject('P');
      useProjectStore.getState().addEquipment();
    });
    const tabs = screen.getByRole('tablist', { name: 'Equipment sections' });
    expect(within(tabs).getAllByRole('tab')).toHaveLength(9);
    // A blank equipment has a custom body: the Lump weights tab stands where Elements would (ADR-0081).
    const lumps = within(tabs).getByRole('tab', { name: 'Lump weights' });
    expect(lumps.getAttribute('aria-selected')).toBe('true');
    expect(within(tabs).queryByRole('tab', { name: 'Elements' })).toBeNull();
    fireEvent.keyDown(lumps, { key: 'ArrowRight' });
    expect(within(tabs).getByRole('tab', { name: 'Nozzles' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs, { key: 'End' });
    expect(within(tabs).getByRole('tab', { name: 'Settings' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('tab-settings');
  });

  it('shows the kernel weights of the selected equipment in the live panel and the tree', async () => {
    // A custom lump of 2500 kg fabrication only (other buckets 0). The live panel prints the kernel's
    // total for fabrication in t to 2 decimals; the rest stay 0.00 t.
    stopEvaluation = startEvaluation({ delayMs: 0, load: async () => ({ env: {}, diagnostics: [] }) });
    render(<App />);
    act(() => {
      useProjectStore.getState().newProject('P');
      const id = useProjectStore.getState().addEquipment();
      useProjectStore
        .getState()
        .updateEquipment(id, { body: { kind: 'custom', lump: { fabrication: 2500 } } });
    });
    const fabrication = screen.getByTestId('weight-fabrication');
    await waitFor(() => expect(fabrication.querySelector('dd')?.getAttribute('data-live')).toBe('true'));
    const shown = fabrication.querySelector('dd span')!.textContent!;
    const tree = screen.getByRole('navigation', { name: 'Project tree' });
    // Same figure in the tree as in the live panel.
    expect(within(tree).getByTitle('Fabrication weight, total incl. allowance').textContent).toBe(
      shown.trim(),
    );
    expect(screen.getByTestId('weight-empty').querySelector('dd span')!.textContent).toMatch(/^0\.00/);
  });
});
