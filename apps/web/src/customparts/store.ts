// The custom part sheet that is open (M9 step 4). The part itself is in the project (`project.ts`); this only says which
// one is shown and for which row of which equipment.
import type { Part, PartInstance } from '@oet/tonnage-core';
import { create } from 'zustand';
import { library, useLibraryStore } from '../store/library';
import { newId, selectDoc, useProjectStore } from '../store/project';
import {
  findPart,
  isUntouched,
  newOwnPart,
  withPartChanged,
  withSeparateCopy,
  versionForAll,
  withUse,
  withVersion,
  withoutPart,
  type Section,
  type Spot,
} from './project';

export interface OpenPart {
  id: string;
  version: string;
  /** Equipment whose sizes and materials the part is weighed with. */
  equipmentId: string;
  /** The row it was opened from; absent for a part that is not on this equipment yet. */
  spot?: Spot;
}

interface CustomPartState {
  open: OpenPart | null;
  /** A new part on the equipment, and its row. */
  build: (equipmentId: string, section: Section) => void;
  show: (part: Pick<Part, 'id' | 'version'>, equipmentId: string, spot?: Spot) => void;
  close: () => void;
  /** Changes the open part; the same `key` within a second is one undo step. */
  edit: (recipe: (part: Part) => Part, key?: string) => void;
  /** Changes the row the part was opened from. */
  editUse: (
    change: { instance?: (p: PartInstance) => PartInstance; siteFitted?: boolean },
    key?: string,
  ) => void;
  makeCopy: () => void;
  /** Rejects when the browser cannot store it. */
  saveForAll: () => Promise<void>;
}

const project = () => useProjectStore.getState();
const kept = () => useLibraryStore.getState().parts;

/** Copies a part of the project to all projects, and says under which version. Rejects when it cannot be stored. */
export async function keepForAll(part: Part): Promise<string> {
  const doc = selectDoc(project());
  const lib = library();
  if (!doc || !lib) throw new Error('');
  const version = versionForAll(doc, part, kept());
  // Stored first: the project only moves to the new version once every project can have it.
  await lib.savePart({ ...part, version, scope: 'library' });
  if (version !== part.version) project().edit((now) => withVersion(now, part, version));
  return version;
}

export const useCustomPartStore = create<CustomPartState>()((set, get) => {
  const current = (): Part | undefined => {
    const { open } = get();
    const doc = selectDoc(project());
    return open && doc ? findPart(doc, kept(), open) : undefined;
  };
  return {
    open: null,
    build: (equipmentId, section) => {
      const doc = selectDoc(project());
      if (!doc) return;
      const spot: Spot = { equipmentId, section, rowId: newId() };
      const made = newOwnPart(doc, spot, newId());
      project().edit(() => made.doc);
      set({ open: { id: made.part.id, version: made.part.version, equipmentId, spot } });
    },
    show: ({ id, version }, equipmentId, spot) =>
      set({ open: { id, version, equipmentId, ...(spot ? { spot } : {}) } }),
    close: () => {
      const part = current();
      if (part && isUntouched(part)) project().edit((doc) => withoutPart(doc, part));
      set({ open: null });
    },
    edit: (recipe, key) => {
      const part = current();
      if (part)
        project().edit((doc) => withPartChanged(doc, part, recipe(part)), key && `part:${part.id}:${key}`);
    },
    editUse: (change, key) => {
      const spot = get().open?.spot;
      if (spot) project().edit((doc) => withUse(doc, spot, change), key && `use:${spot.rowId}:${key}`);
    },
    makeCopy: () => {
      const { open } = get();
      const doc = selectDoc(project());
      const part = current();
      if (!open || !doc || !part) return;
      const made = withSeparateCopy(doc, open.spot, part, newId());
      project().edit(() => made.doc);
      set({ open: { ...open, id: made.part.id, version: made.part.version } });
    },
    saveForAll: async () => {
      const { open } = get();
      const part = current();
      if (!open || !part) throw new Error('');
      set({ open: { ...open, version: await keepForAll(part) } });
    },
  };
});
