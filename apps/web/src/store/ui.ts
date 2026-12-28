// UI preferences that are not project data: theme, style and the live-panel drawer. Persisted to
// localStorage (not IndexedDB) because the theme must be readable synchronously before first paint
// by public/theme-init.js. Project documents will live in IndexedDB (docs/ARCHITECTURE.md §4).
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Units the equipment list offers for design pressures (`list/read.ts`). */
export type PressureUnit = 'bar' | 'kgcm2' | 'mpa' | 'psi';
export type DefaultUnitSystem = 'metric' | 'imperial';
export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
/**
 * Visual style (ADR-0100, ADR-0113): one layout, four skins. Drafting sheet is the default; Professional is the plain,
 * high-contrast blue-and-white skin with larger type for readers who find the drafting look hard to read.
 */
export type StylePreference = 'drafting' | 'instrument' | 'workshop' | 'professional';
export const STYLES: readonly StylePreference[] = ['drafting', 'instrument', 'workshop', 'professional'];
export const DEFAULT_STYLE: StylePreference = 'drafting';

/** Anything that is not a known style (an old or hand-edited store) reads as the default. */
export function resolveStyle(value: unknown): StylePreference {
  return STYLES.includes(value as StylePreference) ? (value as StylePreference) : DEFAULT_STYLE;
}

/** Storage key read by public/theme-init.js; change both together. */
export const UI_STORAGE_KEY = 'tonnage.ui';
/** Persisted shape version (every stored document carries one, .claude/rules/web.md). */
export const UI_SCHEMA_VERSION = 1;

interface UiState {
  /** Light is the default (PRD §21); 'system' follows prefers-color-scheme. */
  theme: ThemePreference;
  /** Visual style (ADR-0100), written to <html data-style> before first paint by public/theme-init.js. */
  style: StylePreference;
  /** Live-panel drawer, only used at widths ≤1366 px where the panel is not docked. */
  livePanelOpen: boolean;
  /** Project-tree drawer, only used at widths ≤1366 px where the tree is an icon rail. */
  treeOpen: boolean;
  /** New projects start in this unit system (PRD §21 universal settings). */
  defaultUnitSystem: DefaultUnitSystem;
  /** The Home screen is shown over the open project (with no project open it is always shown). Not persisted. */
  homeOpen: boolean;
  /** The equipment list stands in the centre instead of the chosen equipment (ADR-0140). Not persisted. */
  listOpen: boolean;
  /** Unit the list shows and reads design pressures in; undefined → bar g, or psi g in an imperial project. */
  pressureUnit: PressureUnit | undefined;
  /** The guided tour has been finished or dismissed; it is offered again only on request. */
  tourDone: boolean;
  /** Step of the running tour, or null. Not persisted. */
  tourStep: number | null;
  /** Settings dialog (gear icon). Not persisted. */
  settingsOpen: boolean;
  /** Library dialog (ADR-0049). Not persisted. */
  libraryOpen: boolean;
  /** Standard packs dialog (ADR-0053). Not persisted. */
  packsOpen: boolean;
  /** The data book (ADR-0124) and the table it opens on, or null. Not persisted. */
  dataBook: { tableId: string | undefined } | null;
  /** The list of attachments and internals (ADR-0137), or null. Not persisted. */
  catalogue: { onlyOpen: boolean } | null;
  /** Quick-start dialog: open with the sub-category the equipment goes to (undefined → the default). */
  quickStart: { subCategoryId: string | undefined } | null;
  /** Quick-thickness helper dialog (PRD §15, ADR-0089): the element it is for. Not persisted. */
  thicknessHelper: { equipmentId: string; elementId: string } | null;
  /** Element (or other row) hovered in the sketch or a table, highlighted in both. Not persisted. */
  hoveredRowId: string | undefined;
  /** The row the user is on in the supports, internals or attachments table; its sizes are under the table. Not persisted. */
  chosenRowId: string | undefined;
  openCatalogue: (onlyOpen?: boolean) => void;
  closeCatalogue: () => void;
  setChosenRowId: (id: string | undefined) => void;
  toggleTheme: (systemPrefersDark: boolean) => void;
  setTheme: (theme: ThemePreference) => void;
  setStyle: (style: StylePreference) => void;
  setDefaultUnitSystem: (system: DefaultUnitSystem) => void;
  setHomeOpen: (open: boolean) => void;
  setListOpen: (open: boolean) => void;
  setPressureUnit: (unit: PressureUnit) => void;
  setSettingsOpen: (open: boolean) => void;
  setLibraryOpen: (open: boolean) => void;
  setPacksOpen: (open: boolean) => void;
  openDataBook: (tableId?: string) => void;
  closeDataBook: () => void;
  startTour: () => void;
  /** Goes to `step`; past the last step (or below 0 → 0) ends the tour. */
  goToTourStep: (step: number, stepCount: number) => void;
  /** Closes the tour and remembers that it was seen. */
  endTour: () => void;
  openQuickStart: (subCategoryId?: string) => void;
  closeQuickStart: () => void;
  openThicknessHelper: (equipmentId: string, elementId: string) => void;
  closeThicknessHelper: () => void;
  setHoveredRowId: (id: string | undefined) => void;
  setLivePanelOpen: (open: boolean) => void;
  setTreeOpen: (open: boolean) => void;
}

export function resolveTheme(pref: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (pref === 'system') return systemPrefersDark ? 'dark' : 'light';
  return pref;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: 'light',
      style: DEFAULT_STYLE,
      defaultUnitSystem: 'metric',
      homeOpen: false,
      listOpen: false,
      pressureUnit: undefined,
      settingsOpen: false,
      libraryOpen: false,
      packsOpen: false,
      dataBook: null,
      tourDone: false,
      tourStep: null,
      livePanelOpen: false,
      treeOpen: false,
      quickStart: null,
      thicknessHelper: null,
      hoveredRowId: undefined,
      catalogue: null,
      chosenRowId: undefined,
      openCatalogue: (onlyOpen = false) => set({ catalogue: { onlyOpen } }),
      closeCatalogue: () => set({ catalogue: null }),
      setChosenRowId: (chosenRowId) => set({ chosenRowId }),
      openQuickStart: (subCategoryId) => set({ quickStart: { subCategoryId }, treeOpen: false }),
      closeQuickStart: () => set({ quickStart: null }),
      openThicknessHelper: (equipmentId, elementId) => set({ thicknessHelper: { equipmentId, elementId } }),
      closeThicknessHelper: () => set({ thicknessHelper: null }),
      setHoveredRowId: (id) => set((s) => (s.hoveredRowId === id ? s : { hoveredRowId: id })),
      setTheme: (theme) => set({ theme }),
      setStyle: (style) => set({ style: resolveStyle(style) }),
      setDefaultUnitSystem: (defaultUnitSystem) => set({ defaultUnitSystem }),
      setHomeOpen: (homeOpen) =>
        set(homeOpen ? { homeOpen, treeOpen: false, livePanelOpen: false } : { homeOpen }),
      setListOpen: (listOpen) =>
        set(listOpen ? { listOpen, homeOpen: false, treeOpen: false, livePanelOpen: false } : { listOpen }),
      setPressureUnit: (pressureUnit) => set({ pressureUnit }),
      setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
      // The library opens over the workbench; opening it from Settings closes Settings.
      setLibraryOpen: (libraryOpen) =>
        set(libraryOpen ? { libraryOpen, settingsOpen: false, packsOpen: false } : { libraryOpen }),
      // Packs open over the workbench too, from Settings or the library dialog.
      setPacksOpen: (packsOpen) =>
        set(packsOpen ? { packsOpen, settingsOpen: false, libraryOpen: false } : { packsOpen }),
      openDataBook: (tableId) =>
        set({ dataBook: { tableId }, settingsOpen: false, libraryOpen: false, packsOpen: false }),
      closeDataBook: () => set({ dataBook: null }),
      startTour: () =>
        set({ tourStep: 0, homeOpen: false, listOpen: false, treeOpen: false, livePanelOpen: false }),
      goToTourStep: (step, stepCount) =>
        set(step >= stepCount ? { tourStep: null, tourDone: true } : { tourStep: Math.max(0, step) }),
      endTour: () => set({ tourStep: null, tourDone: true }),
      toggleTheme: (systemPrefersDark) =>
        set((s) => ({ theme: resolveTheme(s.theme, systemPrefersDark) === 'dark' ? 'light' : 'dark' })),
      setLivePanelOpen: (open) => set({ livePanelOpen: open, ...(open ? { treeOpen: false } : {}) }),
      setTreeOpen: (open) => set({ treeOpen: open, ...(open ? { livePanelOpen: false } : {}) }),
    }),
    {
      name: UI_STORAGE_KEY,
      version: UI_SCHEMA_VERSION,
      storage: createJSONStorage(() => localStorage),
      // `style` was added after the first release of this store (ADR-0100): additive, so the version stays 1 and a
      // stored document without it (or with an unknown value) reads as the default.
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<UiState>),
        style: resolveStyle((persisted as { style?: unknown } | undefined)?.style),
      }),
      partialize: (s) => ({
        theme: s.theme,
        style: s.style,
        defaultUnitSystem: s.defaultUnitSystem,
        tourDone: s.tourDone,
        pressureUnit: s.pressureUnit,
      }),
    },
  ),
);
