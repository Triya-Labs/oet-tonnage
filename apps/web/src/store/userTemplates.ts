// User equipment templates (PRD §11, ADR-0095): equipment the user saved to start new equipment from, kept across
// projects in this browser. Records live in the `meta` store under `template:<id>` (./db.ts); every read is
// validated, so an unreadable record is listed as a problem instead of breaking the app. Other tabs are told about
// writes on a BroadcastChannel and re-read.
import { create } from 'zustand';
import { checkUserTemplate, type UserTemplate } from '../templates/user/model';
import {
  TEMPLATE_RECORD_SCHEMA_VERSION,
  listTemplateRecords,
  openTonnageDb,
  templateKey,
  writeTemplateRecords,
  type TemplateRecord,
  type TonnageDb,
} from './db';
import type { LibraryChannel } from './library';

export const TEMPLATES_CHANNEL = 'tonnage-templates';

export interface UserTemplatesState {
  templates: UserTemplate[];
  status: 'loading' | 'ready' | 'unavailable';
  /** Records that could not be read (named by key), and why. */
  problems: string[];
  error: string | undefined;
}

export const useUserTemplatesStore = create<UserTemplatesState>()(() => ({
  templates: [],
  status: 'loading',
  problems: [],
  error: undefined,
}));

export interface UserTemplatesOptions {
  openDb?: () => Promise<TonnageDb>;
  createChannel?: () => LibraryChannel | undefined;
}

export interface UserTemplatesService {
  ready: Promise<void>;
  /** Saves a template; the same id is replaced. */
  save: (template: UserTemplate) => Promise<void>;
  remove: (id: string) => Promise<void>;
  reload: () => Promise<void>;
  stop: () => void;
}

const defaultChannel = (): LibraryChannel | undefined =>
  typeof BroadcastChannel === 'function'
    ? (new BroadcastChannel(TEMPLATES_CHANNEL) as unknown as LibraryChannel)
    : undefined;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

let active: UserTemplatesService | undefined;

/** The running service (started once in main.tsx), or undefined before that and in tests that don't start it. */
export function userTemplates(): UserTemplatesService | undefined {
  return active;
}

/** Reads stored records; unreadable ones (or ones a newer Tonnage wrote) become problems. */
export function readTemplateRecords(records: readonly TemplateRecord[]): {
  templates: UserTemplate[];
  problems: string[];
} {
  const templates: UserTemplate[] = [];
  const problems: string[] = [];
  for (const r of records) {
    if (typeof r !== 'object' || r === null || typeof r.schemaVersion !== 'number') {
      problems.push(`${String((r as { key?: unknown } | null)?.key ?? '?')}: not a template record`);
      continue;
    }
    if (r.schemaVersion > TEMPLATE_RECORD_SCHEMA_VERSION) {
      problems.push(`${r.key}: written by a newer version of Tonnage`);
      continue;
    }
    const check = checkUserTemplate(r.template);
    if (check.ok) templates.push(check.item);
    else problems.push(`${r.key}: ${check.message}`);
  }
  templates.sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  return { templates, problems };
}

export function startUserTemplates({
  openDb = () => openTonnageDb(),
  createChannel = defaultChannel,
}: UserTemplatesOptions = {}): UserTemplatesService {
  const set = useUserTemplatesStore.setState;
  set({ templates: [], status: 'loading', problems: [], error: undefined });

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
    const { templates, problems } = readTemplateRecords(await listTemplateRecords(db));
    if (!stopped) set({ templates, status: 'ready', problems, error: undefined });
  };

  const write = (put: TemplateRecord[], remove: string[] = []) =>
    enqueue(async () => {
      if (!db) throw new Error('Templates are not available in this browser.');
      await writeTemplateRecords(db, put, remove);
      await load();
      channel?.postMessage({ type: 'changed' });
    });

  const record = (template: UserTemplate): TemplateRecord => ({
    key: templateKey(template.id),
    schemaVersion: TEMPLATE_RECORD_SCHEMA_VERSION,
    template,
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

  const api: UserTemplatesService = {
    ready,
    save: (template) => write([record(template)]),
    remove: (id) => write([], [templateKey(id)]),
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
