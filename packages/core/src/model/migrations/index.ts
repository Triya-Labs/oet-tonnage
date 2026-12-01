// Forward migrations for persisted documents (docs/DATA-MODEL.md §8). Append-only: never edit or
// remove a migration once released. Each one is a pure function with a test and an archived input
// fixture under reference-cases/fixtures/schema/vN/.
import { ProjectDocSchema, type ProjectDoc } from '../project';
import { CURRENT_SCHEMA_VERSION } from '../scalars';

type Doc = Record<string, unknown>;

/** One step `from` → `from + 1`. `up` receives a private deep copy and may return a new object. */
export interface Migration {
  from: number;
  to: number;
  description: string;
  up: (doc: Doc) => Doc;
}

/** v1 is the first schema, so there is nothing to migrate yet. Add `{ from: 1, to: 2, … }` here. */
export const MIGRATIONS: readonly Migration[] = [];

export type MigrateErrorCode =
  | 'not-an-object'
  | 'bad-schema-version'
  | 'newer-version'
  | 'no-migration-path'
  | 'migration-failed'
  | 'invalid';

export interface MigrateIssue {
  /** Dotted path into the document, e.g. `equipment.0.qty`. */
  path: string;
  message: string;
}

export type MigrateResult<T> =
  | { ok: true; doc: T; fromVersion: number; applied: string[] }
  | { ok: false; error: { code: MigrateErrorCode; message: string; issues?: MigrateIssue[] } };

type Validate<T> = (
  doc: Doc,
) =>
  | { success: true; data: T }
  | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };

/**
 * Runs `migrations` from the document's `schemaVersion` up to `target`, then validates. Pure: the
 * input is deep-copied (documents are JSON) and never mutated; failures are returned, not thrown.
 */
export function runMigrations<T>(
  input: unknown,
  opts: { migrations: readonly Migration[]; target: number; validate: Validate<T> },
): MigrateResult<T> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return fail('not-an-object', 'Expected a JSON object');
  }
  const fromVersion = (input as Doc).schemaVersion;
  if (typeof fromVersion !== 'number' || !Number.isInteger(fromVersion) || fromVersion < 1) {
    return fail(
      'bad-schema-version',
      `schemaVersion must be an integer ≥ 1, got ${JSON.stringify(fromVersion)}`,
    );
  }
  if (fromVersion > opts.target) {
    return fail(
      'newer-version',
      `This document uses schema v${fromVersion}, newer than this app's v${opts.target}. Update the app to open it.`,
    );
  }

  let doc = JSON.parse(JSON.stringify(input)) as Doc;
  const applied: string[] = [];
  for (let v = fromVersion; v < opts.target; v++) {
    const step = opts.migrations.find((m) => m.from === v && m.to === v + 1);
    if (step === undefined) return fail('no-migration-path', `No migration from schema v${v} to v${v + 1}`);
    try {
      doc = { ...step.up(doc), schemaVersion: v + 1 };
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return fail('migration-failed', `Migration v${v}→v${v + 1} (${step.description}) failed: ${why}`);
    }
    applied.push(`v${v}→v${v + 1}: ${step.description}`);
  }

  const parsed = opts.validate(doc);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({
      path: i.path.map(String).join('.'),
      message: i.message,
    }));
    return {
      ok: false,
      error: { code: 'invalid', message: `Document does not match schema v${opts.target}`, issues },
    };
  }
  return { ok: true, doc: parsed.data, fromVersion, applied };
}

/**
 * Upgrades a persisted project document of any released schema version to the current one and
 * validates it (DATA-MODEL §8). Call on every read from IndexedDB, a file or a package.
 */
export function migrate(input: unknown): MigrateResult<ProjectDoc> {
  return runMigrations(input, {
    migrations: MIGRATIONS,
    target: CURRENT_SCHEMA_VERSION,
    validate: (doc) => ProjectDocSchema.safeParse(doc),
  });
}

function fail(
  code: MigrateErrorCode,
  message: string,
): { ok: false; error: { code: MigrateErrorCode; message: string } } {
  return { ok: false, error: { code, message } };
}
