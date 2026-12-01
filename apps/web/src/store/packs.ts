// Installed standard packs (PRD §12.5, M4 item 4, ADR-0053): packs the user installed in this browser from a file
// or that arrived in a package. They are `env.packs` of the evaluation environment; a project uses only those its
// `scoped.packs` references (KERNEL §16.1). Records live in the `meta` store under `pack:<id>` (./db.ts), one
// installed version per pack id; every read is validated with the kernel's `loadPack`, so an unreadable record is
// listed as a problem instead of breaking the app. Other tabs are told about writes on a BroadcastChannel.
import { loadPack, type Pack } from '@oet/tonnage-core';
import { create } from 'zustand';
import { installPlan, samePack, type InstallPlan, type InstalledPack } from '../packs/model';
import {
  PACK_RECORD_SCHEMA_VERSION,
  listPackRecords,
  openTonnageDb,
  packKey,
  writePackRecords,
  type PackRecord,
  type TonnageDb,
} from './db';
import type { LibraryChannel } from './library';

export const PACKS_CHANNEL = 'tonnage-packs';

export interface PacksState {
  installed: InstalledPack[];
  /** The installed packs, as `env.packs` takes them (same array while nothing changed). */
  packs: Pack[];
  status: 'loading' | 'ready' | 'unavailable';
  /** Records that could not be read (named by key), and why. */
  problems: string[];
  error: string | undefined;
}

export const usePacksStore = create<PacksState>()(() => ({
  installed: [],
  packs: [],
  status: 'loading',
  problems: [],
  error: undefined,
}));

/** What happened to each pack of a package: installed, already there, or kept at another installed version. */
export interface CarriedPackOutcome {
  pack: Pack;
  outcome: 'installed' | 'already-installed' | 'other-version-kept';
  installedVersion?: string;
}

export interface PacksOptions {
  openDb?: () => Promise<TonnageDb>;
  now?: () => number;
  createChannel?: () => LibraryChannel | undefined;
}

export interface PackService {
  ready: Promise<void>;
  /** Installs a pack (already validated by `loadPack`), replacing the installed version of that id. */
  install: (pack: Pack, source: string) => Promise<InstallPlan>;
  /**
   * Installs the packs a package carries that are not installed; a pack id installed at another version is kept
   * (projects then use it with the kernel's `evaluate.pack-version-mismatch` warning).
   */
  installCarried: (packs: readonly Pack[], source: string) => Promise<CarriedPackOutcome[]>;
  /** Uninstalls packs by id. Projects that use them report `evaluate.pack-missing`. */
  remove: (ids: readonly string[]) => Promise<void>;
  reload: () => Promise<void>;
  stop: () => void;
}

const defaultChannel = (): LibraryChannel | undefined =>
  typeof BroadcastChannel === 'function'
    ? (new BroadcastChannel(PACKS_CHANNEL) as unknown as LibraryChannel)
    : undefined;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

let active: PackService | undefined;

/** The running pack service (started once in main.tsx), or undefined before that and in tests. */
export function packService(): PackService | undefined {
  return active;
}

/** Waits for the installed packs to be read; resolves at once when no service is running. */
export function packsReady(): Promise<void> {
  return active?.ready ?? Promise.resolve();
}

/** Reads stored records; unreadable ones (or ones a newer Tonnage wrote) become problems. */
export function readPackRecords(records: readonly PackRecord[]): {
  installed: InstalledPack[];
  problems: string[];
} {
  const installed: InstalledPack[] = [];
  const problems: string[] = [];
  for (const r of records) {
    if (typeof r !== 'object' || r === null || typeof r.schemaVersion !== 'number') {
      problems.push(`${String((r as { key?: unknown } | null)?.key ?? '?')}: not a pack record`);
      continue;
    }
    if (r.schemaVersion > PACK_RECORD_SCHEMA_VERSION) {
      problems.push(`${r.key}: written by a newer version of Tonnage`);
      continue;
    }
    const loaded = loadPack(r.pack);
    if (!loaded.ok) {
      const first = loaded.diagnostics.find((d) => d.severity === 'error');
      problems.push(`${r.key}: ${first?.message ?? 'not a valid pack'}`);
      continue;
    }
    installed.push({ pack: loaded.pack, source: String(r.source ?? ''), savedAt: String(r.savedAt ?? '') });
  }
  installed.sort((a, b) => (a.pack.id < b.pack.id ? -1 : a.pack.id > b.pack.id ? 1 : 0));
  return { installed, problems };
}

export function startPacks({
  openDb = () => openTonnageDb(),
  now = () => Date.now(),
  createChannel = defaultChannel,
}: PacksOptions = {}): PackService {
  const set = usePacksStore.setState;
  const get = usePacksStore.getState;
  set({ installed: [], packs: [], status: 'loading', problems: [], error: undefined });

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
    const { installed, problems } = readPackRecords(await listPackRecords(db));
    if (stopped) return;
    const prev = get().packs;
    const packs = installed.map((i) => i.pack);
    const unchanged = prev.length === packs.length && prev.every((p, i) => samePack(p, packs[i]!));
    set({ installed, packs: unchanged ? prev : packs, status: 'ready', problems, error: undefined });
  };

  const record = (pack: Pack, source: string): PackRecord => ({
    key: packKey(pack.id),
    schemaVersion: PACK_RECORD_SCHEMA_VERSION,
    savedAt: new Date(now()).toISOString(),
    source,
    pack,
  });

  const write = (put: PackRecord[], remove: string[] = []) =>
    enqueue(async () => {
      if (!db) throw new Error('Packs cannot be stored in this browser.');
      if (put.length || remove.length) await writePackRecords(db, put, remove);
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

  const api: PackService = {
    ready,
    install: async (pack, source) => {
      const plan = installPlan(get().installed, pack);
      if (plan.kind !== 'same') await write([record(pack, source)]);
      return plan;
    },
    installCarried: async (packs, source) => {
      const installed = get().installed;
      const out: CarriedPackOutcome[] = [];
      const put: PackRecord[] = [];
      for (const pack of packs) {
        const have = installed.find((i) => i.pack.id === pack.id)?.pack;
        if (out.some((o) => o.pack.id === pack.id)) continue;
        if (!have) {
          out.push({ pack, outcome: 'installed' });
          put.push(record(pack, source));
        } else if (have.version === pack.version) out.push({ pack, outcome: 'already-installed' });
        else out.push({ pack, outcome: 'other-version-kept', installedVersion: have.version });
      }
      if (put.length) await write(put);
      return out;
    },
    remove: (ids) => write([], ids.map(packKey)),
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
