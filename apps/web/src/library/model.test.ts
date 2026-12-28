import { describe, expect, it } from 'vitest';
import { testOverride, testPart, testSpec } from './fixtures';
import {
  EMPTY_LIBRARY,
  buildLibraryFile,
  canPromote,
  canRemove,
  filterRows,
  partVersions,
  projectItems,
  readLibraryFile,
  samePart,
  sameOverride,
  scopeRows,
  type ScopeRow,
} from './model';

const statusOf = (rows: ScopeRow[], scope: string, kind: string, identity: string) =>
  rows.find((r) => r.scope === scope && r.kind === kind && r.identity === identity)?.status;

describe('library identities and sameness', () => {
  it('orders part versions by semver, not by text (1.2.0 < 1.10.0)', () => {
    const parts = ['1.10.0', '1.2.0', '2.0.0-rc.1', '1.0.0'].map((version) => testPart({ version }));
    expect(partVersions(parts, 'acme.lug')).toEqual(['1.0.0', '1.2.0', '1.10.0', '2.0.0-rc.1']);
    expect(partVersions(parts, 'other')).toEqual([]);
  });

  it('treats a promoted copy (scope changed, keys reordered) as the same part', () => {
    const a = testPart();
    // Same fields in reverse key order, library scope.
    const b = { ...(Object.fromEntries(Object.entries(a).reverse()) as typeof a), scope: 'library' as const };
    expect(samePart(a, b)).toBe(true);
    expect(samePart(a, testPart({ inputs: [{ name: 'kg', unit: 'kg', default: 60 }] }))).toBe(false);
  });

  it('compares overrides by dataset, key and values, not id or note', () => {
    expect(
      sameOverride(testOverride(), testOverride({ id: '0190a1b2-0000-7000-8000-0000000000bb', note: 'x' })),
    ).toBe(true);
    expect(sameOverride(testOverride(), testOverride({ values: { kg: 13 } }))).toBe(false);
  });
});

describe('scopes listing', () => {
  const builtin = {
    parts: [
      testPart({ id: 'builtin.lug', scope: 'builtin' }),
      testPart({ id: 'builtin.clip', scope: 'builtin' }),
    ],
    specs: [testSpec({ id: 'CS-plate', scope: 'builtin' })],
  };

  it('lists built-in, then library, then project rows with their status', () => {
    const library = {
      parts: [testPart({ id: 'builtin.lug', scope: 'library' }), testPart({ scope: 'library' })],
      specs: [testSpec({ scope: 'library', density: 7800 })],
      overrides: [testOverride()],
      sizes: [],
    };
    const project = {
      parts: [testPart(), testPart({ id: 'acme.pad', name: 'Pad' }), testPart({ version: '1.1.0' })],
      specs: [testSpec({ density: 7850 })],
      overrides: [testOverride({ values: { kg: 13 } })],
      sizes: [],
    };
    const rows = scopeRows({ builtin, library, project });
    expect(rows.map((r) => r.scope)).toEqual([
      'builtin',
      'builtin',
      'builtin',
      'library',
      'library',
      'library',
      'library',
      'project',
      'project',
      'project',
      'project',
      'project',
    ]);
    // A library copy with a built-in's id + version replaces it; the built-in reads "overridden".
    expect(statusOf(rows, 'builtin', 'part', 'builtin.lug@1.0.0')).toBe('overridden');
    expect(statusOf(rows, 'builtin', 'part', 'builtin.clip@1.0.0')).toBe('builtin');
    expect(statusOf(rows, 'library', 'part', 'builtin.lug@1.0.0')).toBe('replaces-builtin');
    expect(statusOf(rows, 'library', 'part', 'acme.lug@1.0.0')).toBe('library');
    // Project copies: identical in the library, differing (density 7850 vs 7800), or only in the project.
    expect(statusOf(rows, 'project', 'part', 'acme.lug@1.0.0')).toBe('in-library');
    expect(statusOf(rows, 'project', 'part', 'acme.lug@1.1.0')).toBe('project');
    expect(statusOf(rows, 'project', 'part', 'acme.pad@1.0.0')).toBe('project');
    expect(statusOf(rows, 'project', 'spec', 'acme.cs-plate')).toBe('differs');
    expect(statusOf(rows, 'project', 'override', 'flange.texasflange|6|150|WN')).toBe('differs');
    expect(new Set(rows.map((r) => r.rowId)).size).toBe(rows.length);
  });

  it('promotes only project rows not already identical in the library; removes only library rows', () => {
    const rows = scopeRows({
      builtin,
      library: { ...EMPTY_LIBRARY, parts: [testPart({ scope: 'library' })] },
      project: {
        parts: [testPart(), testPart({ id: 'acme.pad' })],
        specs: [testSpec()],
        overrides: [],
        sizes: [],
      },
    });
    expect(rows.filter(canPromote).map((r) => r.identity)).toEqual(['acme.pad@1.0.0', 'acme.cs-plate']);
    expect(rows.filter(canRemove).map((r) => r.identity)).toEqual(['acme.lug@1.0.0']);
  });

  it('maps selected project rows back to the project items', () => {
    const project = {
      parts: [testPart(), testPart({ id: 'acme.pad' })],
      specs: [testSpec()],
      overrides: [testOverride()],
      sizes: [],
    };
    const rows = scopeRows({ builtin, library: EMPTY_LIBRARY, project });
    const picked = rows.filter((r) => r.scope === 'project' && r.id !== 'acme.lug');
    const items = projectItems(picked, project);
    expect(items.parts.map((p) => p.id)).toEqual(['acme.pad']);
    expect(items.specs).toHaveLength(1);
    expect(items.overrides).toHaveLength(1);
  });

  it('filters by scope, kind and a case-insensitive search', () => {
    const rows = scopeRows({
      builtin,
      library: { ...EMPTY_LIBRARY, overrides: [testOverride()] },
      project: { parts: [testPart({ name: 'Davit arm' })], specs: [], overrides: [], sizes: [] },
    });
    expect(filterRows(rows, { scope: 'builtin', kind: 'part', query: '' }).map((r) => r.id)).toEqual([
      'builtin.lug',
      'builtin.clip',
    ]);
    expect(filterRows(rows, { scope: 'all', kind: 'all', query: 'DAVIT' }).map((r) => r.scope)).toEqual([
      'project',
    ]);
    expect(filterRows(rows, { scope: 'all', kind: 'override', query: 'texas' })).toHaveLength(1);
  });

  it('lists no project rows when no project is open', () => {
    const rows = scopeRows({ builtin, library: EMPTY_LIBRARY, project: null });
    expect(rows.every((r) => r.scope === 'builtin')).toBe(true);
  });
});

describe('library file', () => {
  it('round-trips parts, specs and overrides with library scope, sorted', () => {
    const file = buildLibraryFile(
      {
        parts: [testPart({ version: '1.10.0' }), testPart({ version: '1.2.0' })],
        specs: [testSpec()],
        overrides: [testOverride()],
        sizes: [],
      },
      '2026-12-01T10:00:00.000Z',
      '0.4.0',
    );
    expect(file.parts.map((p) => p.version)).toEqual(['1.2.0', '1.10.0']);
    const back = readLibraryFile(JSON.stringify(file));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.problems).toEqual([]);
    expect(back.contents.parts.map((p) => p.scope)).toEqual(['library', 'library']);
    expect(back.contents.specs[0]!.scope).toBe('library');
    expect(back.contents.overrides[0]).toEqual(testOverride());
  });

  it('carries the rules for new projects, but never the prices', () => {
    const starting = [
      {
        projectionTable: [{ maxNps: 60, projectionMm: 300 }],
        rateCard: { currency: 'INR', material: [], fabrication: [], extras: [] },
      },
    ];
    const file = buildLibraryFile({ ...EMPTY_LIBRARY, starting }, '2026-12-28T10:00:00.000Z', '1.0.0');
    expect(JSON.stringify(file)).not.toContain('INR');
    const back = readLibraryFile(JSON.stringify(file));
    expect(back.ok && back.contents.starting).toEqual([{ projectionTable: starting[0]!.projectionTable }]);
  });

  it('refuses files that are not library files or come from a newer app, and skips bad items', () => {
    expect(readLibraryFile('nope')).toMatchObject({ ok: false });
    expect(readLibraryFile('{"format":"tonnage-package"}')).toMatchObject({ ok: false });
    expect(readLibraryFile('{"format":"tonnage-library","formatVersion":2}')).toMatchObject({ ok: false });
    const r = readLibraryFile(
      JSON.stringify({
        format: 'tonnage-library',
        formatVersion: 1,
        parts: [testPart(), { id: 'x' }],
        specs: 'no',
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contents.parts).toHaveLength(1);
    expect(r.problems).toHaveLength(2);
    expect(r.problems[0]).toMatch(/^Part 2:/);
    expect(r.problems[1]).toMatch(/^Material: not a list/);
  });
});
