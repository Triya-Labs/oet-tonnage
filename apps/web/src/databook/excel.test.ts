// The data book out to Excel and back: nothing changes by going out and in, and an edited sheet changes what it should.
import type { EvaluationEnvironment, UnitSystem } from '@oet/tonnage-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { readXlsx, type ReadSheet } from '../reports/xlsx/reader';
import { sheetNames, writeXlsx } from '../reports/xlsx/writer';
import { bookChapters } from './catalog';
import { bookSheets, readBook, sheetTitle, type ExcelChoice } from './excel';
import { EMPTY_LAYER, type BookData, type BookScope } from './layers';
import type { BookChapter, BookTable } from './table';

let env: EvaluationEnvironment;
let chapters: BookChapter[];
let fresh: BookData;
let n = 0;
const newId = () => `0190a1b2-0000-7000-8000-${String(++n).padStart(12, '0')}`;
const tableOf = (id: string): BookTable => chapters.flatMap((c) => c.tables).find((x) => x.id === id)!;

beforeAll(async () => {
  env = (await loadBaseEnvironment()).env;
  chapters = bookChapters(env);
  fresh = { env, all: EMPTY_LAYER, project: EMPTY_LAYER };
});

function out(
  data: BookData,
  choice: ExcelChoice,
  units: UnitSystem = 'metric',
  scope: BookScope = 'project',
): ReadSheet[] {
  const r = readXlsx(writeXlsx(bookSheets(chapters, data, scope, units, choice)));
  if (!r.ok) throw new Error(r.reason);
  return r.sheets;
}
const back = (
  sheets: ReadSheet[],
  data: BookData = fresh,
  units: UnitSystem = 'metric',
  scope: BookScope = 'project',
) => readBook(sheets, chapters, data, scope, units, newId);
/** Column of a head in a written sheet (heads are in row 5). */
const col = (s: ReadSheet, head: string) => s.rows[4]!.indexOf(head);
const rowAt = (s: ReadSheet, first: string | number) => s.rows.findIndex((r, i) => i > 4 && r[0] === first);

describe('out and in again', () => {
  it('every table has its own title and sheet name', () => {
    const titles = chapters.flatMap((c) => c.tables.map((x) => sheetTitle(c, x)));
    expect(new Set(titles).size).toBe(titles.length);
    const names = chapters.flatMap((c) => c.tables.map((x) => x.name));
    expect(sheetNames(names).filter((x) => / \(\d+\)$/.test(x))).toEqual([]);
  });

  it.each(['metric', 'imperial'] as const)('changes nothing, for all tables (%s)', (units) => {
    const sheets = out(fresh, 'all', units);
    expect(sheets).toHaveLength(chapters.flatMap((c) => c.tables).filter((x) => !x.prices).length);
    const r = back(sheets, fresh, units);
    expect(r.lines.slice(0, 5)).toEqual([]);
    expect(r).toMatchObject({ changed: 0, added: 0, problems: 0, company: [], unknown: [] });
    expect(r.found).toBe(sheets.length);
    expect(r.next).toBe(fresh);
  });

  it('a metric sheet read in an imperial project keeps its units', () => {
    const r = back(out(fresh, { tableId: 'section.is:ISMC' }), fresh, 'imperial');
    expect(r).toMatchObject({ found: 1, changed: 0, problems: 0 });
  });

  it('cost rates go out only when their own table is saved, and come back with their currency', () => {
    const material = tableOf('rates.material');
    const cells = { familyId: 'cs', form: 'plate', specId: null, ratePerKg: 95, currency: 'INR' };
    const priced = material.add!(fresh, 'project', cells, newId);
    if (!priced.ok) throw new Error(priced.message);
    for (const choice of ['all', 'mine'] as const)
      expect(JSON.stringify(out(priced.data, choice))).not.toContain('INR');
    const sheets = out(priced.data, { tableId: 'rates.material' });
    expect(back(sheets, priced.data)).toMatchObject({ found: 1, changed: 0, added: 0, problems: 0 });
    const r = back(sheets);
    expect(r).toMatchObject({ added: 1, problems: 0 });
    expect(r.next.project!.rules!.rateCard).toMatchObject({
      currency: 'INR',
      material: [{ familyId: 'cs', form: 'plate', ratePerKg: 95 }],
    });
  });

  it('only my changes: the changed rows, enough to give a colleague the same values', () => {
    const wn = tableOf('flange.texasflange:WN');
    const row = wn.rows(fresh, 'project').find((x) => x.id === '6')!;
    const set = wn.set(fresh, 'project', row, '150', 11.5, newId);
    if (!set.ok) throw new Error(set.message);
    const mine = tableOf('support:saddle').company!.start(set.data, 'project', 'copy', newId);
    const sheets = out(mine, 'mine');
    expect(sheets.map((s) => s.name)).toEqual(['Weld neck, Texas Flange', 'Saddles']);
    expect(sheets[0]!.rows).toHaveLength(6);
    const r = back(sheets, fresh, 'metric', 'all');
    expect(r).toMatchObject({ changed: 1, added: 0, problems: 0, company: [{ name: 'Saddles', rows: 9 }] });
    expect(r.next.all.overrides).toMatchObject([{ key: '6|150|WN', values: { massKg: 11.5 } }]);
    expect(r.next.all.sizes).toMatchObject([{ table: 'saddle_sizes', whole: true }]);
    // The same file again: nothing left to do.
    expect(back(sheets, r.next, 'metric', 'all')).toMatchObject({ changed: 0, company: [], lines: [] });
  });
});

describe('an edited sheet', () => {
  it('changes a value, adds a row, leaves blank cells alone and names what it cannot use', () => {
    const [sheet] = out(fresh, { tableId: 'section.is:ISMC' }) as [ReadSheet];
    const kg = sheet.rows[4]!.findIndex((h) => String(h).startsWith('Weight per length'));
    const at = rowAt(sheet, 'ISMC 125');
    const was = sheet.rows[at]![kg];
    sheet.rows[at]![kg] = 13.7;
    sheet.rows[at + 1]![kg] = null;
    sheet.rows[at + 2]![kg] = 'heavy';
    const added: (string | number | null)[] = [];
    added[0] = 'ISMC 999';
    added[kg] = 99.9;
    sheet.rows.push(
      Array.from(added, (x) => x ?? null),
      ['ISMC 125'],
    );
    const r = back([sheet]);
    expect(r).toMatchObject({ changed: 1, added: 1, problems: 2 });
    expect(r.next.project!.overrides).toMatchObject([
      { dataset: 'section.is', key: 'ISMC 125', values: { kgPerM: 13.7 } },
      { dataset: 'section.is', key: 'ISMC 999', values: { kgPerM: 99.9 } },
    ]);
    // Problems first, with their place in the sheet.
    expect(r.lines[0]!.note).toContain(`${String.fromCharCode(65 + kg)}${at + 3}: `);
    expect(r.lines[1]!.note).toContain('twice');
    expect(r.lines.find((l) => l.row === 'ISMC 125' && !l.problem)).toMatchObject({
      now: String(was),
      file: '13.7',
    });
  });

  it('a size Excel turned into a date is named, not guessed', () => {
    const [sheet] = out(fresh, { tableId: 'flange.texasflange:WN' }) as [ReadSheet];
    sheet.rows[rowAt(sheet, '6"')]![0] = { date: 46023 };
    const r = back([sheet]);
    expect(r).toMatchObject({ changed: 0, problems: 1 });
    expect(r.lines[0]!.note).toContain('date');
  });

  it('a unit in the head is used, and one that does not fit is refused', () => {
    const [sheet] = out(fresh, { tableId: 'flange.texasflange:WN' }) as [ReadSheet];
    const c = col(sheet, 'Class 150 (kg)');
    for (const r of sheet.rows.slice(5)) r[c] = null;
    sheet.rows[4]![c] = 'Class 150 (lb)';
    // 10 lb = 4.5359237 kg.
    sheet.rows[rowAt(sheet, '6"')]![c] = 10;
    const r = back([sheet]);
    expect(r.changed).toBe(1);
    expect(r.next.project!.overrides[0]!.values['massKg']).toBeCloseTo(4.5359237, 6);
    sheet.rows[4]![c] = 'Class 150 (mm)';
    expect(back([sheet])).toMatchObject({ changed: 0, problems: 1 });
  });

  it('a company saddle table filled in from the blank form', () => {
    const blank = tableOf('support:saddle').company!.start(fresh, 'project', 'blank', newId);
    const [sheet] = out(blank, { tableId: 'support:saddle' }) as [ReadSheet];
    const web = sheet.rows[4]!.findIndex((h) => String(h).includes('Web'));
    sheet.rows.splice(5, sheet.rows.length - 5);
    for (const [od, t] of [
      [1000, 8],
      [2000, 12],
      [3000, 16],
    ]) {
      const row: (number | null)[] = sheet.rows[4]!.map(() => null);
      row[0] = od!;
      row[web] = t!;
      sheet.rows.push(row);
    }
    const r = back([sheet]);
    expect(r).toMatchObject({ problems: 0, company: [{ name: 'Saddles', rows: 3 }] });
    // Three steps: from 0, from just over 1000, from just over 2000 mm; meant for vessels up to 3000 mm.
    const [own] = r.next.project!.sizes;
    expect(own).toMatchObject({ whole: true, upTo: 3000 });
    expect(own!.rows.map((x) => x.key)).toEqual([0, 1000.001, 2000.001]);
    expect(own!.rows.map((x) => Object.values(x.values))).toEqual([[8], [12], [16]]);
  });

  it('a general support sheet with one size changed stays general', () => {
    const [sheet] = out(fresh, { tableId: 'support:saddle' }) as [ReadSheet];
    const web = sheet.rows[4]!.findIndex((h) => String(h).includes('Web'));
    sheet.rows[6]![web] = 11;
    const r = back([sheet]);
    expect(r).toMatchObject({ changed: 1, company: [] });
    expect(r.next.project!.sizes).toMatchObject([{ whole: false }]);
  });

  it('a sheet of something else is named and left alone', () => {
    const r = back([
      {
        name: 'Nozzles',
        rows: [
          ['Mark', 'Size'],
          ['N1', 6],
        ],
      },
    ]);
    expect(r).toMatchObject({ found: 0, unknown: ['Nozzles'], lines: [] });
  });
});
