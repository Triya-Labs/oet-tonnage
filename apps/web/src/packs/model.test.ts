import type { Pack } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { testPack } from './fixtures';
import {
  installPlan,
  packRef,
  packRows,
  readPackFiles,
  repinPack,
  samePack,
  setPackUse,
  usedPackParts,
  type InstalledPack,
} from './model';

const installed = (over: Parameters<typeof testPack>[0] = {}): InstalledPack => ({
  pack: testPack(over),
  source: 'acme.json',
  savedAt: '2026-12-01T10:00:00.000Z',
});
const file = (name: string, value: unknown) => ({
  name,
  text: typeof value === 'string' ? value : JSON.stringify(value),
});

describe('readPackFiles', () => {
  it('reads one pack .json through the kernel loader (a BOM is ignored)', () => {
    const r = readPackFiles([file('acme.json', `\uFEFF${JSON.stringify(testPack())}`)]);
    expect(r).toEqual({ ok: true, pack: testPack(), diagnostics: [] });
  });

  it('refuses no or two .json files, bad JSON, and a CSV table whose file was not picked', () => {
    expect(readPackFiles([file('t.csv', 'a,b')])).toMatchObject({
      ok: false,
      message: 'Pick one pack .json file.',
    });
    expect(readPackFiles([file('a.json', testPack()), file('b.json', testPack())])).toMatchObject({
      ok: false,
    });
    const bad = readPackFiles([file('a.json', '{nope')]);
    expect(bad.ok === false && bad.message).toMatch(/^a\.json is not JSON/);
    const bundle = readPackFiles([
      file('pack.json', {
        ...testPack(),
        tables: [{ name: 'x', keyInput: 'D', mode: 'step', csv: 'x.csv' }],
      }),
    ]);
    expect(bundle.ok === false && bundle.message).toBe(
      'pack.json names CSV file(s) that were not picked: x.csv. Pick them with the .json file.',
    );
  });

  it('reads tables kept as CSV files (oet-datasets layout) with the kernel CSV reader (#84, ADR-0051)', () => {
    // tables/chairs.csv is matched by base name, case ignored; rows come out sorted (2000 before 3000).
    const r = readPackFiles([
      file('pack.json', {
        ...testPack(),
        tables: [{ name: 'chairs', keyInput: 'D', mode: 'step', csv: 'tables/Chairs.csv' }],
      }),
      file('chairs.csv', '# ACME std 4, table 2\nD (mm),n_chairs\n3000,16\n0,8\n'),
    ]);
    expect(r.ok).toBe(true);
    expect(r.ok && r.pack.tables).toEqual([
      {
        name: 'chairs',
        keyInput: 'D',
        mode: 'step',
        rows: [
          { key: 0, values: { n_chairs: 8 } },
          { key: 3000, values: { n_chairs: 16 } },
        ],
      },
    ]);
    expect(r.diagnostics.map((d) => [d.code, d.sourceId])).toEqual([['table.csv-sorted', testPack().id]]);
  });

  it('a CSV file with no usable rows refuses the pack with the file name', () => {
    const r = readPackFiles([
      file('pack.json', {
        ...testPack(),
        tables: [{ name: 'x', keyInput: 'D', mode: 'step', csv: 'x.csv' }],
      }),
      file('x.csv', 'D,n\nabc,1\n'),
    ]);
    expect(r.ok === false && r.message).toMatch(/^pack\.json: x\.csv: Table "x": the CSV has no row/);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['table.csv-key', 'table.csv-no-rows']);
  });

  it('a pack the kernel refuses lists its first problems with paths', () => {
    const r = readPackFiles([file('a.json', { ...testPack(), version: '1' })]);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message).toMatch(/^a\.json is not a valid pack \(1 problem\(s\)\): version: /);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['pack.invalid']);
  });
});

describe('installPlan', () => {
  it('new id, identical re-install (key order ignored), upgrade, downgrade and same-version change', () => {
    const have = [installed({ version: '1.2.0' })];
    expect(installPlan([], testPack())).toEqual({ kind: 'new' });
    const reordered = Object.fromEntries(Object.entries(testPack({ version: '1.2.0' })).reverse()) as Pack;
    expect(samePack(reordered, testPack({ version: '1.2.0' }))).toBe(true);
    expect(installPlan(have, testPack({ version: '1.2.0' }))).toEqual({ kind: 'same' });
    expect(installPlan(have, testPack({ version: '1.10.0' }))).toEqual({
      kind: 'replace',
      previous: '1.2.0',
      change: 'upgrade',
    });
    expect(installPlan(have, testPack({ version: '1.2.0-rc.1' }))).toMatchObject({ change: 'downgrade' });
    expect(installPlan(have, testPack({ version: '1.2.0', name: 'Renamed' }))).toMatchObject({
      change: 'content',
    });
  });
});

describe('project use', () => {
  const other = { packId: 'other', name: 'Other', version: '2.0.0' };

  it('turns a pack on (pinned, in place when re-pinned) and off', () => {
    const on = setPackUse([other], testPack(), true);
    expect(on).toEqual([other, packRef(testPack())]);
    expect(setPackUse([packRef(testPack({ version: '0.9.0' })), other], testPack(), true)).toEqual([
      packRef(testPack()),
      other,
    ]);
    expect(setPackUse(on, testPack(), false)).toEqual([other]);
  });

  it('repins a used pack after a new version is installed; unused or current → null', () => {
    const refs = [packRef(testPack({ version: '1.0.0' }))];
    expect(repinPack(refs, testPack({ version: '1.1.0' }))).toEqual([
      packRef(testPack({ version: '1.1.0' })),
    ]);
    expect(repinPack(refs, testPack())).toBeNull();
    expect(repinPack([], testPack())).toBeNull();
  });

  it('lists installed packs by id with their status, then referenced packs that are not installed', () => {
    const rows = packRows(
      [installed({ id: 'zeta', version: '1.0.0' }), installed(), installed({ id: 'beta', version: '3.0.0' })],
      [
        { packId: 'zeta', name: 'Zeta', version: '1.0.0' },
        { packId: 'beta', name: 'Beta', version: '2.0.0' },
        { packId: 'gone', name: 'Gone', version: '1.0.0' },
      ],
    );
    expect(rows.map((r) => [r.id, r.status, r.version, r.pinned ?? null])).toEqual([
      ['acme-supports', 'installed', '1.0.0', null],
      ['beta', 'used-other-version', '3.0.0', '2.0.0'],
      ['zeta', 'used', '1.0.0', '1.0.0'],
      ['gone', 'missing', '1.0.0', '1.0.0'],
    ]);
    expect(rows[0]).toMatchObject({
      parts: 1,
      tables: 1,
      license: 'MIT',
      installed: true,
      source: 'acme.json',
    });
    expect(rows[3]).toMatchObject({ installed: false, parts: 0 });
    // No project open: installed packs only.
    expect(packRows([installed()], null).map((r) => r.status)).toEqual(['installed']);
  });

  it('pickers offer the parts of the installed packs the project uses only', () => {
    const packs = [testPack(), testPack({ id: 'unused', parts: [] })];
    expect(usedPackParts(packs, [packRef(testPack())]).map((p) => p.id)).toEqual(['acme.pad']);
    expect(usedPackParts(packs, [])).toEqual([]);
    expect(usedPackParts(undefined, undefined)).toEqual([]);
  });
});
