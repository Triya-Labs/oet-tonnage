// Session-only "hide sample notes" switch (ADR-0105); nothing is persisted.
let hidden = false;
const listeners = new Set<() => void>();

export const subscribeNotes = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const notesHidden = () => hidden;
export function setNotesHidden(v: boolean): void {
  hidden = v;
  listeners.forEach((fn) => fn());
}
