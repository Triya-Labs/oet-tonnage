// tonnage-cli: the Node side of an evaluation environment (docs/KERNEL.md §16.1). The kernel does no I/O
// (KERNEL §12); this file reads the vendored datasets, a material catalogue and a case or package from disk and
// hands parsed JSON to the kernel. Problems are diagnostics or `{ ok: false }` results, never throws.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod/v4';
import {
  MaterialFamilySchema,
  MaterialSpecSchema,
  buildDatasetIndex,
  datasetVersions,
  landPackage,
  migrate,
  parsePart,
  readPackage,
  type DatasetIndex,
  type Diagnostic,
  type MaterialCatalog,
  type Pack,
  type Part,
  type ProjectDoc,
} from '../src/index';

/** The vendored `datasets/` at the repository root (`pnpm sync:datasets`, DATASETS §1). */
export const DEFAULT_DATASETS_DIR = fileURLToPath(new URL('../../../datasets', import.meta.url));

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The vendored data the CLI evaluates with: the dataset index and the built-in parts. */
export interface LoadedDatasets {
  index: DatasetIndex;
  /** Built-in parts from `<dir>/parts/*.json` (oet-datasets `parts/`, ROADMAP M2 item 7) for `env.parts.builtin`. */
  parts: Part[];
  diagnostics: Diagnostic[];
}

/**
 * Index every `*.json` directly in `dir` (sorted by file name) with `buildDatasetIndex`, and parse every
 * `parts/*.json` with `parsePart` as the built-in part layer (KERNEL §15.5). `packs/` and other files are
 * ignored. A missing directory is an empty index with no parts (no datasets synced yet); a file that cannot be
 * read or parsed is a `cli.dataset-unreadable` error, a part the kernel refuses is `cli.part-invalid` with its
 * first problems, and the rest still load.
 */
export function loadDatasetsDir(dir: string): LoadedDatasets {
  const diagnostics: Diagnostic[] = [];
  const files: unknown[] = [];
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (!name.endsWith('.json') || !statSync(path).isFile()) continue;
      try {
        files.push(JSON.parse(readFileSync(path, 'utf8')) as unknown);
      } catch (e) {
        diagnostics.push({
          severity: 'error',
          code: 'cli.dataset-unreadable',
          message: `${path}: ${errorText(e)}`,
          path: name,
        });
      }
    }
  }
  const built = buildDatasetIndex(files);
  const parts = loadPartsDir(join(dir, 'parts'), diagnostics);
  return { index: built.index, parts, diagnostics: [...diagnostics, ...built.diagnostics] };
}

function loadPartsDir(dir: string, diagnostics: Diagnostic[]): Part[] {
  const parts: Part[] = [];
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return parts;
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (!name.endsWith('.json') || !statSync(path).isFile()) continue;
    const raw = readJson(path);
    if (!raw.ok) {
      diagnostics.push({
        severity: 'error',
        code: 'cli.dataset-unreadable',
        message: `${path}: ${raw.message}`,
        path: `parts/${name}`,
      });
      continue;
    }
    const parsed = parsePart(raw.value);
    if (parsed.ok) parts.push(parsed.part);
    for (const d of parsed.diagnostics) {
      if (parsed.ok && d.severity !== 'error')
        diagnostics.push({ ...d, path: `parts/${name}:${d.path ?? ''}` });
    }
    if (!parsed.ok) {
      diagnostics.push({
        severity: 'error',
        code: 'cli.part-invalid',
        message: `${path}: ${issuesText(parsed.diagnostics.map((d) => ({ path: d.path ?? '', message: `${d.code} ${d.message}` })))}`,
        path: `parts/${name}`,
      });
    }
  }
  return parts;
}

/**
 * A material catalogue file: `{ families, specs, version?, source? }` (KERNEL §14.1). By default the CLI takes
 * families and built-in specs from the vendored `materials` dataset (ADR-0026); such a file replaces it.
 */
export const MaterialsFileSchema = z.object({
  families: z.array(MaterialFamilySchema),
  specs: z.array(MaterialSpecSchema).default([]),
  version: z.string().optional(),
  source: z.string().optional(),
});

export type LoadResult<T> = { ok: true; value: T } | { ok: false; message: string };

function readJson(path: string): LoadResult<unknown> {
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, 'utf8')) as unknown };
  } catch (e) {
    return { ok: false, message: errorText(e) };
  }
}

/** The first few schema issues as `path: message; …`. */
export function issuesText(
  issues: readonly { path: string | readonly PropertyKey[]; message: string }[],
): string {
  return issues
    .slice(0, 5)
    .map(
      (i) =>
        `${(typeof i.path === 'string' ? i.path : i.path.map(String).join('.')) || '(root)'}: ${i.message}`,
    )
    .join('; ');
}

/**
 * Read a material catalogue file into the families and built-in specs of an evaluation environment. Messages
 * do not repeat the path; the caller names the file.
 */
export function loadMaterialsFile(
  path: string,
): { ok: true; catalog: Omit<MaterialCatalog, 'project'> } | { ok: false; message: string } {
  const raw = readJson(path);
  if (!raw.ok) return raw;
  const parsed = MaterialsFileSchema.safeParse(raw.value);
  if (!parsed.success) return { ok: false, message: issuesText(parsed.error.issues) };
  const f = parsed.data;
  return {
    ok: true,
    catalog: {
      families: f.families,
      builtin: f.specs,
      datasetVersion: f.version,
      source: f.source ?? path,
    },
  };
}

/** A project to evaluate, with the packs and diagnostics that came with it. */
export interface LoadedInput {
  project: ProjectDoc;
  packs: Pack[];
  diagnostics: Diagnostic[];
}

/**
 * Load a `case.json` (a `ProjectDoc` through `migrate()`, DATA-MODEL §8) or a `.zip` package (`readPackage` →
 * `landPackage`, KERNEL §18.3–18.4; the package's packs are returned for `env.packs`).
 */
export function loadInput(path: string, loaded: DatasetIndex): LoadResult<LoadedInput> {
  if (!existsSync(path) || !statSync(path).isFile()) return { ok: false, message: 'no such file' };
  if (path.toLowerCase().endsWith('.zip')) {
    const pkg = readPackage(new Uint8Array(readFileSync(path)));
    if (!pkg.ok) return { ok: false, message: `${pkg.error.code}: ${pkg.error.message}` };
    const landed = landPackage(pkg.package, { datasetVersions: datasetVersions(loaded) });
    return {
      ok: true,
      value: {
        project: landed.project,
        packs: landed.packs,
        diagnostics: [...pkg.diagnostics, ...landed.diagnostics],
      },
    };
  }
  const raw = readJson(path);
  if (!raw.ok) return raw;
  const m = migrate(raw.value);
  if (!m.ok) {
    const detail = m.error.issues ? ` (${issuesText(m.error.issues)})` : '';
    return { ok: false, message: `${m.error.code}: ${m.error.message}${detail}` };
  }
  return { ok: true, value: { project: m.doc, packs: [], diagnostics: [] } };
}
