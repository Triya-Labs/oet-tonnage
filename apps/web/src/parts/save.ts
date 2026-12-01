// Saving an authored part (PRD §12.4, ADR-0050): to the open project (`ProjectDoc.scoped.parts`, through the
// project store, one undo step) or to the user library through a sink the library store registers
// (`registerLibraryPartSink`, M4 item 2). The kernel checks the part first (`parsePart`); a part with errors is
// never saved.
import { parsePart, type Diagnostic, type Part, type ProjectDoc } from '@oet/tonnage-core';
import { useSyncExternalStore } from 'react';
import { t } from '../app/i18n';
import { selectDoc, useProjectStore } from '../store/project';
import { tablesForSave } from '../tables/model';

export type PartSaveScope = 'project' | 'library';

/** What the user library offers the editor. Registered once the library store has started. */
export interface LibraryPartSink {
  /** Stores a copy (scope `library`); the same id + version replaces the stored one. */
  save(part: Part): Promise<void>;
  /** Versions of `id` in the library, ascending. */
  versions(id: string): string[];
}

let sink: LibraryPartSink | undefined;
const listeners = new Set<() => void>();

/** Register (or with `undefined`, remove) the library sink; the editor shows "Save to library" while one is set. */
export function registerLibraryPartSink(next: LibraryPartSink | undefined): void {
  sink = next;
  for (const l of listeners) l();
}

export function libraryPartSink(): LibraryPartSink | undefined {
  return sink;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The registered library sink, re-rendering when it changes. */
export function useLibraryPartSink(): LibraryPartSink | undefined {
  return useSyncExternalStore(subscribe, libraryPartSink, libraryPartSink);
}

export type SaveOutcome =
  { ok: true; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[]; error?: string };

/**
 * Save `part` to `scope`. Lookup-table rows are sorted by key first (the editor allows any order while editing,
 * ADR-0051). Kernel errors refuse it (diagnostics returned); warnings are returned with success.
 */
export async function savePart(part: Part, scope: PartSaveScope): Promise<SaveOutcome> {
  const parsed = parsePart({
    ...part,
    scope,
    ...(part.tables ? { tables: tablesForSave(part.tables) } : {}),
  });
  if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };
  const clean = parsed.part;
  if (scope === 'library') {
    if (!sink) return { ok: false, diagnostics: [], error: t('parts.save.noLibrary') };
    try {
      await sink.save(clean);
    } catch (e) {
      return { ok: false, diagnostics: [], error: e instanceof Error ? e.message : String(e) };
    }
    return { ok: true, diagnostics: parsed.diagnostics };
  }
  const store = useProjectStore.getState();
  if (!selectDoc(store)) return { ok: false, diagnostics: [], error: t('parts.save.noProject') };
  store.edit((doc) => {
    const parts = doc.scoped.parts;
    const at = parts.findIndex((p) => p.id === clean.id && p.version === clean.version);
    const next = at < 0 ? [...parts, clean] : parts.map((p, i) => (i === at ? clean : p));
    return { ...doc, scoped: { ...doc.scoped, parts: next } };
  });
  return { ok: true, diagnostics: parsed.diagnostics };
}

/** Part instances (`{ partId, partVersion }`) anywhere in an equipment. */
function countInstances(value: unknown, id: string, version: string): number {
  if (Array.isArray(value)) return value.reduce((n: number, v) => n + countInstances(v, id, version), 0);
  if (value === null || typeof value !== 'object') return 0;
  const o = value as Record<string, unknown>;
  let n = o['partId'] === id && o['partVersion'] === version ? 1 : 0;
  for (const v of Object.values(o)) n += countInstances(v, id, version);
  return n;
}

/**
 * Rows of the open project pinned to this part's id and version: saving over that version changes their working
 * weights (issued revisions keep their own copy, DATA-MODEL §7). The editor offers a version bump instead.
 */
export function replacesUsedVersion(doc: ProjectDoc | null, part: Pick<Part, 'id' | 'version'>): number {
  if (!doc) return 0;
  return doc.equipment.reduce((n, e) => n + countInstances(e, part.id, part.version), 0);
}
