// The user library's pure rules (PRD §12.4, §14, ADR-0049): identities, sameness, the library file format and
// the scopes listing (built-in / library / project). Storage is `src/store/library.ts`; this file never
// touches IndexedDB, so the scopes screen and the tests share one definition.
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
    return { ok: false, message: 'The file is not JSON.' };
  }
  if (
    typeof json !== 'object' ||
    json === null ||
    (json as { format?: unknown }).format !== LIBRARY_FILE_FORMAT
  )
    return { ok: false, message: 'The file is not a Tonnage library file.' };
  const file = json as Partial<
    Record<'formatVersion' | 'parts' | 'specs' | 'overrides' | 'sizes' | 'starting', unknown>
  >;
  if (typeof file.formatVersion !== 'number' || file.formatVersion > LIBRARY_FILE_VERSION)
    return { ok: false, message: 'The library file was written by a newer version of Tonnage.' };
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
      overrides: take(file.overrides, 'Override', checkOverride),
      sizes: take(file.sizes, 'Support sizes', checkSizes),
      starting: take(file.starting, 'Values for new projects', checkStarting),
    },
    problems,
  };
}

// ── scopes listing ─────────────────────────────────────────────────────────────────────────────────

export type ScopeName = 'builtin' | 'library' | 'project';

/**
 * What a row's copy is relative to the other scopes:
 * - `builtin`: a built-in nothing replaces; `overridden`: a library or project copy with the same identity wins.
 * - `library`: only in the library; `replaces-builtin`: replaces a built-in (reset deletes the copy).
 * - `project`: only in the project (promotable); `in-library`: the library has the same content;
 *   `differs`: the library has the same identity with other content (promoting replaces it).
 */
export type ScopeStatus =
  'builtin' | 'overridden' | 'library' | 'replaces-builtin' | 'project' | 'in-library' | 'differs';

export interface ScopeRow {
  /** `<scope>:<kind>:<identity>`, unique in the listing. */
  rowId: string;
  kind: LibraryItemKind;
  scope: ScopeName;
  identity: string;
  /** Part or spec id; for an override, the dataset. */
  id: string;
  /** Part version; for an override, the row key. */
  version: string;
  name: string;
  /** Part category, spec form, override columns. */
  detail: string;
  status: ScopeStatus;
}

export interface ScopeSources {
  builtin: { parts: readonly Part[]; specs: readonly MaterialSpec[] };
  library: LibraryContents;
  project: LibraryContents | null;
}

/** Every part, spec and override across the three scopes, built-in first, then library, then project. */
export function scopeRows(src: ScopeSources): ScopeRow[] {
  const rows: ScopeRow[] = [];
  const lib = src.library;
  const proj = src.project ?? EMPTY_LIBRARY;
  const ids = <T>(list: readonly T[], key: (x: T) => string) => new Map(list.map((x) => [key(x), x]));
  const libParts = ids(lib.parts, partIdentity);
  const libSpecs = ids(lib.specs, specIdentity);
  const libOverrides = ids(lib.overrides, overrideIdentity);
  const projParts = ids(proj.parts, partIdentity);
  const projSpecs = ids(proj.specs, specIdentity);
  const builtinParts = ids(src.builtin.parts, partIdentity);
  const builtinSpecs = ids(src.builtin.specs, specIdentity);

  const push = (r: Omit<ScopeRow, 'rowId'>) =>
    rows.push({ ...r, rowId: `${r.scope}:${r.kind}:${r.identity}` });

  for (const p of src.builtin.parts) {
    const k = partIdentity(p);
    const status = libParts.has(k) || projParts.has(k) ? 'overridden' : 'builtin';
    push({
      kind: 'part',
      scope: 'builtin',
      identity: k,
      id: p.id,
      version: p.version,
      name: p.name,
      detail: p.category,
      status,
    });
  }
  for (const s of src.builtin.specs) {
    const k = specIdentity(s);
    const status = libSpecs.has(k) || projSpecs.has(k) ? 'overridden' : 'builtin';
    push({
      kind: 'spec',
      scope: 'builtin',
      identity: k,
      id: s.id,
      version: '',
      name: s.name,
      detail: s.form,
      status,
    });
  }
  for (const p of lib.parts) {
    const k = partIdentity(p);
    push({
      kind: 'part',
      scope: 'library',
      identity: k,
      id: p.id,
      version: p.version,
      name: p.name,
      detail: p.category,
      status: builtinParts.has(k) ? 'replaces-builtin' : 'library',
    });
  }
  for (const s of lib.specs) {
    const k = specIdentity(s);
    push({
      kind: 'spec',
      scope: 'library',
      identity: k,
      id: s.id,
      version: '',
      name: s.name,
      detail: s.form,
      status: builtinSpecs.has(k) ? 'replaces-builtin' : 'library',
    });
  }
  for (const o of lib.overrides) {
    push({
      kind: 'override',
      scope: 'library',
      identity: overrideIdentity(o),
      id: o.dataset,
      version: o.key,
      name: o.note ?? '',
      detail: Object.keys(o.values).join(', '),
      status: 'library',
    });
  }
  for (const p of proj.parts) {
    const k = partIdentity(p);
    const inLib = libParts.get(k);
    push({
      kind: 'part',
      scope: 'project',
      identity: k,
      id: p.id,
      version: p.version,
      name: p.name,
      detail: p.category,
      status: !inLib ? 'project' : samePart(inLib, p) ? 'in-library' : 'differs',
    });
  }
  for (const s of proj.specs) {
    const k = specIdentity(s);
    const inLib = libSpecs.get(k);
    push({
      kind: 'spec',
      scope: 'project',
      identity: k,
      id: s.id,
      version: '',
      name: s.name,
      detail: s.form,
      status: !inLib ? 'project' : sameSpec(inLib, s) ? 'in-library' : 'differs',
    });
  }
  for (const o of proj.overrides) {
    const k = overrideIdentity(o);
    const inLib = libOverrides.get(k);
    push({
      kind: 'override',
      scope: 'project',
      identity: k,
      id: o.dataset,
      version: o.key,
      name: o.note ?? '',
      detail: Object.keys(o.values).join(', '),
      status: !inLib ? 'project' : sameOverride(inLib, o) ? 'in-library' : 'differs',
    });
  }
  return rows;
}

/** Whether a row can be promoted (project rows not already identical in the library). */
export const canPromote = (r: ScopeRow): boolean => r.scope === 'project' && r.status !== 'in-library';
/** Whether a row can be removed from the library (library rows; a built-in replacement is a reset). */
export const canRemove = (r: ScopeRow): boolean => r.scope === 'library';

/** The project items behind `rows` (project rows only), ready for `promote`. */
export function projectItems(rows: readonly ScopeRow[], project: LibraryContents): LibraryContents {
  const want = new Set(rows.filter((r) => r.scope === 'project').map((r) => `${r.kind}:${r.identity}`));
  return {
    parts: project.parts.filter((p) => want.has(`part:${partIdentity(p)}`)),
    specs: project.specs.filter((s) => want.has(`spec:${specIdentity(s)}`)),
    overrides: project.overrides.filter((o) => want.has(`override:${overrideIdentity(o)}`)),
    sizes: [],
  };
}

export interface ScopeFilter {
  scope: ScopeName | 'all';
  kind: LibraryItemKind | 'all';
  /** Matched, ignoring case, against id, version/key, name and detail. */
  query: string;
}

export function filterRows(rows: readonly ScopeRow[], f: ScopeFilter): ScopeRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.scope === 'all' || r.scope === f.scope) &&
      (f.kind === 'all' || r.kind === f.kind) &&
      (q === '' || [r.id, r.version, r.name, r.detail].some((s) => s.toLowerCase().includes(q))),
  );
}
