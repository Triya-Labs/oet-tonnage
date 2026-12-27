import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, migrate, ProjectDocSchema } from '../../src/index';
import { MIGRATIONS, runMigrations, type Migration } from '../../src/model/migrations/index';

const SCHEMA_FIXTURES = new URL('../../../../reference-cases/fixtures/schema/', import.meta.url);

function readJson(url: URL): unknown {
  return JSON.parse(readFileSync(url, 'utf8')) as unknown;
}

const v1 = (): Record<string, unknown> =>
  readJson(new URL('v1/project.json', SCHEMA_FIXTURES)) as Record<string, unknown>;
const v2 = (): Record<string, unknown> =>
  readJson(new URL('v2/project.json', SCHEMA_FIXTURES)) as Record<string, unknown>;
const v3 = (): Record<string, unknown> =>
  readJson(new URL('v3/project.json', SCHEMA_FIXTURES)) as Record<string, unknown>;
const v4 = (): Record<string, unknown> =>
  readJson(new URL('v4/project.json', SCHEMA_FIXTURES)) as Record<string, unknown>;
const v5 = (): Record<string, unknown> =>
  readJson(new URL('v5/project.json', SCHEMA_FIXTURES)) as Record<string, unknown>;
const V1_V2 = 'v1→v2: part primitive qty may be an expression (no data change)';
const V2_V3 = 'v2→v3: part instance material; nozzle size and class may be 0 = not given (no data change)';
const V3_V4 = 'v3→v4: parts may take a steel section by name (no data change)';
const V4_V5 = 'v4→v5: a project may hold its own support sizes (no data change)';

describe('migrate()', () => {
  it('passes a current-version document through unchanged, applying no migrations', () => {
    const r = migrate(v5());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fromVersion).toBe(5);
    expect(r.applied).toEqual([]);
    expect(r.doc).toEqual(ProjectDocSchema.parse(v5()));
  });

  it('v4 → v5 (ADR-0123) only bumps schemaVersion: a v4 document is a valid v5 document', () => {
    const r = migrate(v4());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.applied).toEqual([V4_V5]);
    expect(r.doc).toEqual(ProjectDocSchema.parse({ ...v4(), schemaVersion: 5 }));
  });

  it('keeps the support sizes of a project (v5)', () => {
    const r = migrate(v5());
    if (!r.ok) throw new Error('fixture must migrate');
    expect(r.doc.scoped.sizeTables).toMatchObject([
      { table: 'saddle_sizes', whole: false, rows: [{ key: 1828.801, values: { t_p: 16 } }] },
    ]);
  });

  it('v3 → v4 (ADR-0121) only bumps schemaVersion: a v3 document is a valid v4 document', () => {
    const r = migrate(v3());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.applied).toEqual([V3_V4, V4_V5]);
    expect(r.doc).toEqual(ProjectDocSchema.parse({ ...v3(), schemaVersion: 5 }));
  });

  it('keeps the steel sections of a part, its table rows and its instance (v4)', () => {
    const r = migrate(v4());
    if (!r.ok) throw new Error('fixture must migrate');
    expect(r.doc.equipment[0]!.supports[0]!.part.sections).toEqual({ post: 'ISMB 200' });
    expect(r.doc.scoped.parts[0]!.sections).toEqual([{ name: 'post', default: 'W8X35' }]);
    expect(r.doc.scoped.parts[0]!.tables![0]!.rows[0]!.sections).toEqual({ post: 'W6X25' });
  });

  it('a v2 document only gets its schemaVersion bumped (ADR-0117, ADR-0118, ADR-0121)', () => {
    const r = migrate(v2());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fromVersion).toBe(2);
    expect(r.applied).toEqual([V2_V3, V3_V4, V4_V5]);
    expect(r.doc).toEqual(ProjectDocSchema.parse({ ...v2(), schemaVersion: 5 }));
  });

  it('keeps a support material and a nozzle whose size is not given (v3)', () => {
    const r = migrate(v3());
    if (!r.ok) throw new Error('fixture must migrate');
    const drum = r.doc.equipment[0]!;
    expect(drum.supports[0]!.part.materialSpecId).toBe('sa-516-70');
    expect(drum.nozzles.at(-1)).toMatchObject({ mark: 'N99', nps: 0, cls: 0 });
  });

  it('a v1 document only gets its schemaVersion bumped', () => {
    const r = migrate(v1());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fromVersion).toBe(1);
    expect(r.applied).toEqual([V1_V2, V2_V3, V3_V4, V4_V5]);
    expect(r.doc).toEqual(ProjectDocSchema.parse({ ...v1(), schemaVersion: 5 }));
  });

  it('keeps an expression qty on a part primitive (v2)', () => {
    const r = migrate(v2());
    expect(r.ok && r.doc.scoped.parts[1]!.primitives.map((p) => p.qty)).toEqual(['n', '2*n']);
  });

  it('is idempotent', () => {
    const once = migrate(v1());
    if (!once.ok) throw new Error('fixture must migrate');
    const twice = migrate(once.doc);
    expect(twice).toEqual({ ...once, fromVersion: CURRENT_SCHEMA_VERSION, applied: [] });
  });

  it('never mutates its input', () => {
    const input = v1();
    const before = JSON.stringify(input);
    migrate(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('reports a non-object input', () => {
    for (const input of [null, 42, 'project', [1, 2]]) {
      const r = migrate(input);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('not-an-object');
    }
  });

  it('reports a missing or malformed schemaVersion', () => {
    for (const schemaVersion of [undefined, '1', 0, 1.5]) {
      const doc = v1();
      if (schemaVersion === undefined) delete doc.schemaVersion;
      else doc.schemaVersion = schemaVersion;
      const r = migrate(doc);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('bad-schema-version');
    }
  });

  it('refuses a document written by a newer app instead of silently dropping its fields', () => {
    const r = migrate({ ...v1(), schemaVersion: CURRENT_SCHEMA_VERSION + 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('newer-version');
      expect(r.error.message).toContain(`${CURRENT_SCHEMA_VERSION + 1}`);
    }
  });

  it('reports schema violations with dotted paths', () => {
    const doc = v1() as { equipment: { qty: number }[] };
    doc.equipment[0]!.qty = 0;
    const r = migrate(doc);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('invalid');
      expect(r.error.issues?.map((i) => i.path)).toEqual(['equipment.0.qty']);
    }
  });
});

describe('MIGRATIONS registry', () => {
  it('is contiguous from v1 and ends at CURRENT_SCHEMA_VERSION', () => {
    // Every entry must be from = n, to = n + 1, starting at v1.
    MIGRATIONS.forEach((m, i) => {
      expect(m.from).toBe(i + 1);
      expect(m.to).toBe(i + 2);
    });
    expect(1 + MIGRATIONS.length).toBe(CURRENT_SCHEMA_VERSION);
  });
});

describe('runMigrations() (the scaffold, exercised with a fake v1 → v2 → v3 chain)', () => {
  const chain: Migration[] = [
    {
      from: 1,
      to: 2,
      description: 'add unitLabel',
      up: (doc) => ({ ...doc, unitLabel: 'SI' }),
    },
    {
      from: 2,
      to: 3,
      description: 'rename unitLabel → units',
      up: ({ unitLabel, ...rest }) => ({ ...rest, units: unitLabel }),
    },
  ];
  const accept = (doc: Record<string, unknown>) => ({ success: true as const, data: doc });

  it('applies each step in order and stamps the new schemaVersion after each', () => {
    const r = runMigrations(
      { schemaVersion: 1, name: 'x' },
      { migrations: chain, target: 3, validate: accept },
    );
    expect(r).toEqual({
      ok: true,
      fromVersion: 1,
      applied: ['v1→v2: add unitLabel', 'v2→v3: rename unitLabel → units'],
      doc: { schemaVersion: 3, name: 'x', units: 'SI' },
    });
  });

  it('starts from the document version, skipping earlier steps', () => {
    const r = runMigrations(
      { schemaVersion: 2, unitLabel: 'SI' },
      { migrations: chain, target: 3, validate: accept },
    );
    expect(r.ok && r.applied).toEqual(['v2→v3: rename unitLabel → units']);
  });

  it('reports a gap in the chain instead of skipping a version', () => {
    const r = runMigrations({ schemaVersion: 1 }, { migrations: [chain[1]!], target: 3, validate: accept });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('no-migration-path');
  });

  it('reports a migration that throws as a failure, not an exception', () => {
    const boom: Migration = {
      from: 1,
      to: 2,
      description: 'boom',
      up: () => {
        throw new Error('bad data');
      },
    };
    const r = runMigrations({ schemaVersion: 1 }, { migrations: [boom], target: 2, validate: accept });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('migration-failed');
      expect(r.error.message).toContain('bad data');
    }
  });
});

describe('archived schema fixtures (docs/DATA-MODEL.md §8)', () => {
  // Every archived document from every schema version must still open with the current app.
  const versions = readdirSync(SCHEMA_FIXTURES).filter((d) => /^v\d+$/.test(d));

  it('includes a fixture for every schema version', () => {
    for (let v = 1; v <= CURRENT_SCHEMA_VERSION; v++) expect(versions).toContain(`v${v}`);
  });

  for (const v of versions) {
    for (const file of readdirSync(new URL(`${v}/`, SCHEMA_FIXTURES)).filter((f) => f.endsWith('.json'))) {
      it(`${v}/${file} migrates to v${CURRENT_SCHEMA_VERSION} and validates`, () => {
        const r = migrate(readJson(new URL(`${v}/${file}`, SCHEMA_FIXTURES)));
        expect(r.ok ? [] : r.error).toEqual([]);
      });
    }
  }
});
