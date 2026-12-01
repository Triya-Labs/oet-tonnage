// Part editor session (PRD §12.6, ADR-0050): the draft part with its own undo history (the project's undo is not
// touched while authoring), the test-harness values ("evaluate at shell ID = 3000"), the selected primitive and
// the preview view. Not persisted: a draft lives until it is saved or the editor is closed.
import type { Binding, BindingValues, Part, PartLayer } from '@oet/tonnage-core';
import { create } from 'zustand';
import { canRedo, canUndo, commit, createHistory, redo, undo, type History } from '../store/history';
import { newPart } from './authoring';
import type { PreviewView } from './preview';

export interface Harness {
  /** Instance qty (multiplies every primitive). */
  qty: number;
  /** Values of the bound equipment properties; a missing one falls back to the input default with a warning. */
  bindings: BindingValues;
}

/** Where the draft came from or was last saved: a new part, or an id + version in a layer. */
export type DraftOrigin = { layer: 'new' } | { layer: PartLayer; id: string; version: string };

export interface PartEditorSession {
  history: History<Part>;
  origin: DraftOrigin;
  /** The draft as last opened or saved, for the unsaved-changes check. */
  saved: Part;
  harness: Harness;
  selectedId: string | undefined;
  view: PreviewView;
}

export interface OpenOptions {
  /** Part to edit (a copy is edited); absent → a new part. */
  part?: Part;
  /** Layer the part was opened from (builtin, pack, library, project). */
  layer?: PartLayer;
  /** Ids already used, so a new part gets a unique id. */
  takenIds?: readonly string[];
  /** Harness binding values to start from, normally the open equipment's (`bodyBindings`). */
  bindings?: BindingValues;
}

interface PartEditorState {
  session: PartEditorSession | null;
  canUndo: boolean;
  canRedo: boolean;
  open: (o?: OpenOptions) => void;
  close: () => void;
  /** Replace the draft; the same `key` within a second is one undo step. */
  edit: (next: Part, key?: string) => void;
  undo: () => void;
  redo: () => void;
  setHarness: (patch: Partial<Harness>) => void;
  setBinding: (binding: Binding, value: number | undefined) => void;
  select: (primitiveId: string | undefined) => void;
  setView: (view: PreviewView) => void;
  /** The draft was saved to `layer`: it is clean and now comes from there. */
  markSaved: (layer: 'project' | 'library') => void;
}

let deps = { now: () => Date.now() };
/** Tests inject the clock. */
export function configurePartEditor(next: { now: () => number }): void {
  deps = next;
}

export function isDirty(session: PartEditorSession): boolean {
  return session.history.present !== session.saved;
}

const flags = (h: History<Part>) => ({ canUndo: canUndo(h), canRedo: canRedo(h) });

export const usePartEditorStore = create<PartEditorState>()((set, get) => {
  const update = (fn: (s: PartEditorSession) => PartEditorSession) => {
    const s = get().session;
    if (!s) return;
    const next = fn(s);
    set({ session: next, ...flags(next.history) });
  };
  return {
    session: null,
    canUndo: false,
    canRedo: false,
    open: (o = {}) => {
      const part = o.part ?? newPart(o.takenIds ?? []);
      const origin: DraftOrigin =
        o.part && o.layer ? { layer: o.layer, id: o.part.id, version: o.part.version } : { layer: 'new' };
      const history = createHistory(part);
      set({
        session: {
          history,
          origin,
          saved: part,
          harness: { qty: 1, bindings: { ...(o.bindings ?? {}) } },
          selectedId: part.primitives[0]?.id,
          view: 'elevation',
        },
        ...flags(history),
      });
    },
    close: () => set({ session: null, canUndo: false, canRedo: false }),
    edit: (next, key) => update((s) => ({ ...s, history: commit(s.history, next, { key, at: deps.now() }) })),
    undo: () => update((s) => ({ ...s, history: undo(s.history) })),
    redo: () => update((s) => ({ ...s, history: redo(s.history) })),
    setHarness: (patch) => update((s) => ({ ...s, harness: { ...s.harness, ...patch } })),
    setBinding: (binding, value) =>
      update((s) => {
        const bindings = { ...s.harness.bindings };
        if (value === undefined || !Number.isFinite(value)) delete bindings[binding];
        else bindings[binding] = value;
        return { ...s, harness: { ...s.harness, bindings } };
      }),
    select: (selectedId) => update((s) => (s.selectedId === selectedId ? s : { ...s, selectedId })),
    setView: (view) => update((s) => ({ ...s, view })),
    markSaved: (layer) =>
      update((s) => {
        const p = s.history.present;
        return { ...s, saved: p, origin: { layer, id: p.id, version: p.version } };
      }),
  };
});
