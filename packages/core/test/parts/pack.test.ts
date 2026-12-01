// parts/ pack loader: schema, part validation, duplicates (docs/KERNEL.md §15.6, PRD §12.5).
import { describe, expect, it } from 'vitest';
import { loadPack, type Pack } from '../../src/index';
import { LUG, PACK } from '../fixtures/parts';

describe('loadPack', () => {
  it('accepts a valid pack (from oet-datasets or a user file) as parsed JSON', () => {
    const r = loadPack(JSON.parse(JSON.stringify(PACK)));
    expect(r).toEqual({ ok: true, pack: PACK, diagnostics: [] });
  });

  it('keeps an optional license (oet-datasets packs carry one); a pack without one stays valid', () => {
    const r = loadPack({ ...PACK, license: 'MIT' });
    expect(r).toMatchObject({ ok: true, pack: { license: 'MIT' }, diagnostics: [] });
    expect(loadPack({ ...PACK, license: 3 })).toMatchObject({ ok: false });
  });

  it('accepts projection and pad rules', () => {
    const p: Pack = {
      ...PACK,
      projectionTable: [
        { maxNps: 2, projectionMm: 150 },
        { maxNps: 24, projectionMm: 250 },
      ],
      padRule: { odFactor: 2, thicknessMode: 'shell' },
    };
    expect(loadPack(p)).toMatchObject({ ok: true, diagnostics: [] });
  });

  it('schema problems are pack.invalid with dotted paths, never throws', () => {
    const { attribution: _a, ...noAttribution } = PACK;
    const r = loadPack({ ...noAttribution, version: '1' });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => [d.code, d.path]).sort()).toEqual([
      ['pack.invalid', 'attribution'],
      ['pack.invalid', 'version'],
    ]);
    expect(loadPack(undefined)).toMatchObject({ ok: false });
    expect(loadPack([])).toMatchObject({ ok: false });
  });

  it('a part error refuses the pack, with the path inside the pack', () => {
    const bad = { ...LUG, id: 'bad', inputs: [...LUG.inputs, { name: 'sqrt', unit: 'none', default: 0 }] };
    const r = loadPack({ ...PACK, parts: [PACK.parts[0], bad] });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => [d.code, d.sourceId, d.path])).toEqual([
      ['part.input-reserved', 'acme-supports', 'parts.1.inputs.2.name'],
    ]);
  });

  it('duplicate table names and duplicate part id + version are refused', () => {
    const r = loadPack({
      ...PACK,
      parts: [PACK.parts[0], PACK.parts[0]],
      tables: [PACK.tables[0], PACK.tables[0]],
    });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ['pack.duplicate-part', 'parts.1'],
      ['pack.duplicate-table', 'tables.1'],
    ]);
  });
});
