import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_STYLE,
  resolveStyle,
  resolveTheme,
  UI_SCHEMA_VERSION,
  UI_STORAGE_KEY,
  useUiStore,
} from './ui';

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
      state: { theme: 'dark', style: 'drafting', defaultUnitSystem: 'metric', tourDone: false },
      version: UI_SCHEMA_VERSION,
    });
  });
});

describe('style preference (ADR-0100)', () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({ style: DEFAULT_STYLE });
  });

  it('resolves unknown values to Drafting sheet', () => {
    expect(resolveStyle('workshop')).toBe('workshop');
    expect(resolveStyle('professional')).toBe('professional');
    expect(resolveStyle('neon')).toBe('drafting');
    expect(resolveStyle(undefined)).toBe('drafting');
  });

  it('defaults to drafting and persists a change in the store theme-init.js reads', () => {
    expect(useUiStore.getState().style).toBe('drafting');
    useUiStore.getState().setStyle('instrument');
    const saved = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) ?? 'null') as {
      state: { style: string };
      version: number;
    };
    expect(saved.state.style).toBe('instrument');
    expect(saved.version).toBe(1);
  });

  it('reads a store saved before the style existed (or with a bad value) as drafting', async () => {
    localStorage.setItem(
      UI_STORAGE_KEY,
      JSON.stringify({ state: { theme: 'dark', defaultUnitSystem: 'imperial', tourDone: true }, version: 1 }),
    );
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState()).toMatchObject({
      theme: 'dark',
      style: 'drafting',
      defaultUnitSystem: 'imperial',
    });

    localStorage.setItem(
      UI_STORAGE_KEY,
      JSON.stringify({ state: { theme: 'light', style: 'neon' }, version: 1 }),
    );
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().style).toBe('drafting');

    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ state: { style: 'workshop' }, version: 1 }));
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().style).toBe('workshop');

    // ADR-0113: the fourth style is read back like the others (additive value, version stays 1).
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ state: { style: 'professional' }, version: 1 }));
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().style).toBe('professional');
  });
});

describe('tour state', () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({ tourDone: false, tourStep: null, homeOpen: true });
  });
  it('starts at the first step and leaves Home', () => {
    useUiStore.getState().startTour();
    expect(useUiStore.getState()).toMatchObject({ tourStep: 0, homeOpen: false });
  });
  it('moves between steps, never below the first', () => {
    useUiStore.getState().startTour();
    useUiStore.getState().goToTourStep(2, 6);
    expect(useUiStore.getState().tourStep).toBe(2);
    useUiStore.getState().goToTourStep(-1, 6);
    expect(useUiStore.getState().tourStep).toBe(0);
  });
  it('finishing past the last step marks the tour as seen', () => {
    useUiStore.getState().startTour();
    useUiStore.getState().goToTourStep(6, 6);
    expect(useUiStore.getState()).toMatchObject({ tourStep: null, tourDone: true });
  });
  it('dismissing marks it as seen and that survives a reload', () => {
    useUiStore.getState().startTour();
    useUiStore.getState().endTour();
    expect(useUiStore.getState()).toMatchObject({ tourStep: null, tourDone: true });
    const saved = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) ?? 'null') as {
      state: { tourDone: boolean };
    };
    expect(saved.state.tourDone).toBe(true);
  });
});
