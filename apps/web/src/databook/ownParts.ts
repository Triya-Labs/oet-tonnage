// Which parts "My parts" lists, and which projects still need something before it is deleted for all of them.
import type { MaterialSpec, Part, ProjectDoc } from '@oet/tonnage-core';
import { otherStoredProjects } from '../store/session';
import type { BookScope } from './layers';

/** Entry in the list of tables. */
export const MY_PARTS = 'my-parts';

/** Whether something of the project names the grade and it has no copy of its own. */
export const needsGrade = (
  doc: { equipment?: unknown; settings?: unknown; scoped?: unknown },
  id: string,
) => {
  const { specs = [], parts } = (doc.scoped ?? {}) as { specs?: readonly MaterialSpec[]; parts?: unknown };
  return (
    !specs.some((s) => s.id === id) &&
    JSON.stringify([doc.equipment, doc.settings, parts]).includes(JSON.stringify(id))
  );
};

/** Names of the projects of this browser for which `needs` holds, the open one first. */
export async function projectsNeeding(
  open: ProjectDoc | null,
  needs: (doc: Record<string, unknown>) => boolean,
): Promise<string[]> {
  const all = [
    ...(open ? [open as unknown as Record<string, unknown>] : []),
    ...(await otherStoredProjects()),
  ];
  return all.filter(needs).map((d) => String(d['name']));
}

/** The user's parts of a scope: the project's as they are, for all projects the newest of each. */
export function partsOf(scope: BookScope, doc: ProjectDoc | null, kept: readonly Part[]): Part[] {
  const parts =
    scope === 'project' ? (doc?.scoped.parts ?? []) : new Map(kept.map((p) => [p.id, p])).values();
  return [...parts].sort((a, b) => a.name.localeCompare(b.name));
}
