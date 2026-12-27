// Where the data book reads and keeps its changes: the open project (one undo step each) and, for all projects, the
// user library. Changes for all projects show at once and are written after; the last ones can be undone.
import type { DatasetOverride, SizeTable } from '@oet/tonnage-core';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useEvaluationStore } from '../store/evaluation';
import { library, useLibraryStore } from '../store/library';
import { selectDoc, useProjectStore } from '../store/project';
import type { BookData, BookLayer, BookScope } from './layers';

const NO_SIZES: readonly SizeTable[] = [];
/** Steps of "all my projects" that can be undone. */
const UNDO_LIMIT = 50;

export interface DataBook {
  /** `undefined` while the tables load. */
  data: BookData | undefined;
  hasProject: boolean;
  /** Values for all projects can be kept in this browser. */
  canKeep: boolean;
  apply: (next: BookData) => void;
  canUndo: (scope: BookScope) => boolean;
  undo: (scope: BookScope) => void;
  error: string | undefined;
}

export function useDataBook(): DataBook {
  const env = useEvaluationStore((s) => s.env);
  const doc = useProjectStore(selectDoc);
  const edit = useProjectStore((s) => s.edit);
  const canUndoProject = useProjectStore((s) => s.canUndo);
  const undoProject = useProjectStore((s) => s.undo);
  const overrides = useLibraryStore((s) => s.overrides);
  const sizes = useLibraryStore((s) => s.sizes);
  const status = useLibraryStore((s) => s.status);
  /** Changes for all projects that are being written. */
  const [ahead, setAhead] = useState<BookLayer | null>(null);
  const writes = useRef(0);
  const [past, setPast] = useState<readonly BookLayer[]>([]);
  const [error, setError] = useState<string>();

  const all = useMemo<BookLayer>(() => ahead ?? { overrides, sizes }, [ahead, overrides, sizes]);
  const projectOverrides = doc?.scoped.datasetOverrides;
  const projectSizes = doc ? (doc.scoped.sizeTables ?? NO_SIZES) : undefined;
  const project = useMemo<BookLayer | null>(
    () => (projectOverrides && projectSizes ? { overrides: projectOverrides, sizes: projectSizes } : null),
    [projectOverrides, projectSizes],
  );
  const data = useMemo(() => (env ? { env, all, project } : undefined), [env, all, project]);

  const keepAll = useCallback((layer: BookLayer) => {
    setAhead(layer);
    setError(undefined);
    writes.current += 1;
    void (library()?.replaceBook(layer) ?? Promise.reject(new Error('no storage')))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        writes.current -= 1;
        if (writes.current === 0) setAhead(null);
      });
  }, []);

  const apply = (next: BookData) => {
    if (!data) return;
    if (next.project && next.project !== data.project) {
      const { overrides: datasetOverrides, sizes: sizeTables } = next.project;
      edit((d) => {
        const { sizeTables: _s, ...scoped } = d.scoped;
        return {
          ...d,
          scoped: {
            ...scoped,
            datasetOverrides: datasetOverrides as DatasetOverride[],
            ...(sizeTables.length > 0 ? { sizeTables: sizeTables as SizeTable[] } : {}),
          },
        };
      });
    }
    if (next.all !== data.all) {
      setPast((p) => [...p, data.all].slice(-UNDO_LIMIT));
      keepAll(next.all);
    }
  };

  return {
    data,
    hasProject: doc !== null,
    canKeep: status === 'ready',
    apply,
    canUndo: (scope) => (scope === 'project' ? canUndoProject : past.length > 0),
    undo: (scope) => {
      if (scope === 'project') return undoProject();
      const last = past.at(-1);
      if (!last) return;
      setPast(past.slice(0, -1));
      keepAll(last);
    },
    error,
  };
}
