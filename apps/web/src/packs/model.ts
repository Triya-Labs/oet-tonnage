// Standard packs in the browser (PRD §12.5, M4 item 4, ADR-0053): pure rules for reading a pack file, planning
// an install, listing installed packs against the open project's `scoped.packs`, and turning a pack on or off
// for that project. The kernel decides what a used pack does (KERNEL §15.5–15.6, §16.1); nothing here weighs.
import {
  compareSemver,
  loadPack,
  lookupTableFromCsv,
  type Diagnostic,
  type Pack,
  type PackRef,
  type Part,
} from '@oet/tonnage-core';

/** An installed pack as the pack store holds it. */
export interface InstalledPack {
  pack: Pack;
  /** File name(s) or package it came from. */
  source: string;
  /** ISO date-time of the install. */
  savedAt: string;
}

/** A file the user picked (name and text). */
export interface PickedFile {
  name: string;
  text: string;
}

export type ReadPackResult =
  | { ok: true; pack: Pack; diagnostics: Diagnostic[] }
  | { ok: false; message: string; diagnostics: Diagnostic[] };

const fail = (message: string, diagnostics: Diagnostic[] = []): ReadPackResult => ({
  ok: false,
  message,
  diagnostics,
});

const lower = (s: string) => s.toLowerCase();

/** `tables/saddle.csv` → `saddle.csv` (a pack names its CSV by path; the user picks files by name). */
const baseName = (path: string) => lower(path.split(/[\\/]/).pop() ?? path);

/**
 * Tables kept as CSV files (oet-datasets `schemas/pack.schema.json`: `tables[].csv`) read from the picked
 * files by base name with the kernel's `lookupTableFromCsv` (KERNEL §15.7, ADR-0051), so the pack holds
 * `rows` like a pack written inline. Returns the rewritten pack JSON, or the reason it cannot be read.
 */
function inlineCsvTables(
  raw: Record<string, unknown>,
  files: readonly PickedFile[],
  packName: string,
): { ok: true; raw: Record<string, unknown>; diagnostics: Diagnostic[] } | ReadPackResult {
  const tables = raw.tables;
  if (!Array.isArray(tables)) return { ok: true, raw, diagnostics: [] };
  const byName = new Map(files.map((f) => [lower(f.name), f]));
  const missing: string[] = [];
  const diagnostics: Diagnostic[] = [];
  const problems: string[] = [];
  const sourceId = typeof raw.id === 'string' && raw.id !== '' ? raw.id : undefined;
  const out = tables.map((t: unknown) => {
    if (!isRecord(t) || typeof t.csv !== 'string' || 'rows' in t) return t;
    const csvFile = byName.get(baseName(t.csv));
    if (!csvFile) {
      missing.push(t.csv);
      return t;
    }
    const name = typeof t.name === 'string' ? t.name : '';
    const mode = t.mode === 'exact' ? 'exact' : 'step';
    const read = lookupTableFromCsv(csvFile.text, {
      name,
      mode,
      ...(typeof t.keyInput === 'string' ? { keyInput: t.keyInput } : {}),
      sourceId,
    });
    diagnostics.push(...read.diagnostics);
    if (!read.ok) {
      const first = read.diagnostics.find((d) => d.severity === 'error');
      problems.push(`${csvFile.name}: ${first?.message ?? 'no table'}`);
      return t;
    }
    const { csv: _csv, ...rest } = t;
    return { ...rest, keyInput: read.table.keyInput, mode: read.table.mode, rows: read.table.rows };
  });
  if (missing.length)
    return fail(
      `${packName} names CSV file(s) that were not picked: ${missing.join(', ')}. Pick them with the .json file.`,
    );
  if (problems.length) return fail(`${packName}: ${problems.join('; ')}`, diagnostics);
  return { ok: true, raw: { ...raw, tables: out }, diagnostics };
}

/**
 * Reads a pack from the picked files: one `.json` file holding the pack (DATA-MODEL §6) plus the CSV files its
 * tables name (`tables[].csv`, read by the kernel's CSV reader), validated by the kernel's `loadPack` (schema,
 * every part, duplicates). Never throws; a refused pack lists the kernel's errors.
 */
export function readPackFiles(files: readonly PickedFile[]): ReadPackResult {
  const json = files.filter((f) => lower(f.name).endsWith('.json'));
  if (json.length !== 1) return fail('Pick one pack .json file.');
  const file = json[0]!;
  let raw: unknown;
  try {
    raw = JSON.parse(file.text.replace(/^\uFEFF/, ''));
  } catch (e) {
    return fail(`${file.name} is not JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  let csvDiagnostics: Diagnostic[] = [];
  if (isRecord(raw)) {
    const inlined = inlineCsvTables(raw, files, file.name);
    if (!inlined.ok) return inlined;
    if ('raw' in inlined) {
      raw = inlined.raw;
      csvDiagnostics = inlined.diagnostics;
    }
  }
  const loaded = loadPack(raw);
  if (!loaded.ok) {
    const errors = loaded.diagnostics.filter((d) => d.severity === 'error');
    const list = errors
      .slice(0, 3)
      .map((d) => (d.path ? `${d.path}: ${d.message}` : d.message))
      .join('; ');
    return fail(`${file.name} is not a valid pack (${errors.length} problem(s)): ${list}`, [
      ...csvDiagnostics,
      ...loaded.diagnostics,
    ]);
  }
  return { ok: true, pack: loaded.pack, diagnostics: [...csvDiagnostics, ...loaded.diagnostics] };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Key-order-independent JSON, to tell a re-install of the same pack from a changed one. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (isRecord(x))
    return `{${Object.keys(x)
      .filter((k) => x[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(x[k])}`)
      .join(',')}}`;
  return JSON.stringify(x);
}

export function samePack(a: Pack, b: Pack): boolean {
  return canonical(a) === canonical(b);
}

/** What installing `pack` does: new id, identical re-install, or replacing the installed version of that id. */
export type InstallPlan =
  | { kind: 'new' }
  | { kind: 'same' }
  | { kind: 'replace'; previous: string; change: 'upgrade' | 'downgrade' | 'content' };

export function installPlan(installed: readonly InstalledPack[], pack: Pack): InstallPlan {
  const old = installed.find((i) => i.pack.id === pack.id)?.pack;
  if (!old) return { kind: 'new' };
  if (samePack(old, pack)) return { kind: 'same' };
  const c = compareSemver(pack.version, old.version);
  return {
    kind: 'replace',
    previous: old.version,
    change: c > 0 ? 'upgrade' : c < 0 ? 'downgrade' : 'content',
  };
}

export function packRef(pack: Pack): PackRef {
  return { packId: pack.id, name: pack.name, version: pack.version };
}

/** The project's pack references with `pack` turned on (pinned to its version) or off. */
export function setPackUse(refs: readonly PackRef[], pack: Pack, on: boolean): PackRef[] {
  const rest = refs.filter((r) => r.packId !== pack.id);
  if (!on) return rest;
  const at = refs.findIndex((r) => r.packId === pack.id);
  const next = [...rest];
  next.splice(at < 0 ? next.length : at, 0, packRef(pack));
  return next;
}

/** After installing `pack` over another version, a project that used that pack pins the new version. */
export function repinPack(refs: readonly PackRef[], pack: Pack): PackRef[] | null {
  const ref = refs.find((r) => r.packId === pack.id);
  if (!ref || (ref.version === pack.version && ref.name === pack.name)) return null;
  return setPackUse(refs, pack, true);
}

export type PackStatus = 'used' | 'used-other-version' | 'installed' | 'missing';

/** One row of the packs table: an installed pack, or a pack the project references that is not installed. */
export interface PackRow {
  rowId: string;
  id: string;
  name: string;
  /** Installed version; for a missing pack, the referenced one. */
  version: string;
  /** Version the project pins, when it uses the pack. */
  pinned: string | undefined;
  parts: number;
  tables: number;
  attribution: string;
  license: string;
  source: string;
  status: PackStatus;
  installed: boolean;
}

/** Installed packs (by id), then the project's references to packs that are not installed. */
export function packRows(installed: readonly InstalledPack[], refs: readonly PackRef[] | null): PackRow[] {
  const byRef = new Map((refs ?? []).map((r) => [r.packId, r]));
  const rows: PackRow[] = [...installed]
    .sort((a, b) => (a.pack.id < b.pack.id ? -1 : a.pack.id > b.pack.id ? 1 : 0))
    .map(({ pack, source }) => {
      const ref = byRef.get(pack.id);
      return {
        rowId: pack.id,
        id: pack.id,
        name: pack.name,
        version: pack.version,
        pinned: ref?.version,
        parts: pack.parts.length,
        tables: pack.tables.length,
        attribution: pack.attribution,
        license: pack.license ?? '',
        source,
        status: !ref ? 'installed' : ref.version === pack.version ? 'used' : 'used-other-version',
        installed: true,
      };
    });
  const have = new Set(installed.map((i) => i.pack.id));
  for (const ref of refs ?? []) {
    if (have.has(ref.packId)) continue;
    rows.push({
      rowId: ref.packId,
      id: ref.packId,
      name: ref.name,
      version: ref.version,
      pinned: ref.version,
      parts: 0,
      tables: 0,
      attribution: '',
      license: '',
      source: '',
      status: 'missing',
      installed: false,
    });
  }
  return rows;
}

/** Parts of the installed packs the project uses (the `pack` layer the pickers offer). */
export function usedPackParts(
  packs: readonly Pack[] | undefined,
  refs: readonly PackRef[] | undefined,
): Part[] {
  const ids = new Set((refs ?? []).map((r) => r.packId));
  return (packs ?? []).filter((p) => ids.has(p.id)).flatMap((p) => p.parts);
}
