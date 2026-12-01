// Saving a part with edited lookup tables into the open project (ADR-0051). The library side is
// `library().savePart` (ADR-0049).
import type { Part } from '@oet/tonnage-core';
import { useProjectStore } from '../store/project';

/** Writes `part` into the project's scoped parts (same id + version replaced), as one undo step. */
export function savePartToProject(part: Part): void {
  useProjectStore.getState().edit((doc) => {
    const others = doc.scoped.parts.filter((p) => !(p.id === part.id && p.version === part.version));
    return { ...doc, scoped: { ...doc.scoped, parts: [...others, part] } };
  });
}
