import { describe, expect, it } from 'vitest';
import { testOverride, testPart, testSpec } from './fixtures';
import {
  EMPTY_LIBRARY,
  buildLibraryFile,
  partVersions,
  readLibraryFile,
  samePart,
  sameOverride,
} from './model';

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
