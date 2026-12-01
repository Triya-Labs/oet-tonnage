import { beforeEach, describe, expect, it } from 'vitest';
import { resolveTheme, UI_SCHEMA_VERSION, UI_STORAGE_KEY, useUiStore } from './ui';

describe('resolveTheme', () => {
  it('uses an explicit preference regardless of the system setting', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
  it('follows the system setting for "system"', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
});

describe('useUiStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({ theme: 'light', livePanelOpen: false });
  });

  it('defaults to the light theme (PRD §21)', () => {
    expect(useUiStore.getState().theme).toBe('light');
  });

  it('toggles between light and dark, resolving "system" first', () => {
    useUiStore.getState().toggleTheme(false);
    expect(useUiStore.getState().theme).toBe('dark');
    useUiStore.getState().toggleTheme(false);
    expect(useUiStore.getState().theme).toBe('light');
    useUiStore.setState({ theme: 'system' });
    useUiStore.getState().toggleTheme(true); // system is dark → explicit light
    expect(useUiStore.getState().theme).toBe('light');
  });

  it('persists only the theme and default units, with a schema version, under the key theme-init.js reads', () => {
    useUiStore.getState().toggleTheme(false);
    useUiStore.getState().setLivePanelOpen(true);
    const saved = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) ?? 'null') as {
      state: Record<string, unknown>;
      version: number;
    };
    expect(saved).toEqual({
      state: { theme: 'dark', defaultUnitSystem: 'metric' },
      version: UI_SCHEMA_VERSION,
    });
  });
});
