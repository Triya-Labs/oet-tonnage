// The user library (PRD §12.4, §14, ARCHITECTURE §6, ADR-0049): parts, material specs and dataset overrides the
// user keeps across projects in this browser. They are the `library` layer of the evaluation environment
// (`env.parts.library`, `env.materials.library`, `env.datasetOverrides.library`), between built-ins/packs and
// the project's own scoped copies. Records live in the `meta` store under `library:<kind>:<identity>` (./db.ts);
// every read is validated, so an unreadable record is listed as a problem instead of breaking the app.
// Other tabs are told about writes on a BroadcastChannel and re-read the library.
import type { DatasetOverride, MaterialSpec, Part, SizeTable } from '@oet/tonnage-core';
import { create } from 'zustand';
import {
  EMPTY_LIBRARY,
  checkOverride,
  checkPart,
  checkSizes,
  checkSpec,
  checkStarting,
  overrideIdentity,
  partIdentity,
  partVersions as versionsOf,
  sameOverride,
  samePart,
  sameSizes,
  sameSpec,
  sameStarting,
  sizesIdentity,
  sortLibrary,
  specIdentity,
  startingIdentity,
  type LibraryContents,
  type LibraryItemKind,
  type StartingValues,
} from '../library/model';
import {
  LIBRARY_RECORD_SCHEMA_VERSION,
  clearLibrary,
  libraryKey,
  listLibraryRecords,
  openTonnageDb,
  writeLibraryRecords,
  type LibraryRecord,
  type TonnageDb,
} from './db';

export const LIBRARY_CHANNEL = 'tonnage-library';

export interface LibraryState extends LibraryContents {
  status: 'loading' | 'ready' | 'unavailable';
  /** Records that could not be read (named by key), and why. */
  problems: string[];
  error: string | undefined;
}

export const useLibraryStore = create<LibraryState>()(() => ({
  ...EMPTY_LIBRARY,
  status: 'loading',
  problems: [],
  error: undefined,
}));

/** The library contents as the evaluation environment takes them (stable while the library is unchanged). */
export const selectLibrary = (s: LibraryState): LibraryContents => s;

/** Counts of a promote or import: new identities, replaced different ones, identical ones left alone. */
export interface MergeReport {
  added: number;
  replaced: number;
  unchanged: number;
}

/** The part of `BroadcastChannel` used. */
export interface LibraryChannel {
  postMessage: (data: unknown) => void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close: () => void;
}

export interface LibraryOptions {
  openDb?: () => Promise<TonnageDb>;
  now?: () => number;
  createChannel?: () => LibraryChannel | undefined;
}

export interface Library {
  /** Resolves once the stored library has been read (or found unavailable). */
  ready: Promise<void>;
  /** Saves a part as a library part (scope `library`); the same id + version is replaced. */
  savePart: (part: Part) => Promise<void>;
  deletePart: (id: string, version: string) => Promise<void>;
  /** Versions of a part id in the library, ascending by semver. */
  partVersions: (id: string) => string[];
  saveSpec: (spec: MaterialSpec) => Promise<void>;
  deleteSpec: (id: string) => Promise<void>;
  saveOverride: (override: DatasetOverride) => Promise<void>;
  deleteOverride: (dataset: string, key: string) => Promise<void>;
  /**
   * Replaces the dataset overrides, own support sizes and starting values together (the data book's "all my projects", ADR-0124): only
   * what differs is written.
   */
  replaceBook: (book: Pick<LibraryContents, 'overrides' | 'sizes' | 'starting'>) => Promise<void>;
  /**
   * Promote (project → library) or import: each item is written with library scope; an identity already
   * holding the same content is left alone, a different one is replaced.
   */
  merge: (items: LibraryContents) => Promise<MergeReport>;
  /** Removes items by kind + identity (`partIdentity`, `specIdentity`, `overrideIdentity`). */
  remove: (items: readonly { kind: LibraryItemKind; identity: string }[]) => Promise<void>;
  /** Danger zone: deletes the whole library. */
  reset: () => Promise<void>;
  /** Re-reads the library (another tab wrote it). */
  reload: () => Promise<void>;
  stop: () => void;
}

const defaultChannel = (): LibraryChannel | undefined =>
  typeof BroadcastChannel === 'function'
    ? (new BroadcastChannel(LIBRARY_CHANNEL) as unknown as LibraryChannel)
    : undefined;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

let active: Library | undefined;

/** The running library (started once in main.tsx), or undefined before that and in tests that don't start it. */
export function library(): Library | undefined {
  return active;
}

/** Waits for the running library to load; resolves at once when none is running. */
export function libraryReady(): Promise<void> {
  return active?.ready ?? Promise.resolve();
}

/** Reads stored records into library contents; unreadable ones become problems. */
export function readRecords(records: readonly LibraryRecord[]): {
  contents: LibraryContents;
  problems: string[];
} {
  const parts: Part[] = [];
  const specs: MaterialSpec[] = [];
  const overrides: DatasetOverride[] = [];
  const sizes: SizeTable[] = [];
  const starting: StartingValues[] = [];
  const problems: string[] = [];
  for (const r of records) {
    if (typeof r !== 'object' || r === null || typeof r.schemaVersion !== 'number') {
      problems.push(`${String((r as { key?: unknown } | null)?.key ?? '?')}: not a library record`);
      continue;
    }
    if (r.schemaVersion > LIBRARY_RECORD_SCHEMA_VERSION) {
      problems.push(`${r.key}: written by a newer version of Tonnage`);
      continue;
    }
    const check =
      r.kind === 'part'
        ? checkPart(r.item)
        : r.kind === 'spec'
          ? checkSpec(r.item)
          : r.kind === 'override'
            ? checkOverride(r.item)
            : r.kind === 'sizes'
              ? checkSizes(r.item)
              : r.kind === 'starting'
                ? checkStarting(r.item)
                : undefined;
    if (!check) problems.push(`${r.key}: unknown kind`);
    else if (!check.ok) problems.push(`${r.key}: ${check.message}`);
    else if (r.kind === 'part') parts.push(check.item as Part);
    else if (r.kind === 'spec') specs.push(check.item as MaterialSpec);
    else if (r.kind === 'sizes') sizes.push(check.item as SizeTable);
    else if (r.kind === 'starting') starting.push(check.item as StartingValues);
    else overrides.push(check.item as DatasetOverride);
  }
  return { contents: sortLibrary({ parts, specs, overrides, sizes, starting }), problems };
}

export function startLibrary({
  openDb = () => openTonnageDb(),
  now = () => Date.now(),
  createChannel = defaultChannel,
}: LibraryOptions = {}): Library {
  const set = useLibraryStore.setState;
  const get = useLibraryStore.getState;
  set({ ...EMPTY_LIBRARY, status: 'loading', problems: [], error: undefined });

  let db: TonnageDb | undefined;
  let stopped = false;
  let chain: Promise<void> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = chain.then(job, job);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
  const channel = createChannel();

  const load = async () => {
    if (!db || stopped) return;
    const { contents, problems } = readRecords(await listLibraryRecords(db));
    if (!stopped) set({ ...contents, status: 'ready', problems, error: undefined });
  };

  const record = (kind: LibraryItemKind, identity: string, item: unknown): LibraryRecord => ({
    key: libraryKey(kind, identity),
    schemaVersion: LIBRARY_RECORD_SCHEMA_VERSION,
    kind,
    savedAt: new Date(now()).toISOString(),
    item,
  });

  const write = (put: LibraryRecord[], remove: string[] = []) =>
    enqueue(async () => {
      if (!db) throw new Error('The library is not available in this browser.');
      if (put.length || remove.length) await writeLibraryRecords(db, put, remove);
      await load();
      channel?.postMessage({ type: 'changed' });
    });

  const ready = (async () => {
    try {
      db = await openDb();
      await load();
    } catch (e) {
      set({ status: 'unavailable', error: errorText(e) });
    }
  })();

  if (channel) {
    channel.onmessage = (e) => {
      if ((e.data as { type?: unknown } | null)?.type === 'changed') void enqueue(load);
    };
  }

  const merge = async (items: LibraryContents): Promise<MergeReport> => {
    const report: MergeReport = { added: 0, replaced: 0, unchanged: 0 };
    const put: LibraryRecord[] = [];
    const s = get();
    const consider = <T>(
      kind: LibraryItemKind,
      list: readonly T[],
      existing: readonly T[],
      identity: (x: T) => string,
      same: (a: T, b: T) => boolean,
      normalise: (x: T) => T,
    ) => {
      const have = new Map(existing.map((x) => [identity(x), x]));
      const seen = new Set<string>();
      for (const raw of list) {
        const item = normalise(raw);
        const k = identity(item);
        if (seen.has(k)) continue;
        seen.add(k);
        const old = have.get(k);
        if (old && same(old, item)) report.unchanged++;
        else {
          if (old) report.replaced++;
          else report.added++;
          put.push(record(kind, k, item));
        }
      }
    };
    consider('part', items.parts, s.parts, partIdentity, samePart, (p) => ({
      ...p,
      scope: 'library' as const,
    }));
    consider('spec', items.specs, s.specs, specIdentity, sameSpec, (x) => ({
      ...x,
      scope: 'library' as const,
    }));
    consider('override', items.overrides, s.overrides, overrideIdentity, sameOverride, (o) => o);
    consider('sizes', items.sizes, s.sizes, sizesIdentity, sameSizes, (x) => x);
    consider('starting', items.starting ?? [], s.starting ?? [], startingIdentity, sameStarting, (x) => x);
    await write(put);
    return report;
  };

  const api: Library = {
    ready,
    savePart: (part) => write([record('part', partIdentity(part), { ...part, scope: 'library' })]),
    deletePart: (id, version) => write([], [libraryKey('part', partIdentity({ id, version }))]),
    partVersions: (id) => versionsOf(get().parts, id),
    saveSpec: (spec) => write([record('spec', specIdentity(spec), { ...spec, scope: 'library' })]),
    deleteSpec: (id) => write([], [libraryKey('spec', id)]),
    saveOverride: (o) => write([record('override', overrideIdentity(o), o)]),
    deleteOverride: (dataset, key) => write([], [libraryKey('override', overrideIdentity({ dataset, key }))]),
    replaceBook: (book) =>
      enqueue(async () => {
        if (!db) throw new Error('The library is not available in this browser.');
        const s = get();
        const put: LibraryRecord[] = [];
        const drop: string[] = [];
        const diff = <T>(
          kind: LibraryItemKind,
          next: readonly T[],
          now: readonly T[],
          identity: (x: T) => string,
          same: (a: T, b: T) => boolean,
        ) => {
          const have = new Map(now.map((x) => [identity(x), x]));
          for (const x of next) {
            const old = have.get(identity(x));
            if (!old || !same(old, x)) put.push(record(kind, identity(x), x));
            have.delete(identity(x));
          }
          for (const k of have.keys()) drop.push(libraryKey(kind, k));
        };
        diff('override', book.overrides, s.overrides, overrideIdentity, sameOverride);
        diff('sizes', book.sizes, s.sizes, sizesIdentity, sameSizes);
        diff('starting', book.starting ?? [], s.starting ?? [], startingIdentity, sameStarting);
        if (put.length === 0 && drop.length === 0) return;
        await writeLibraryRecords(db, put, drop);
        await load();
        channel?.postMessage({ type: 'changed' });
      }),
    merge,
    remove: (items) =>
      write(
        [],
        items.map((i) => libraryKey(i.kind, i.identity)),
      ),
    reset: () =>
      enqueue(async () => {
        if (!db) throw new Error('The library is not available in this browser.');
        await clearLibrary(db);
        await load();
        channel?.postMessage({ type: 'changed' });
      }),
    reload: () => enqueue(load),
    stop: () => {
      stopped = true;
      channel?.close();
      if (active === api) active = undefined;
    },
  };
  active = api;
  return api;
}
