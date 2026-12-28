// What the user keeps for all projects (PRD §12.4, §14, ADR-0049): identities, sameness and the file it is saved to.
// Storage is `src/store/library.ts`; this file never touches IndexedDB, so the screens and the tests share one
// definition.
import {
  DatasetOverrideSchema,
  MaterialSpecSchema,
  ProjectSettingsSchema,
  SizeTableSchema,
  canonicalJson,
  compareSemver,
  parsePart,
  type DatasetOverride,
  type MaterialSpec,
  type Part,
  type ProjectSettings,
  type SizeTable,
} from '@oet/tonnage-core';

export type LibraryItemKind = 'part' | 'spec' | 'override' | 'sizes' | 'starting';

/** Project rules a new project starts with in place of the built-in ones (ADR-0127); only what the user changed. */
export type StartingValues = Partial<
  Pick<ProjectSettings, 'projectionTable' | 'allowanceMatrix' | 'rateCard'>
>;

/** The user's library: parts (several versions of an id allowed), material specs, dataset overrides, own support sizes. */
export interface LibraryContents {
  parts: readonly Part[];
  specs: readonly MaterialSpec[];
  overrides: readonly DatasetOverride[];
  /** Own support sizes for all projects, one per table (KERNEL §15.8). */
  sizes: readonly SizeTable[];
  /** At most one. */
  starting?: readonly StartingValues[];
}

export const EMPTY_LIBRARY: LibraryContents = Object.freeze({
  parts: [],
  specs: [],
  overrides: [],
  sizes: [],
  starting: [],
});

/** Parts are identified by id + version (a pinned version), specs by id, overrides by the row they change. */
export const partIdentity = (p: Pick<Part, 'id' | 'version'>): string => `${p.id}@${p.version}`;
export const specIdentity = (s: Pick<MaterialSpec, 'id'>): string => s.id;
export const overrideIdentity = (o: Pick<DatasetOverride, 'dataset' | 'key'>): string =>
  `${o.dataset}|${o.key}`;

export const sizesIdentity = (s: Pick<SizeTable, 'table'>): string => s.table;
export const startingIdentity = (): string => 'project';

/** Same content, ignoring `scope` (a promoted copy differs only in scope) and key order. */
export function samePart(a: Part, b: Part): boolean {
  return canonicalJson({ ...a, scope: 'library' }) === canonicalJson({ ...b, scope: 'library' });
}
export function sameSpec(a: MaterialSpec, b: MaterialSpec): boolean {
  return canonicalJson({ ...a, scope: 'library' }) === canonicalJson({ ...b, scope: 'library' });
}
/** Overrides compare by what they change (dataset, key, values), not by their id or note. */
export function sameOverride(a: DatasetOverride, b: DatasetOverride): boolean {
  return canonicalJson([a.dataset, a.key, a.values]) === canonicalJson([b.dataset, b.key, b.values]);
}

export const sameSizes = (a: SizeTable, b: SizeTable): boolean =>
  canonicalJson({ ...a, id: '' }) === canonicalJson({ ...b, id: '' });

export const sameStarting = (a: StartingValues, b: StartingValues): boolean =>
  canonicalJson(a) === canonicalJson(b);

/** Versions of a part id in the library, ascending by semver. */
export function partVersions(parts: readonly Part[], id: string): string[] {
  return parts
    .filter((p) => p.id === id)
    .map((p) => p.version)
    .sort(compareSemver);
}

/** Sorted, de-duplicated library contents: parts by id then semver, specs by id, overrides by dataset|key. */
export function sortLibrary(c: LibraryContents): LibraryContents {
  const by =
    <T>(key: (x: T) => string) =>
    (a: T, b: T) =>
      key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
  return {
    parts: [...c.parts].sort((a, b) => by<Part>((p) => p.id)(a, b) || compareSemver(a.version, b.version)),
    specs: [...c.specs].sort(by(specIdentity)),
    overrides: [...c.overrides].sort(by(overrideIdentity)),
    sizes: [...c.sizes].sort(by(sizesIdentity)),
    starting: (c.starting ?? []).slice(0, 1),
  };
}

// ── validation of stored or imported items ─────────────────────────────────────────────────────────

export type ItemCheck<T> = { ok: true; item: T } | { ok: false; message: string };

const firstIssue = (issues: readonly { path: PropertyKey[]; message: string }[]) => {
  const i = issues[0];
  return i ? `${i.path.map(String).join('.') || '(root)'}: ${i.message}` : 'invalid';
};

/** A part as the library keeps it: schema-valid, with `scope: 'library'`. Kernel rule problems are kept as warnings. */
export function checkPart(input: unknown): ItemCheck<Part> & { warnings?: string[] } {
  const parsed = parsePart(input);
  if (!parsed.ok) {
    const error = parsed.diagnostics.find((d) => d.severity === 'error') ?? parsed.diagnostics[0];
    return { ok: false, message: error?.message ?? 'not a part' };
  }
  const warnings = parsed.diagnostics.map((d) => d.message);
  return { ok: true, item: { ...parsed.part, scope: 'library' }, ...(warnings.length ? { warnings } : {}) };
}

export function checkSpec(input: unknown): ItemCheck<MaterialSpec> {
  const r = MaterialSpecSchema.safeParse(input);
  return r.success
    ? { ok: true, item: { ...r.data, scope: 'library' } }
    : { ok: false, message: firstIssue(r.error.issues) };
}

export function checkOverride(input: unknown): ItemCheck<DatasetOverride> {
  const r = DatasetOverrideSchema.safeParse(input);
  return r.success ? { ok: true, item: r.data } : { ok: false, message: firstIssue(r.error.issues) };
}

export function checkSizes(input: unknown): ItemCheck<SizeTable> {
  const r = SizeTableSchema.safeParse(input);
  return r.success ? { ok: true, item: r.data } : { ok: false, message: firstIssue(r.error.issues) };
}

const StartingSchema = ProjectSettingsSchema.pick({
  projectionTable: true,
  allowanceMatrix: true,
  rateCard: true,
}).partial();

export function checkStarting(input: unknown): ItemCheck<StartingValues> {
  const r = StartingSchema.safeParse(input);
  return r.success
    ? { ok: true, item: r.data as StartingValues }
    : { ok: false, message: firstIssue(r.error.issues) };
}

// ── library file (export / import) ─────────────────────────────────────────────────────────────────

export const LIBRARY_FILE_FORMAT = 'tonnage-library';
export const LIBRARY_FILE_VERSION = 1;

export interface LibraryFile {
  format: typeof LIBRARY_FILE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  appVersion: string;
  parts: Part[];
  specs: MaterialSpec[];
  overrides: DatasetOverride[];
  sizes: SizeTable[];
  starting: StartingValues[];
}

export function buildLibraryFile(c: LibraryContents, exportedAt: string, appVersion: string): LibraryFile {
  const s = sortLibrary(c);
  return {
    format: LIBRARY_FILE_FORMAT,
    formatVersion: LIBRARY_FILE_VERSION,
    exportedAt,
    appVersion,
    parts: [...s.parts],
    specs: [...s.specs],
    overrides: [...s.overrides],
    sizes: [...s.sizes],
    // Prices stay in this browser: a library file is made to be passed on.
    starting: (s.starting ?? []).flatMap(({ rateCard: _r, ...rest }) =>
      Object.keys(rest).length > 0 ? [rest] : [],
    ),
  };
}

export type ReadLibraryFile =
  { ok: true; contents: LibraryContents; problems: string[] } | { ok: false; message: string };

/** Reads a library file; unreadable items are skipped and named in `problems`, a wrong file is refused. */
export function readLibraryFile(text: string): ReadLibraryFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, message: 'it is damaged' };
  }
  if (
    typeof json !== 'object' ||
    json === null ||
    (json as { format?: unknown }).format !== LIBRARY_FILE_FORMAT
  )
    return { ok: false, message: 'it was not saved by this app' };
  const file = json as Partial<
    Record<'formatVersion' | 'parts' | 'specs' | 'overrides' | 'sizes' | 'starting', unknown>
  >;
  if (typeof file.formatVersion !== 'number' || file.formatVersion > LIBRARY_FILE_VERSION)
    return { ok: false, message: 'it was saved by a newer version of the app; reload the page to update' };
  const problems: string[] = [];
  const take = <T>(list: unknown, kind: string, check: (x: unknown) => ItemCheck<T>): T[] => {
    if (list === undefined) return [];
    if (!Array.isArray(list)) {
      problems.push(`${kind}: not a list`);
      return [];
    }
    const out: T[] = [];
    list.forEach((x, i) => {
      const r = check(x);
      if (r.ok) out.push(r.item);
      else problems.push(`${kind} ${i + 1}: ${r.message}`);
    });
    return out;
  };
  return {
    ok: true,
    contents: {
      parts: take(file.parts, 'Part', checkPart),
      specs: take(file.specs, 'Material', checkSpec),
      overrides: take(file.overrides, 'Changed value', checkOverride),
      sizes: take(file.sizes, 'Support sizes', checkSizes),
      starting: take(file.starting, 'Values for new projects', checkStarting),
    },
    problems,
  };
}
