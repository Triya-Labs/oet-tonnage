// Part library: scopes builtin ← pack ← library ← project, pinned versions, pack tables
// (docs/KERNEL.md §15.5, PRD §12.4–12.5, ARCHITECTURE §6). Pure; never throws.
import type { Diagnostic } from '../model/lines';
import type { Pack, Part } from '../model/parts';
import { compilePart, type CompiledPart, type PackTable, type SizeLayerInput } from './compile';

/** Part layers, lowest precedence first (the dataset layer order of ARCHITECTURE §6). */
export const PART_LAYERS = ['builtin', 'pack', 'library', 'project'] as const;
export type PartLayer = (typeof PART_LAYERS)[number];

/** One effective part version after layering. */
export interface LibraryPart {
  part: Part;
  /** The layer that supplied it (decides precedence; `part.scope` is informational). */
  layer: PartLayer;
  /** Lower layers that had the same id + version and were shadowed, lowest first. */
  replaces: PartLayer[];
  /** Set for pack parts. */
  packId?: string;
  /** Position by first appearance of the id across layers. */
  order: number;
}

export interface PartLibraryInput {
  /** Parts shipped with the app. */
  builtin?: readonly Part[] | undefined;
  /** Packs the project uses, in order; their parts form the `pack` layer and their tables replace part tables. */
  packs?: readonly Pack[] | undefined;
  /** The user's global library. */
  library?: readonly Part[] | undefined;
  /** Project-scoped parts (`ProjectDoc.scoped.parts`), e.g. from an imported package. */
  project?: readonly Part[] | undefined;
  /** Own support sizes, library first (KERNEL §15.8). */
  sizes?: readonly SizeLayerInput[] | undefined;
}

/** Effective parts and pack tables. Build once per project evaluation; treat as immutable. */
export interface PartLibrary {
  /** Every effective id + version, in listing order. */
  readonly entries: readonly LibraryPart[];
  /** Pack tables by name (the last pack defining a name wins). */
  readonly tables: ReadonlyMap<string, PackTable>;
  /** Own support sizes, applied over part and pack tables. */
  readonly sizes: readonly SizeLayerInput[];
  /** Catalogue problems (duplicates within a layer, duplicate pack tables). */
  readonly diagnostics: readonly Diagnostic[];
  /** @internal id → versions (ascending) */
  readonly byId: ReadonlyMap<string, readonly LibraryPart[]>;
  /** @internal compiled parts by `id@version`, filled on first use */
  readonly compiled: Map<string, CompiledPart>;
}

const NUMERIC = /^\d+$/;

function comparePre(a: string, b: string): number {
  const x = a.split('.');
  const y = b.split('.');
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i]!;
    const q = y[i]!;
    if (p === q) continue;
    const pn = NUMERIC.test(p);
    const qn = NUMERIC.test(q);
    if (pn && qn) return Number(p) < Number(q) ? -1 : 1;
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return Math.sign(x.length - y.length);
}

/**
 * Compare two semver strings by precedence (semver.org §11): numeric major.minor.patch, a pre-release sorts
 * before its release, build metadata ignored. Returns −1, 0 or 1. Implements docs/KERNEL.md §15.5.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const split = (v: string): [number[], string | undefined] => {
    const [core = '', pre] = v.split('+')[0]!.split(/-(.*)/s);
    return [core.split('.').map(Number), pre];
  };
  const [ca, pa] = split(a);
  const [cb, pb] = split(b);
  for (let i = 0; i < 3; i++) {
    const d = (ca[i] ?? 0) - (cb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  if (pa === pb) return 0;
  if (pa === undefined) return 1;
  if (pb === undefined) return -1;
  return comparePre(pa, pb) as -1 | 0 | 1;
}

/**
 * Build the part library (KERNEL §15.5): layers builtin ← pack ← library ← project; a part with the same id
 * and version in a higher layer shadows the lower one (a user edit of a built-in; reset = delete the copy).
 * Within one layer the later duplicate wins with a `part.duplicate` warning. Pack tables are collected by name
 * (later pack wins, `pack.duplicate-table` warning) and replace same-named part tables when a part is found.
 * Parts are validated when used (`findPart` → `compiled.issues`), not here. Never throws.
 */
export function createPartLibrary(input: PartLibraryInput): PartLibrary {
  const diagnostics: Diagnostic[] = [];
  const firstSeen = new Map<string, number>();
  const effective = new Map<string, LibraryPart>();

  const add = (layer: PartLayer, parts: readonly Part[], packId?: string): void => {
    const inLayer = new Set<string>();
    for (const part of parts) {
      const key = `${part.id}@${part.version}`;
      if (!firstSeen.has(part.id)) firstSeen.set(part.id, firstSeen.size);
      const prev = effective.get(key);
      if (inLayer.has(key)) {
        diagnostics.push({
          severity: 'warning',
          code: 'part.duplicate',
          message: `${part.name} is there twice; the later one is used.`,
          sourceId: part.id,
        });
      }
      inLayer.add(key);
      const replaces = prev && prev.layer !== layer ? [...prev.replaces, prev.layer] : (prev?.replaces ?? []);
      effective.set(key, {
        part,
        layer,
        replaces,
        ...(packId !== undefined ? { packId } : {}),
        order: firstSeen.get(part.id)!,
      });
    }
  };

  add('builtin', input.builtin ?? []);
  const tables = new Map<string, PackTable>();
  for (const pack of input.packs ?? []) {
    add('pack', pack.parts, pack.id);
    for (const table of pack.tables) {
      const prev = tables.get(table.name);
      if (prev && prev.packId !== pack.id) {
        diagnostics.push({
          severity: 'warning',
          code: 'pack.duplicate-table',
          message: `Two company standards have a table for the same sizes; that of ${pack.name} is used.`,
          sourceId: pack.id,
        });
      }
      tables.set(table.name, { table, packId: pack.id, packVersion: pack.version });
    }
  }
  add('library', input.library ?? []);
  add('project', input.project ?? []);

  const entries = [...effective.values()].sort(
    (a, b) => a.order - b.order || compareSemver(a.part.version, b.part.version),
  );
  const byId = new Map<string, LibraryPart[]>();
  for (const e of entries) {
    const list = byId.get(e.part.id) ?? [];
    list.push(e);
    byId.set(e.part.id, list);
  }
  return { entries, tables, sizes: input.sizes ?? [], diagnostics, byId, compiled: new Map() };
}

export type FindPartResult =
  | { ok: true; entry: LibraryPart; compiled: CompiledPart; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

/**
 * Find the part a `PartInstance` pins (`partId`, `partVersion`) and compile it with the library's pack tables
 * (cached per library). A missing version falls back to the highest available version of that id with a
 * `part.version-substituted` warning (none for a built-in part whose first version number is the same: only names or
 * extra sizes were added); an unknown id is a `part.not-found` error. Issued revisions are not
 * affected: snapshots carry the parts they used. Implements docs/KERNEL.md §15.5. Never throws.
 */
export function findPart(
  lib: PartLibrary,
  partId: string,
  partVersion: string,
  options?: { sourceId?: string | undefined },
): FindPartResult {
  const src = options?.sourceId !== undefined ? { sourceId: options.sourceId } : {};
  const versions = lib.byId.get(partId);
  if (!versions || versions.length === 0) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'error',
          code: 'part.not-found',
          message:
            'This part is not available here. Pick another one, or ask for the project file it came with.',
          ...src,
        },
      ],
    };
  }
  const diagnostics: Diagnostic[] = [];
  let entry = versions.find((e) => e.part.version === partVersion);
  if (!entry) {
    entry = versions[versions.length - 1]!;
    // A built-in part keeps its first number while its weights stay the same (oet-datasets parts/README.md).
    const sameWeights =
      entry.layer === 'builtin' &&
      entry.part.version.split('.')[0] === partVersion.split('.')[0] &&
      compareSemver(entry.part.version, partVersion) > 0;
    if (!sameWeights)
      diagnostics.push({
        severity: 'warning',
        code: 'part.version-substituted',
        message: `${entry.part.name} was improved since this project was saved; the present one is used, so its weight may have changed.`,
        ...src,
      });
  }
  const key = `${entry.part.id}@${entry.part.version}`;
  let compiled = lib.compiled.get(key);
  if (!compiled) {
    compiled = compilePart(entry.part, { tables: lib.tables, sizes: lib.sizes });
    lib.compiled.set(key, compiled);
  }
  return { ok: true, entry, compiled, diagnostics };
}

/** Versions of one part id, ascending by semver precedence. */
export function partVersions(lib: PartLibrary, partId: string): string[] {
  return (lib.byId.get(partId) ?? []).map((e) => e.part.version);
}

/**
 * The latest version of each part id, in listing order. With `layer`, only versions supplied by that layer
 * are considered (the built-in list shows the built-in versions even when a user copy shadows one).
 */
export function listParts(lib: PartLibrary, filter?: { layer?: PartLayer | undefined }): LibraryPart[] {
  const out: LibraryPart[] = [];
  for (const versions of lib.byId.values()) {
    const pool = filter?.layer === undefined ? versions : versions.filter((e) => e.layer === filter.layer);
    const latest = pool[pool.length - 1];
    if (latest) out.push(latest);
  }
  return out;
}

/** A copy of `part` with a new scope (promote a project part to the library, PRD §12.4). */
export function promotePart(part: Part, scope: Part['scope']): Part {
  return { ...part, scope };
}
