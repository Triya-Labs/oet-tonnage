import type { Pack } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { testPack } from './fixtures';
import {
  installPlan,
  isLibraryFile,
  packRef,
  readPackFiles,
  repinPack,
  samePack,
  setPackUse,
  standardRows,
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
      message: 'pick one company standard at a time',
    });
    expect(readPackFiles([file('a.json', testPack()), file('b.json', testPack())])).toMatchObject({
      ok: false,
    });
    const bad = readPackFiles([file('a.json', '{nope')]);
    expect(bad.ok === false && bad.message).toBe('it is damaged');
    const bundle = readPackFiles([
      file('pack.json', {
        ...testPack(),
        tables: [{ name: 'x', keyInput: 'D', mode: 'step', csv: 'x.csv' }],
      }),
    ]);
    expect(bundle.ok === false && bundle.message).toBe('it goes with x.csv; pick these files together');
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
    expect(r.ok === false && r.message).toMatch(/^x\.csv: Table "x": the CSV has no row/);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['table.csv-key', 'table.csv-no-rows']);
  });

  it('a pack the kernel refuses lists its first problems with paths', () => {
    const r = readPackFiles([file('a.json', { ...testPack(), version: '1' })]);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message).toMatch(/^it has 1 mistake: version: /);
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

  it('lists the standards of this browser by name, and those the project names that are not here', () => {
    const here = [installed({ id: 'zeta', name: 'Zeta' }), installed()];
    const rows = standardRows(here, [
      { packId: 'zeta', name: 'Zeta', version: '0.9.0' },
      { packId: 'gone', name: 'Gone', version: '1.0.0' },
    ]);
    expect(rows.map((r) => [r.name, r.used, r.pack !== undefined])).toEqual([
      ['ACME supports', false, true],
      ['Gone', true, false],
      ['Zeta', true, true],
    ]);
    expect(standardRows([installed()], undefined).map((r) => r.used)).toEqual([false]);
  });

  it('tells the file of my data from a company standard', () => {
    expect(isLibraryFile('{"format":"tonnage-library"}')).toBe(true);
    expect(isLibraryFile(JSON.stringify(testPack()))).toBe(false);
    expect(isLibraryFile('D,n')).toBe(false);
  });

  it('pickers offer the parts of the installed packs the project uses only', () => {
    const packs = [testPack(), testPack({ id: 'unused', parts: [] })];
    expect(usedPackParts(packs, [packRef(testPack())]).map((p) => p.id)).toEqual(['acme.pad']);
    expect(usedPackParts(packs, [])).toEqual([]);
    expect(usedPackParts(undefined, undefined)).toEqual([]);
  });
});
