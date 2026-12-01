import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
    act(() => useUiStore.setState({ theme: 'light', livePanelOpen: false }));
  });
  afterEach(cleanup);

  it('renders the three panes as labelled landmarks', () => {
    render(<App />);
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Project tree' })).toBeTruthy();
    expect(screen.getByRole('main', { name: 'Equipment editor' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Live panel' })).toBeTruthy();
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
