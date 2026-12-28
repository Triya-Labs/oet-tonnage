// The tables of the data book over the real datasets: what is shown, how a typed value is kept, put back and shared.
import { createDatasetResolver, pipeKgPerM, type EvaluationEnvironment, type Pack } from '@oet/tonnage-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { defaultSettings } from '../store/defaults';
import { bookChapters } from './catalog';
import { readValue, showValue } from './gridColumns';
import { EMPTY_LAYER, type BookData, type BookScope } from './layers';
import { changedCells, shareTable, type BookRow, type BookTable, type BookValue } from './table';

let env: EvaluationEnvironment;
let tables: Map<string, BookTable>;
let fresh: BookData;
let n = 0;
const newId = () => `0190a1b2-0000-7000-8000-${String(++n).padStart(12, '0')}`;

beforeAll(async () => {
  env = (await loadBaseEnvironment()).env;
  tables = new Map(bookChapters(env).flatMap((c) => c.tables.map((x) => [x.id, x])));
  fresh = { env, all: EMPTY_LAYER, project: EMPTY_LAYER };
});

const row = (id: string, data: BookData, scope: BookScope, rowId: string): BookRow =>
  tables
    .get(id)!
    .rows(data, scope)
    .find((r) => r.id === rowId)!;
const set = (
  id: string,
  data: BookData,
  scope: BookScope,
  rowId: string,
  column: string,
  v: BookValue,
): BookData => {
  const r = tables.get(id)!.set(data, scope, row(id, data, scope, rowId), column, v, newId);
  if (!r.ok) throw new Error(r.message);
  return r.data;
};
const WN = 'flange.texasflange:WN';

describe('contents', () => {
  it('has the chapters of the plan, every table with rows and unique row ids', () => {
    expect(bookChapters(env).map((c) => c.id)).toEqual([
      'flanges',
      'pipes',
      'tubes',
      'bolting',
      'sections',
      'materials',
      'supports',
      'attachments',
      'rates',
      'project',
      'cost',
      'stress',
      'rules',
    ]);
    for (const [id, table] of tables) {
      const rows = table.rows(fresh, 'project');
      // Tonnage has no prices of its own.
      if (table.prices) expect(rows, id).toEqual([]);
      else expect(rows.length, id).toBeGreaterThan(0);
      expect(new Set(rows.map((r) => r.id)).size, id).toBe(rows.length);
      expect(rows.flatMap(changedCells), id).toEqual([]);
    }
  });

  it('shows every value of the catalogues it covers', () => {
    // Grids and series lists split a dataset without losing a row.
    const cells = (prefix: string) =>
      [...tables]
        .filter(([id]) => id.startsWith(prefix))
        .flatMap(([, x]) => x.rows(fresh, 'all'))
        .reduce((sum, r) => sum + Object.values(r.cells).filter((v) => typeof v === 'number').length, 0);
    const size = (name: string) => env.datasets!.datasets.get(name)!.rows.size;
    for (const name of [
      'flange.texasflange',
      'flange.weldbend',
      'fitting.b169',
      'section.is',
      'section.is-hollow',
      'section.us',
    ])
      expect(cells(`${name}:`), name).toBe(size(name));
  });

  it('has bolting for large flanges of both series, and the sizes that were missing', () => {
    const has = (id: string, start: string) =>
      tables
        .get(id)!
        .rows(fresh, 'all')
        .some((r) => r.id.startsWith(start));
    expect(
      bookChapters(env)
        .find((c) => c.id === 'bolting')!
        .tables.map((x) => x.name),
    ).toEqual(['Up to 24 inch', '26 to 60 inch, Series A', '26 to 60 inch, Series B']);
    for (const id of ['bolting.b1647a', 'bolting.b1647b'])
      for (const size of ['26|150', '60|600']) expect(has(id, size), `${id} ${size}`).toBe(true);
    expect(has('section.is:ISMB', 'ISMB 250')).toBe(true);
    expect(has('section.is:ISMC', 'ISMC 100')).toBe(true);
    expect(has('section.is-hollow:Square hollow', 'SHS 100X100X5')).toBe(true);
    expect(has('pipe.b36', '60|STD')).toBe(true);
  });

  it('lists sizes in order and works out the weight per metre of a pipe in the kernel', () => {
    const sizes = tables
      .get(WN)!
      .rows(fresh, 'all')
      .map((r) => r.id);
    expect(sizes.slice(0, 4)).toEqual(['1/2', '3/4', '1', '1-1/4']);
    expect(sizes.at(-1)).toBe('60');
    const pipe = tables.get('pipe.b36')!;
    const r = row('pipe.b36', fresh, 'all', '6|40');
    // OD 168.275, wall 7.112 mm: 0.0246615·(168.275 − 7.112)·7.112 = 28.27 kg/m.
    const kg = pipe.columns.find((c) => c.of)!.of!(r.cells);
    expect(kg).toBeCloseTo(28.27, 1);
    expect(kg).toBe(pipeKgPerM(168.275, 7.112, 7850));
  });
});

describe('a changed value', () => {
  it('is kept for the project only, and shows the built-in one', () => {
    const was = row(WN, fresh, 'project', '6').cells['150'];
    const data = set(WN, fresh, 'project', '6', '150', 12.5);
    expect(data.all).toBe(EMPTY_LAYER);
    expect(data.project!.overrides).toMatchObject([
      { dataset: 'flange.texasflange', key: '6|150|WN', values: { massKg: 12.5 } },
    ]);
    const r = row(WN, data, 'project', '6');
    expect([r.cells['150'], r.builtin['150'], changedCells(r)]).toEqual([12.5, was, ['150']]);
    expect(changedCells(row(WN, data, 'all', '6'))).toEqual([]);
    // Same text as the kernel resolves.
    const kernel = createDatasetResolver(env.datasets!, [
      { layer: 'project', overrides: data.project!.overrides },
    ]);
    expect(kernel.flange('texasflange', 6, 150, 'WN')).toMatchObject({ ok: true, value: { kg: 12.5 } });
  });

  it('typing the built-in value, or emptying the cell, leaves nothing behind', () => {
    const was = row(WN, fresh, 'project', '6').cells['150']!;
    const data = set(WN, fresh, 'project', '6', '150', 12.5);
    expect(set(WN, data, 'project', '6', '150', was).project!.overrides).toEqual([]);
    expect(set(WN, data, 'project', '6', '150', null).project!.overrides).toEqual([]);
  });

  it('set for all projects reaches this one, which can still put the built-in value back for itself', () => {
    const was = row(WN, fresh, 'project', '6').cells['150'];
    const all = set(WN, fresh, 'all', '6', '150', 12.5);
    expect(all.project).toBe(EMPTY_LAYER);
    expect(row(WN, all, 'project', '6').cells['150']).toBe(12.5);
    const back = set(WN, all, 'project', '6', '150', null);
    expect(back.all).toBe(all.all);
    expect(back.project!.overrides).toMatchObject([{ values: { massKg: was } }]);
    expect(changedCells(row(WN, back, 'project', '6'))).toEqual([]);
    expect(row(WN, back, 'all', '6').cells['150']).toBe(12.5);
  });

  it('put all back clears the table and nothing else', () => {
    let data = set(WN, fresh, 'project', '6', '150', 12.5);
    data = set('flange.texasflange:SO', data, 'project', '6', '150', 9);
    data = tables.get(WN)!.reset(data, 'project');
    expect(data.project!.overrides.map((o) => o.key)).toEqual(['6|150|SO']);
  });
});

describe('rows of the user’s own', () => {
  const add = (id: string, data: BookData, scope: BookScope, cells: Record<string, BookValue>) =>
    tables.get(id)!.add!(data, scope, cells, newId);

  it('a section is added to its series, renamed and deleted', () => {
    const id = 'section.is:ISMC';
    const r = add(id, fresh, 'project', { designation: 'ismc 999', kgPerM: 99 });
    if (!r.ok) throw new Error(r.message);
    const last = tables.get(id)!.rows(r.data, 'project').at(-1)!;
    expect(last).toMatchObject({ id: 'ISMC 999', added: 'project', builtin: {}, cells: { kgPerM: 99 } });
    const renamed = set(id, r.data, 'project', 'ISMC 999', 'designation', 'ISMC 998');
    expect(tables.get(id)!.rows(renamed, 'project').at(-1)).toMatchObject({
      id: 'ISMC 998',
      cells: { kgPerM: 99 },
    });
    expect(
      tables.get(id)!.remove!(renamed, 'project', row(id, renamed, 'project', 'ISMC 998')).project,
    ).toEqual(EMPTY_LAYER);
  });

  it('says what is missing, and refuses a row that is there', () => {
    expect(add('pipe.b36', fresh, 'all', { nps: '6', schedule: '40' })).toMatchObject({
      ok: false,
      column: 'odMm',
    });
    expect(add('pipe.b36', fresh, 'all', { nps: '6', schedule: '40', odMm: 168, wallMm: 7 })).toMatchObject({
      ok: false,
      message: 'This row is already in the table',
    });
    expect(add(WN, fresh, 'all', { nps: '62' })).toMatchObject({
      ok: false,
      message: 'Type at least one weight',
    });
  });

  it('a new flange size takes one weight or several', () => {
    const r = add(WN, fresh, 'all', { nps: '62', '150': 900, '300': 1500 });
    if (!r.ok) throw new Error(r.message);
    expect(tables.get(WN)!.rows(r.data, 'project').at(-1)).toMatchObject({
      id: '62',
      added: 'all',
      cells: { nps: '62', '150': 900, '300': 1500 },
    });
  });

  it('an own grade needs no code name', () => {
    const r = add('materials:spec', fresh, 'project', {
      name: 'SB-575 N06059',
      familyId: 'cs',
      form: 'plate',
    });
    if (!r.ok) throw new Error(r.message);
    expect(r.data.project!.overrides).toMatchObject([
      {
        dataset: 'materials',
        key: 'own-sb-575-n06059',
        values: { kind: 'spec', name: 'SB-575 N06059', familyId: 'cs', form: 'plate' },
      },
    ]);
    expect(
      tables
        .get('materials:family')!
        .rows(r.data, 'project')
        .some((x) => x.added),
    ).toBe(false);
  });
});

describe('support sizes', () => {
  const id = 'support:saddle';
  const table = () => tables.get(id)!;

  it('a row is named by the largest vessel it serves', () => {
    const rows = table().rows(fresh, 'project');
    // Built-in rows start at 0, 762.001, …, 4040.001 mm: they serve up to 762, …, 4040, and larger.
    expect(rows.map((r) => r.cells['upTo'])).toEqual([
      762,
      1219.2,
      1828.8,
      2438.4,
      2895.6,
      3048,
      3657.6,
      4040,
      null,
    ]);
    expect(rows[0]!.cells['t_p']).toBe(6.35);
  });

  it('one changed size keeps the table general and only that size', () => {
    const data = set(id, fresh, 'project', '762.001', 't_p', 12);
    expect(data.project!.sizes).toMatchObject([
      { table: 'saddle_sizes', whole: false, rows: [{ key: 762.001, values: { t_p: 12 } }] },
    ]);
    expect(changedCells(row(id, data, 'project', '762.001'))).toEqual(['t_p']);
    expect(set(id, data, 'project', '762.001', 't_p', null).project!.sizes).toEqual([]);
    const limit = table().set(data, 'project', row(id, data, 'project', '762.001'), 'upTo', 800, newId);
    expect(limit.ok).toBe(false);
  });

  it('a company table: own steps, blank cells, a largest size', () => {
    let data = table().company!.start(fresh, 'all', 'blank', newId);
    expect(table().company!.state(data, 'all')).toBe('own');
    expect(table().company!.state(data, 'project')).toBe('all');
    // Keep one row, serve up to 1000, then add 2000.
    for (const r of table().rows(data, 'all').slice(1)) data = table().remove!(data, 'all', r);
    data = set(id, data, 'all', '762', 'upTo', 1000);
    data = set(id, data, 'all', '1000', 't_p', 8);
    const r = table().add!(data, 'all', { upTo: 2000, t_p: 12, w_s: 250 }, newId);
    if (!r.ok) throw new Error(r.message);
    expect(r.data.all.sizes).toMatchObject([
      {
        table: 'saddle_sizes',
        whole: true,
        upTo: 2000,
        rows: [
          { key: 0, values: { t_p: 8 } },
          { key: 1000.001, values: { t_p: 12, w_s: 250 } },
        ],
      },
    ]);
    // The project changes one size of the company table for itself.
    const own = set(id, r.data, 'project', '1000.001', 't_p', 14);
    expect(row(id, own, 'project', '1000.001')).toMatchObject({ cells: { t_p: 14 }, builtin: { t_p: 12 } });
    expect(table().company!.state(table().reset(r.data, 'all'), 'all')).toBe('general');
  });

  it('two rows cannot go up to the same size', () => {
    const data = table().company!.start(fresh, 'project', 'copy', newId);
    expect(table().set(data, 'project', row(id, data, 'project', '762'), 'upTo', 1219.2, newId).ok).toBe(
      false,
    );
  });

  it('picking a steel section for a leg takes its pipe size away', () => {
    const rows = tables.get('support:leg')!.rows(fresh, 'project');
    const pipe = rows.find((r) => Number(r.cells['NPS_leg']) > 0) ?? rows[0]!;
    const data = set('support:leg', fresh, 'project', pipe.id, 'section', 'ISMB 200');
    expect(row('support:leg', data, 'project', pipe.id).cells).toMatchObject({
      section: 'ISMB 200',
      NPS_leg: 0,
    });
  });
});

describe('a company standard file of the project', () => {
  const standard = (table: string, rows: Pack['tables'][number]['rows'], upTo?: number): Pack => ({
    id: 'acme',
    name: 'ACME standard',
    version: '1.0.0',
    parts: [],
    tables: [{ name: table, keyInput: 'D', mode: 'step', rows, ...(upTo && { upTo }) }],
    attribution: 'Made for this test.',
  });
  it('its sizes stand where the general ones do, in this project only', () => {
    const t = tables.get('support:saddle')!;
    const d: BookData = {
      ...fresh,
      standards: [
        standard('saddle_sizes', [
          { key: 0, values: { t_p: 9 } },
          { key: 1500, values: { t_p: 14 } },
        ]),
      ],
    };
    expect(t.company!.standard(d, 'project')).toBe('ACME standard');
    expect(t.rows(d, 'project').map((r) => [r.cells['upTo'], r.cells['t_p']])).toEqual([
      [1499.999, 9],
      [null, 14],
    ]);
    expect(t.company!.standard(d, 'all')).toBeUndefined();
    expect(t.rows(d, 'all')).toEqual(t.rows(fresh, 'all'));
    // A single changed size is laid over it; an own table starts from it and takes its place.
    const changed = set('support:saddle', d, 'project', '1500', 't_p', 16);
    expect(row('support:saddle', changed, 'project', '1500')).toMatchObject({
      cells: { t_p: 16 },
      builtin: { t_p: 14 },
    });
    const own = t.company!.start(changed, 'project', 'copy', newId);
    expect(t.company!.state(own, 'project')).toBe('own');
    expect(t.rows(own, 'project').map((r) => r.cells['t_p'])).toEqual([9, 16]);
  });
});

describe('using the changes of this project in all projects', () => {
  it('moves changed values and added rows', () => {
    let data = set(WN, fresh, 'project', '6', '150', 12.5);
    const r = tables.get(WN)!.add!(data, 'project', { nps: '62', '150': 900 }, newId);
    if (!r.ok) throw new Error(r.message);
    data = shareTable(tables.get(WN)!, r.data, newId);
    expect(data.project).toEqual(EMPTY_LAYER);
    expect(row(WN, data, 'project', '6').cells['150']).toBe(12.5);
    expect(row(WN, data, 'project', '62')).toMatchObject({ added: 'all', cells: { '150': 900 } });
  });

  it('moves support sizes, single ones into a company table that is there', () => {
    const id = 'support:saddle';
    const table = tables.get(id)!;
    const one = shareTable(table, set(id, fresh, 'project', '762.001', 't_p', 12), newId);
    expect([one.project!.sizes, row(id, one, 'all', '762.001').cells['t_p']]).toEqual([[], 12]);
    let data = table.company!.start(fresh, 'all', 'copy', newId);
    data = shareTable(table, set(id, data, 'project', '762.001', 't_p', 13), newId);
    expect(data.all.sizes).toHaveLength(1);
    expect(row(id, data, 'all', '1219.2').cells['t_p']).toBe(13);
  });
});

describe('reading and showing values', () => {
  const col = (id: string, c: string) => tables.get(id)!.columns.find((x) => x.id === c)!;

  it('a shown value reads back as the same one in both unit systems', () => {
    for (const units of ['metric', 'imperial'] as const)
      for (const id of [WN, 'pipe.b36', 'support:saddle', 'preset.packing', 'section.us:W'])
        for (const r of tables.get(id)!.rows(fresh, 'all').slice(0, 40))
          for (const c of tables.get(id)!.columns.filter((x) => !x.of)) {
            const v = r.cells[c.id] ?? null;
            const back = readValue(c, showValue(c, v, units), units);
            if (!back.ok) throw new Error(`${id} ${r.id} ${c.id}: ${back.message}`);
            if (typeof v === 'number' && typeof back.value === 'number')
              expect(Math.abs(back.value - v)).toBeLessThanOrEqual(5e-6 * Math.abs(v));
            else expect(String(back.value)).toBe(String(v));
          }
  });

  it('reads sizes and units as an engineer types them', () => {
    expect(readValue(col(WN, 'nps'), 'DN 150', 'metric')).toEqual({ ok: true, value: '6' });
    expect(readValue(col(WN, 'nps'), '1 1/2"', 'metric')).toEqual({ ok: true, value: '1-1/2' });
    expect(readValue(col(WN, '150'), '10 lb', 'imperial')).toMatchObject({
      value: expect.closeTo(4.5359237, 9),
    });
    expect(readValue(col(WN, '150'), '-3', 'metric').ok).toBe(false);
    expect(readValue(col('support:saddle', 'n_ribs'), '2.5', 'metric').ok).toBe(false);
  });
});

describe('project rules (ADR-0127)', () => {
  const settings = defaultSettings();
  const start = (): BookData => ({
    ...fresh,
    project: {
      ...EMPTY_LAYER,
      rules: { projectionTable: settings.projectionTable, allowanceMatrix: settings.allowanceMatrix },
    },
  });
  const add = (id: string, data: BookData, scope: BookScope, cells: Record<string, BookValue>) =>
    tables.get(id)!.add!(data, scope, cells, newId);
  const ok = (r: ReturnType<typeof add>): BookData => {
    if (!r.ok) throw new Error(r.message);
    return r.data;
  };

  it('nozzle projection: a new size step goes in its place, a value can be put back', () => {
    const id = 'rules.projection';
    let d = set(id, start(), 'project', '12', 'projection', 180);
    d = ok(add(id, d, 'project', { upTo: '4', projection: 150 }));
    expect(d.project!.rules!.projectionTable).toEqual([
      { maxNps: 4, projectionMm: 150 },
      { maxNps: 12, projectionMm: 180 },
      { maxNps: 60, projectionMm: 250 },
    ]);
    expect(d.all).toBe(fresh.all);
    expect(add(id, d, 'project', { upTo: '12', projection: 100 })).toMatchObject({
      ok: false,
      column: 'upTo',
    });
    d = set(id, d, 'project', '12', 'projection', null);
    d = tables.get(id)!.remove!(d, 'project', row(id, d, 'project', '4'));
    expect(d.project!.rules!.projectionTable).toEqual(settings.projectionTable);
  });

  it('allowances are percentages on the screen and fractions in the project', () => {
    const id = 'rules.allowance';
    // Built in (PRD §7): pressure parts, preliminary 5 %.
    const was = settings.allowanceMatrix.pressure.preliminary;
    expect(row(id, start(), 'project', 'pressure').cells['preliminary']).toBe(was * 100);
    const d = set(id, start(), 'project', 'pressure', 'preliminary', 7.5);
    expect(d.project!.rules!.allowanceMatrix!.pressure.preliminary).toBe(0.075);
    expect(d.project!.rules!.allowanceMatrix!.nozzle).toEqual(settings.allowanceMatrix.nozzle);
    expect(changedCells(row(id, d, 'project', 'pressure'))).toEqual(['preliminary']);
    expect(() => set(id, d, 'project', 'pressure', 'preliminary', 120)).toThrow(/100/);
    expect(
      set(id, d, 'project', 'pressure', 'preliminary', 0).project!.rules!.allowanceMatrix!.pressure,
    ).toMatchObject({ preliminary: 0 });
  });

  it('values for new projects: only what differs is kept, and a project goes back to them', () => {
    const id = 'rules.projection';
    const all = set(id, start(), 'all', '60', 'projection', 300);
    expect(all.all.rules).toEqual({
      projectionTable: [
        { maxNps: 12, projectionMm: 200 },
        { maxNps: 60, projectionMm: 300 },
      ],
    });
    // The open project keeps its own 250 until it is put back.
    expect(row(id, all, 'project', '60').cells['projection']).toBe(250);
    expect(row(id, set(id, all, 'project', '60', 'projection', null), 'project', '60').cells).toMatchObject({
      projection: 300,
    });
    expect(set(id, all, 'all', '60', 'projection', null).all.rules).toEqual({});
    const shared = shareTable(tables.get(id)!, set(id, start(), 'project', '12', 'projection', 180), newId);
    expect(shared.all.rules!.projectionTable![0]).toEqual({ maxNps: 12, projectionMm: 180 });
    expect(shared.project!.rules!.projectionTable![0]).toEqual({ maxNps: 12, projectionMm: 180 });
  });

  it('cost rates: the first row asks for the currency, the others share it', () => {
    const id = 'rates.material';
    const plate = { familyId: 'cs', form: 'plate', specId: null, ratePerKg: 95, currency: null };
    expect(add(id, start(), 'project', plate)).toMatchObject({ ok: false, column: 'currency' });
    let d = ok(add(id, start(), 'project', { ...plate, currency: 'INR' }));
    d = ok(add(id, d, 'project', { ...plate, form: 'pipe', ratePerKg: 140 }));
    expect(add(id, d, 'project', plate)).toMatchObject({ ok: false });
    expect(d.project!.rules!.rateCard).toEqual({
      currency: 'INR',
      material: [
        { familyId: 'cs', form: 'plate', ratePerKg: 95 },
        { familyId: 'cs', form: 'pipe', ratePerKg: 140 },
      ],
      fabrication: [],
      extras: [],
    });
    d = ok(
      add('rates.extras', d, 'project', {
        label: 'Overheads',
        kind: 'percent',
        value: 12.5,
        scope: 'project',
        currency: null,
      }),
    );
    expect(d.project!.rules!.rateCard!.extras[0]).toMatchObject({ kind: 'percent', value: 0.125 });
    // Without its last row the card is gone, so no empty cost column stays behind.
    d = tables.get('rates.extras')!.reset(d, 'project');
    expect(d.project!.rules!.rateCard!.material).toHaveLength(2);
    const [plates, pipes] = tables.get(id)!.rows(d, 'project');
    const one = tables.get(id)!.remove!(d, 'project', plates!);
    expect(one.project!.rules!.rateCard!.material).toHaveLength(1);
    expect(tables.get(id)!.remove!(one, 'project', pipes!).project!.rules).not.toHaveProperty('rateCard');
    // Rates that new projects start with are not shown in a project that has none.
    const starting = ok(add(id, start(), 'all', { ...plate, currency: 'INR' }));
    expect(tables.get(id)!.rows(starting, 'all')).toHaveLength(1);
    expect(tables.get(id)!.rows(starting, 'project')).toEqual([]);
    d = tables.get(id)!.reset(d, 'project');
    expect(d.project!.rules).not.toHaveProperty('rateCard');
  });
});

describe('attachment sizes', () => {
  const BRACKET = 'attach.pipe-support-std';
  it('list only what changes a weight, under the names of the items', () => {
    const singles = tables.get('attach.detail-std')!.rows(fresh, 'project');
    expect(singles.map((r) => r.cells)).toContainEqual({
      item: 'Manhole hinge',
      dimension: 'Handle dia',
      valueMm: 15.875,
    });
    // Rings: 6 plain ones to 4 in, 12 deeper ones above; no thickness twice.
    const rings = tables.get('attach.insulation-ring-std')!.rows(fresh, 'project');
    expect(rings).toHaveLength(18);
    expect(new Set(rings.map((r) => r.cells['insulationMm'])).size).toBe(18);
  });

  it('take a company size the table lacks, which the calculation then reads', () => {
    const table = tables.get(BRACKET)!;
    const typed = { form: '3', nps: '20', armMm: 450, section: null, massKg: 95, spanAM: 12 };
    const added = table.add!(fresh, 'project', typed, newId);
    if (!added.ok) throw new Error(added.message);
    const mine = table.rows(added.data, 'project').at(-1)!;
    expect(mine).toMatchObject({ added: 'project', cells: { ...typed } });
    const resolver = createDatasetResolver(env.datasets!, [
      { layer: 'project', overrides: added.data.project!.overrides },
    ]);
    expect(resolver.rows(BRACKET).find((r) => r.values['nps'] === '20')?.values).toMatchObject({
      form: '3',
      armMm: 450,
      massKg: 95,
    });
    // The same bracket twice is refused; without a weight, a size is missing.
    expect(table.add!(added.data, 'project', typed, newId)).toMatchObject({ ok: false });
    expect(table.add!(fresh, 'project', { ...typed, armMm: null }, newId)).toMatchObject({
      ok: false,
      column: 'armMm',
    });
  });
});
