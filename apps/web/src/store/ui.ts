// UI preferences that are not project data: theme and the live-panel drawer. Persisted to
// localStorage (not IndexedDB) because the theme must be readable synchronously before first paint
// by public/theme-init.js. Project documents will live in IndexedDB (docs/ARCHITECTURE.md §4).
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

/** Storage key read by public/theme-init.js; change both together. */
export const UI_STORAGE_KEY = 'tonnage.ui';
/** Persisted shape version (every stored document carries one, .claude/rules/web.md). */
export const UI_SCHEMA_VERSION = 1;

interface UiState {
  /** Light is the default (PRD §21); 'system' follows prefers-color-scheme. */
  theme: ThemePreference;
  /** Live-panel drawer, only used at widths ≤1366 px where the panel is not docked. */
  livePanelOpen: boolean;
  /** Project-tree drawer, only used at widths ≤1366 px where the tree is an icon rail. */
  treeOpen: boolean;
  /** Quick-start dialog: open with the sub-category the equipment goes to (undefined → the default). */
  quickStart: { subCategoryId: string | undefined } | null;
  /** Element (or other row) hovered in the sketch or a table, highlighted in both. Not persisted. */
  hoveredRowId: string | undefined;
  toggleTheme: (systemPrefersDark: boolean) => void;
  openQuickStart: (subCategoryId?: string) => void;
  closeQuickStart: () => void;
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
      livePanelOpen: false,
      treeOpen: false,
      quickStart: null,
      hoveredRowId: undefined,
      openQuickStart: (subCategoryId) => set({ quickStart: { subCategoryId }, treeOpen: false }),
      closeQuickStart: () => set({ quickStart: null }),
      setHoveredRowId: (id) => set((s) => (s.hoveredRowId === id ? s : { hoveredRowId: id })),
      toggleTheme: (systemPrefersDark) =>
        set((s) => ({ theme: resolveTheme(s.theme, systemPrefersDark) === 'dark' ? 'light' : 'dark' })),
      setLivePanelOpen: (open) => set({ livePanelOpen: open, ...(open ? { treeOpen: false } : {}) }),
      setTreeOpen: (open) => set({ treeOpen: open, ...(open ? { livePanelOpen: false } : {}) }),
    }),
    {
      name: UI_STORAGE_KEY,
      version: UI_SCHEMA_VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ theme: s.theme }),
    },
  ),
);
