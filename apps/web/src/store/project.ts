// The open project (ARCHITECTURE §5, ADR-0028): one in-memory `ProjectDoc`, edited by immutable updates,
// with an undo/redo history of documents. Evaluation and persistence watch this store from outside
// (./session.ts, ./evaluation.ts); the store itself does no I/O and computes no weight.
import {
  createIdFactory,
  type DatasetOverride,
  type Element,
  type Equipment,
  type MaterialSpec,
  type Part,
  type ProjectDoc,
  type RateCard,
} from '@oet/tonnage-core';
import { create } from 'zustand';
import { createEquipment, createProject, nextTag } from './defaults';
import { useLibraryStore } from './library';
import { useUiStore } from './ui';
import { canRedo, canUndo, commit, createHistory, redo, undo, type History } from './history';

/** Equipment editor tabs (PRD §22), in display order. */
export const EDITOR_TABS = [
  'elements',
  'custom',
  'exchanger',
  'tank',
  'nozzles',
  'supports',
  'internals',
  'piping',
  'platforms',
  'insulation',
  'attachments',
  'settings',
] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];

/**
 * The tabs an equipment shows: the Exchanger tab only for an exchanger body (ADR-0058); a tank has the Tank tab
 * instead of Elements (ADR-0077: it has no element stack, and the Tank tab carries the liquids panel).
 */
export const tabsFor = (equipment: Equipment | null | undefined): readonly EditorTab[] => {
  const kind = equipment?.body.kind;
  const rest = EDITOR_TABS.filter((tab) => !['elements', 'exchanger', 'tank', 'custom'].includes(tab));
  if (kind === 'tank') return ['tank', ...rest];
  // A custom body has no element stack: the Lump weights tab stands where Elements would (ADR-0081).
  if (kind === 'custom') return ['custom', ...rest];
  return ['elements', ...(kind === 'exchanger' ? (['exchanger'] as const) : []), ...rest];
};

/** List sections of an equipment that the section tabs edit as whole row arrays. */
export type SectionKey = 'internals' | 'platforms' | 'piping' | 'insulation' | 'lining' | 'attachments';

export interface ProjectStoreDeps {
  /** Clock, ms since the epoch. */
  now: () => number;
  /** New UUID v7. */
  newId: () => string;
}

const browserDeps = (): ProjectStoreDeps => {
  const now = () => Date.now();
  return {
    now,
    newId: createIdFactory({ now, randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)) }),
  };
};

let deps: ProjectStoreDeps = browserDeps();

/** Replaces the clock and id source (tests). */
export function configureProjectStore(next: ProjectStoreDeps): void {
  deps = next;
}

/** Runs on every edited document before it is stored; `./evaluation.ts` sets it once the tables are loaded. */
type Settle = (before: ProjectDoc, after: ProjectDoc) => ProjectDoc;
let settle: Settle | undefined;

export function setProjectSettler(next: Settle | undefined): void {
  settle = next;
}

/** A new UUID v7 from the store's id source (DATA-MODEL §1: the app mints v7). */
export function mintId(): string {
  return deps.newId();
}

export interface ProjectState {
  history: History<ProjectDoc> | null;
  canUndo: boolean;
  canRedo: boolean;
  selectedEquipmentId: string | null;
  activeTab: EditorTab;

  /** Opens `doc` with a fresh history; selects its first equipment. */
  open: (doc: ProjectDoc) => void;
  close: () => void;
  /** Creates, opens and returns a new project. */
  newProject: (name: string, unitSystem?: ProjectDoc['unitSystem']) => ProjectDoc;
  /**
   * Applies `recipe` to the open project as one undo step (or merged into the previous step when `key`
   * repeats within a second). A recipe that returns its input changes nothing.
   */
  edit: (recipe: (doc: ProjectDoc) => ProjectDoc, key?: string) => void;
  undo: () => void;
  redo: () => void;
  /**
   * Replaces the open project with `doc` and starts a fresh undo history, keeping the selection and tab. Used
   * when issuing a revision (ADR-0033): an issued snapshot must not be undone silently. Ignored for another
   * project's document.
   */
  checkpoint: (doc: ProjectDoc) => void;
  renameProject: (name: string) => void;
  /** Sets the project's display units (ADR-0096); storage stays SI. One undo step. */
  setUnitSystem: (unitSystem: ProjectDoc['unitSystem']) => void;
  /** Adds a blank equipment (to `subCategoryId`, else the selected equipment's, else the first) and selects it. */
  addEquipment: (subCategoryId?: string) => string;
  /** Appends a complete equipment (the quick-start dialog), selects it and opens its Elements tab. */
  /** Adds an equipment (one undo step), with project-scoped parts and specs it needs (a user template's). */
  insertEquipment: (
    equipment: Equipment,
    scoped?: { parts?: readonly Part[]; specs?: readonly MaterialSpec[] },
  ) => void;
  updateEquipment: (id: string, patch: Partial<Omit<Equipment, 'id'>>, key?: string) => void;
  /**
   * Replaces one equipment with `recipe(equipment)` as one undo step (the Nozzles, Supports and Settings
   * tabs, which also remove optional keys). A recipe that returns its input changes nothing.
   */
  editEquipment: (id: string, recipe: (equipment: Equipment) => Equipment, key?: string) => void;
  /**
   * Replaces the element stack of a vessel or exchanger body (the Elements tab, one call per table action).
   * Ignored for other bodies.
   */
  setElements: (id: string, elements: Element[], key?: string) => void;
  /**
   * Replaces the rows of one list section of an equipment (piping, insulation, lining, attachments: the
   * section tabs, one call per table action, ADR-0040). Unknown equipment is ignored.
   */
  setSectionRows: <K extends SectionKey>(id: string, section: K, rows: Equipment[K], key?: string) => void;
  /**
   * Replaces the project's dataset overrides (`scoped.datasetOverrides`, the project layer of the S table editor,
   * ADR-0089) as one undo step. The same array changes nothing.
   */
  setDatasetOverrides: (overrides: readonly DatasetOverride[], key?: string) => void;
  /**
   * Sets the project's rate card (`settings.rateCard`, ADR-0091) as one undo step; `undefined` removes it (the key is
   * deleted, never stored as undefined). The same card changes nothing.
   */
  setRateCard: (card: RateCard | undefined, key?: string) => void;
  removeEquipment: (id: string) => void;
  selectEquipment: (id: string | null) => void;
  setActiveTab: (tab: EditorTab) => void;
}

const flags = (h: History<ProjectDoc> | null) => ({
  canUndo: h !== null && canUndo(h),
  canRedo: h !== null && canRedo(h),
});

export const useProjectStore = create<ProjectState>()((set, get) => {
  const edit: ProjectState['edit'] = (recipe, key) => {
    const h = get().history;
    if (!h) return;
    const edited = recipe(h.present);
    if (edited === h.present) return;
    const next = settle ? settle(h.present, edited) : edited;
    const at = deps.now();
    const stamped = { ...next, updatedAt: new Date(at).toISOString() };
    const history = commit(h, stamped, { key, at });
    set({ history, ...flags(history) });
  };

  return {
    history: null,
    canUndo: false,
    canRedo: false,
    selectedEquipmentId: null,
    activeTab: 'elements',

    open: (doc) => {
      const history = createHistory(doc);
      set({ history, ...flags(history), selectedEquipmentId: doc.equipment[0]?.id ?? null });
    },
    close: () => set({ history: null, canUndo: false, canRedo: false, selectedEquipmentId: null }),
    newProject: (name, unitSystem) => {
      const starting = useLibraryStore.getState().starting?.[0];
      const doc = createProject({
        newId: deps.newId,
        now: new Date(deps.now()).toISOString(),
        name,
        ...(unitSystem ? { unitSystem } : {}),
        ...(starting ? { starting } : {}),
      });
      get().open(doc);
      return doc;
    },
    edit,
    undo: () => {
      const h = get().history;
      if (!h) return;
      const history = undo(h);
      set({ history, ...flags(history) });
    },
    redo: () => {
      const h = get().history;
      if (!h) return;
      const history = redo(h);
      set({ history, ...flags(history) });
    },
    checkpoint: (doc) => {
      const h = get().history;
      if (!h || h.present.id !== doc.id) return;
      const history = createHistory(doc);
      const selected = get().selectedEquipmentId;
      set({
        history,
        ...flags(history),
        selectedEquipmentId: doc.equipment.some((e) => e.id === selected)
          ? selected
          : (doc.equipment[0]?.id ?? null),
      });
    },
    renameProject: (name) => {
      const trimmed = name.trim();
      if (trimmed === '') return;
      edit((doc) => (doc.name === trimmed ? doc : { ...doc, name: trimmed }), 'project:name');
    },
    setUnitSystem: (unitSystem) => {
      edit((doc) => (doc.unitSystem === unitSystem ? doc : { ...doc, unitSystem }), 'project:units');
    },
    addEquipment: (subCategoryId) => {
      const id = deps.newId();
      edit((doc) => {
        const selected = doc.equipment.find((e) => e.id === get().selectedEquipmentId);
        const sub =
          subCategoryId ??
          selected?.subCategoryId ??
          [...doc.subCategories].sort((a, b) => a.order - b.order)[0]?.id;
        if (sub === undefined) return doc;
        const eq = createEquipment({
          newId: () => id,
          subCategoryId: sub,
          tag: nextTag(doc.equipment.map((e) => e.tag)),
        });
        return { ...doc, equipment: [...doc.equipment, eq] };
      });
      set({ selectedEquipmentId: id });
      useUiStore.getState().setListOpen(false);
      return id;
    },
    insertEquipment: (equipment, scoped) => {
      edit((doc) => ({
        ...doc,
        equipment: [...doc.equipment, equipment],
        ...(scoped?.parts?.length || scoped?.specs?.length
          ? {
              scoped: {
                ...doc.scoped,
                parts: [...doc.scoped.parts, ...(scoped.parts ?? [])],
                specs: [...doc.scoped.specs, ...(scoped.specs ?? [])],
              },
            }
          : {}),
      }));
      set({ selectedEquipmentId: equipment.id, activeTab: 'elements' });
      useUiStore.getState().setListOpen(false);
    },
    setElements: (id, elements, key) => {
      edit(
        (doc) => {
          const i = doc.equipment.findIndex((e) => e.id === id);
          const current = doc.equipment[i];
          if (!current || (current.body.kind !== 'vessel' && current.body.kind !== 'exchanger')) return doc;
          if (current.body.elements === elements) return doc;
          const equipment = doc.equipment.slice();
          equipment[i] = { ...current, body: { ...current.body, elements } };
          return { ...doc, equipment };
        },
        key && `equipment:${id}:elements:${key}`,
      );
    },
    setSectionRows: (id, section, rows, key) => {
      edit(
        (doc) => {
          const i = doc.equipment.findIndex((e) => e.id === id);
          const current = doc.equipment[i];
          if (!current || current[section] === rows) return doc;
          const equipment = doc.equipment.slice();
          equipment[i] = { ...current, [section]: rows };
          return { ...doc, equipment };
        },
        key && `equipment:${id}:${section}:${key}`,
      );
    },
    updateEquipment: (id, patch, key) => {
      edit(
        (doc) => {
          const i = doc.equipment.findIndex((e) => e.id === id);
          const current = doc.equipment[i];
          if (!current) return doc;
          const changed = (Object.keys(patch) as (keyof typeof patch)[]).some(
            (k) => !Object.is(current[k], patch[k]),
          );
          if (!changed) return doc;
          const equipment = doc.equipment.slice();
          equipment[i] = { ...current, ...patch } as Equipment;
          return { ...doc, equipment };
        },
        key && `equipment:${id}:${key}`,
      );
    },
    editEquipment: (id, recipe, key) => {
      edit(
        (doc) => {
          const i = doc.equipment.findIndex((e) => e.id === id);
          const current = doc.equipment[i];
          if (!current) return doc;
          const next = recipe(current);
          if (next === current) return doc;
          const equipment = doc.equipment.slice();
          equipment[i] = next;
          return { ...doc, equipment };
        },
        key && `equipment:${id}:${key}`,
      );
    },
    setDatasetOverrides: (overrides, key) => {
      edit(
        (doc) =>
          doc.scoped.datasetOverrides === overrides
            ? doc
            : { ...doc, scoped: { ...doc.scoped, datasetOverrides: [...overrides] } },
        key && `scoped:datasetOverrides:${key}`,
      );
    },
    setRateCard: (card, key) => {
      edit(
        (doc) => {
          if (doc.settings.rateCard === card) return doc;
          const { rateCard: _drop, ...rest } = doc.settings;
          return { ...doc, settings: card === undefined ? rest : { ...rest, rateCard: card } };
        },
        key && `settings:rateCard:${key}`,
      );
    },
    removeEquipment: (id) => {
      const doc = get().history?.present;
      const i = doc?.equipment.findIndex((e) => e.id === id) ?? -1;
      if (!doc || i < 0) return;
      edit((d) => ({ ...d, equipment: d.equipment.filter((e) => e.id !== id) }));
      if (get().selectedEquipmentId === id) {
        const neighbour = doc.equipment[i + 1] ?? doc.equipment[i - 1];
        set({ selectedEquipmentId: neighbour?.id ?? null });
      }
    },
    selectEquipment: (id) => set({ selectedEquipmentId: id }),
    setActiveTab: (tab) => set({ activeTab: tab }),
  };
});

/** The open project, or null. */
export const selectDoc = (s: ProjectState): ProjectDoc | null => s.history?.present ?? null;

/** The selected equipment if it still exists in the open project (undo can remove it). */
export const selectEquipment = (s: ProjectState): Equipment | null =>
  s.history?.present.equipment.find((e) => e.id === s.selectedEquipmentId) ?? null;

/** A new id from the store's id source (UUID v7 in the browser, injected in tests). */
export function newId(): string {
  return deps.newId();
}
