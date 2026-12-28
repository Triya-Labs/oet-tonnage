// parts/ library: scopes builtin ← pack ← library ← project, pinned versions, pack tables, promotion
// (docs/KERNEL.md §15.5, PRD §12.4–12.5).
import { describe, expect, it } from 'vitest';
import {
  PART_LAYERS,
  compareSemver,
  createPartLibrary,
  expandPart,
  findPart,
  listParts,
  partVersions,
  promotePart,
  type Part,
} from '../../src/index';
import { LUG, NECK, PACK, SADDLE } from '../fixtures/parts';

describe('compareSemver', () => {
  it.each([
    ['1.0.0', '1.0.0', 0],
    ['1.0.0', '1.0.1', -1],
    ['1.10.0', '1.9.0', 1], // numeric, not text, comparison
    ['2.0.0', '10.0.0', -1],
    ['1.0.0-beta', '1.0.0', -1], // a pre-release sorts before its release
    ['1.0.0-alpha', '1.0.0-beta', -1],
    ['1.0.0-alpha.2', '1.0.0-alpha.10', -1], // numeric identifiers compare numerically
    ['1.0.0-1', '1.0.0-alpha', -1], // numeric identifiers sort before text ones
    ['1.0.0-alpha', '1.0.0-alpha.1', -1], // fewer identifiers sort first
    ['1.0.0+build.5', '1.0.0+build.9', 0], // build metadata is ignored
  ])('%s vs %s → %d', (a, b, expected) => {
    expect(compareSemver(a, b)).toBe(expected);
    expect(compareSemver(b, a)).toBe(-expected || 0);
  });
});

describe('createPartLibrary — layering', () => {
  it('orders layers builtin ← pack ← library ← project', () => {
    expect([...PART_LAYERS]).toEqual(['builtin', 'pack', 'library', 'project']);
  });

  it('a same id + version in a higher layer shadows the lower one (reset = delete the copy)', () => {
    const edited: Part = {
      ...SADDLE,
      scope: 'library',
      inputs: SADDLE.inputs.map((i) => (i.name === 'ribs' ? { ...i, default: 9 } : i)),
    };
    const lib = createPartLibrary({ builtin: [SADDLE, LUG], library: [edited] });
    expect(lib.diagnostics).toEqual([]);
    const f = findPart(lib, 'test-saddle', '1.0.0');
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(f.entry.layer).toBe('library');
    expect(f.entry.replaces).toEqual(['builtin']);
    expect(f.entry.part).toBe(edited);
    expect(f.diagnostics).toEqual([]);
  });

  it('the supplying layer decides precedence, whatever the part says in `scope`', () => {
    // SADDLE says scope 'builtin' but is passed as a project part.
    const lib = createPartLibrary({ builtin: [LUG], project: [SADDLE] });
    const f = findPart(lib, 'test-saddle', '1.0.0');
    expect(f.ok && f.entry.layer).toBe('project');
  });

  it('a duplicate within one layer: the later one wins, with a warning', () => {
    const twin: Part = { ...LUG, name: 'Twin' };
    const lib = createPartLibrary({ library: [LUG, twin] });
    expect(lib.diagnostics.map((d) => [d.severity, d.code, d.sourceId])).toEqual([
      ['warning', 'part.duplicate', 'test-lug'],
    ]);
    const f = findPart(lib, 'test-lug', '1.0.0');
    expect(f.ok && f.entry.part.name).toBe('Twin');
  });

  it('pack parts sit between built-ins and the user library', () => {
    const lib = createPartLibrary({ packs: [PACK] });
    const f = findPart(lib, 'acme-lug', '1.0.0');
    expect(f.ok && [f.entry.layer, f.entry.packId]).toEqual(['pack', 'acme-supports']);
  });

  it('invalid parts in a layer are reported but kept (save-time validation already ran)', () => {
    const bad: Part = {
      ...LUG,
      id: 'bad',
      inputs: [...LUG.inputs, { name: 'PI', unit: 'none', default: 0 }],
    };
    const lib = createPartLibrary({ library: [bad] });
    expect(lib.diagnostics).toEqual([]); // validation is per use, reported by findPart
    const f = findPart(lib, 'bad', '1.0.0');
    expect(f.ok).toBe(true);
    expect(f.ok && f.compiled.issues.map((i) => i.code)).toEqual(['part.input-reserved']);
  });
});

describe('findPart — pinned versions', () => {
  const v11: Part = { ...SADDLE, version: '1.1.0', scope: 'library' };
  const v2: Part = { ...SADDLE, version: '2.0.0', scope: 'library' };
  const lib = createPartLibrary({ builtin: [SADDLE], library: [v2, v11] });

  it('finds the exact pinned version', () => {
    const f = findPart(lib, 'test-saddle', '1.1.0');
    expect(f.ok && f.entry.part).toBe(v11);
    expect(f.diagnostics).toEqual([]);
  });

  it('lists versions ascending', () => {
    expect(partVersions(lib, 'test-saddle')).toEqual(['1.0.0', '1.1.0', '2.0.0']);
    expect(partVersions(lib, 'none')).toEqual([]);
  });

  it('a missing pinned version substitutes the highest available, with a warning in words', () => {
    const f = findPart(lib, 'test-saddle', '1.5.0', { sourceId: 'row-1' });
    expect(f.ok && f.entry.part.version).toBe('2.0.0');
    expect(f.diagnostics.map((d) => [d.severity, d.code, d.sourceId])).toEqual([
      ['warning', 'part.version-substituted', 'row-1'],
    ]);
    expect(f.diagnostics[0]!.message).toBe(
      'Test saddle was improved since this project was saved; the present one is used, so its weight may have changed.',
    );
  });

  it('says nothing when a built-in part only got new names or extra sizes (same first number)', () => {
    const now: Part = { ...SADDLE, version: '1.2.0' };
    const builtin = createPartLibrary({ builtin: [now] });
    const f = findPart(builtin, 'test-saddle', '1.0.0');
    expect(f.ok && f.entry.part.version).toBe('1.2.0');
    expect(f.diagnostics).toEqual([]);
    // an older one, another first number, or a user's own part: still said
    expect(findPart(builtin, 'test-saddle', '1.3.0').diagnostics).toHaveLength(1);
    expect(findPart(builtin, 'test-saddle', '0.9.0').diagnostics).toHaveLength(1);
    const own = createPartLibrary({ library: [{ ...now, scope: 'library' }] });
    expect(findPart(own, 'test-saddle', '1.0.0').diagnostics).toHaveLength(1);
  });

  it('an unknown part id is an error', () => {
    const f = findPart(lib, 'nope', '1.0.0', { sourceId: 'row-1' });
    expect(f).toEqual({
      ok: false,
      diagnostics: [
        expect.objectContaining({ severity: 'error', code: 'part.not-found', sourceId: 'row-1' }),
      ],
    });
  });

  it('caches the compiled part per library', () => {
    const a = findPart(lib, 'test-saddle', '1.1.0');
    const b = findPart(lib, 'test-saddle', '1.1.0');
    expect(a.ok && b.ok && a.compiled === b.compiled).toBe(true);
  });
});

describe('listParts', () => {
  it('lists the latest version of each id in first-appearance order, optionally by layer', () => {
    const v11: Part = { ...SADDLE, version: '1.1.0', scope: 'library' };
    const lib = createPartLibrary({ builtin: [SADDLE, LUG], packs: [PACK], library: [NECK, v11] });
    expect(listParts(lib).map((e) => [e.part.id, e.part.version, e.layer])).toEqual([
      ['test-saddle', '1.1.0', 'library'],
      ['test-lug', '1.0.0', 'builtin'],
      ['acme-lug', '1.0.0', 'pack'],
      ['test-neck', '1.0.0', 'library'],
    ]);
    expect(listParts(lib, { layer: 'builtin' }).map((e) => e.part.id)).toEqual(['test-saddle', 'test-lug']);
  });
});

describe('pack tables replace part tables by name', () => {
  it('a found part uses the pack table, and the basis names the pack', () => {
    const lib = createPartLibrary({ builtin: [SADDLE], packs: [PACK] });
    const f = findPart(lib, 'test-saddle', '1.0.0');
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    // D = 3000 → pack row 0: h_web 600.
    const x = expandPart(
      f.compiled,
      { qty: 1 },
      { idPrefix: 's', bindings: { 'shell.OD': 3000, 'shell.t': 12 } },
    );
    expect(x.primitives[0]!.params.h).toBe(600);
    expect(x.basis[2]).toBe(
      'h_web = 600 mm (table saddle_dims from pack acme-supports v1.2.0, D = 3000 → row 0)',
    );
  });

  it('two packs with the same table: the later pack wins, with a warning', () => {
    const later = {
      ...PACK,
      id: 'later',
      parts: [],
      tables: [{ ...PACK.tables[0]!, rows: [{ key: 0, values: { h_web: 1 } }] }],
    };
    const lib = createPartLibrary({ builtin: [SADDLE], packs: [PACK, later] });
    expect(lib.diagnostics.map((d) => [d.code, d.sourceId])).toEqual([['pack.duplicate-table', 'later']]);
    expect(lib.tables.get('saddle_dims')?.packId).toBe('later');
  });

  it('an incompatible pack table (key is not an input of the part) is refused for that part', () => {
    const odd = { ...PACK, tables: [{ ...PACK.tables[0]!, keyInput: 'OD' }] };
    const lib = createPartLibrary({ builtin: [SADDLE], packs: [odd] });
    const f = findPart(lib, 'test-saddle', '1.0.0');
    expect(f.ok && f.compiled.issues.map((i) => [i.severity, i.code])).toEqual([
      ['error', 'part.pack-table-incompatible'],
    ]);
    // The part's own table still applies: D = 3000 → row 2800, h_web 450.
    if (!f.ok) return;
    const x = expandPart(
      f.compiled,
      { qty: 1 },
      { idPrefix: 's', bindings: { 'shell.OD': 3000, 'shell.t': 12 } },
    );
    expect(x.primitives[0]!.params.h).toBe(450);
  });

  it('pack table values the part does not have are dropped with a warning', () => {
    const extra = {
      ...PACK,
      tables: [{ ...PACK.tables[0]!, rows: [{ key: 0, values: { h_web: 600, ribs: 6, pad_t: 9 } }] }],
    };
    const lib = createPartLibrary({ builtin: [SADDLE], packs: [extra] });
    const f = findPart(lib, 'test-saddle', '1.0.0');
    expect(f.ok && f.compiled.issues.map((i) => [i.severity, i.code])).toEqual([
      ['warning', 'part.table-value-unknown'],
    ]);
  });
});

describe('promotePart', () => {
  it('returns a copy with the new scope and leaves the original alone', () => {
    const local: Part = { ...LUG, scope: 'project' };
    const promoted = promotePart(local, 'library');
    expect(promoted).toEqual({ ...LUG, scope: 'library' });
    expect(local.scope).toBe('project');
  });
});
