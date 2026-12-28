// The equipment list (ADR-0140): a pasted register becomes equipment with every size right, a cell changes only what it
// names, and a row whose size comes later is built when it does.
import { EquipmentSchema, evaluateProject, type Equipment, type ProjectDoc } from '@oet/tonnage-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { quickStartDefaultsFromEnv } from '../builders/quickstart';
import { formatCell, parseCell } from '../components/table/columns';
import { applyPaste, guessMapping } from '../components/table/paste';
import { parseTsv } from '../components/table/tsv';
import { loadBaseEnvironment } from '../datasets/environment';
import { specChoices } from '../library/available';
import { createProject } from '../store/defaults';
import { contextFor, settleProject } from '../store/preliminary';
import type { TableChecks } from '../store/checks';
import { listChecks } from './checks';
import { listColumns } from './columns';
import {
  applyRow,
  canEdit,
  copyEquipment,
  isUnsized,
  lengthOf,
  valuesOf,
  type ListContext,
  type ListRow,
  type Values,
} from './model';
import { joinUnitRow, MPA_PER } from './read';
import { TWENTY, twentyText } from './twenty';

const { env } = await loadBaseEnvironment();
let n = 0;
const newId = () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
let doc: ProjectDoc;
let ctx: ListContext;
beforeEach(() => {
  n = 0;
  doc = createProject({ newId, now: '2026-01-01T00:00:00Z', name: 'P' });
  ctx = {
    doc,
    evaluation: contextFor(doc, env),
    specs: specChoices(env, doc.scoped),
    newId,
    partVersion: quickStartDefaultsFromEnv(env).partVersion,
  };
});

const columnsFor = (context = ctx) =>
  listColumns({
    ...context,
    pressureUnit: 'kgcm2',
    resultOf: () => null,
    checksOf: () => [],
    open: () => {},
  });

/** The project with the thicknesses filled, as the store keeps it after an edit. */
const settled = (equipment: Equipment[], before: ProjectDoc = doc) =>
  settleProject(before, { ...before, equipment }, env);

function paste(text: string) {
  const columns = columnsFor().paste;
  const grid = joinUnitRow(parseTsv(text));
  const mapping = guessMapping(columns, grid);
  const result = applyPaste<ListRow>({
    columns,
    rows: [],
    getRowId: (r) => r.id,
    createRow: () => ({ id: newId(), equipment: undefined, edits: {} }),
    grid,
    mapping,
    mode: 'append',
    startRow: 0,
  });
  return { mapping, ...result, project: settled(result.rows.map((r) => applyRow(r, ctx))) };
}

const make = (edits: Partial<Values>): Equipment =>
  settled([applyRow({ id: newId(), equipment: undefined, edits: { tag: 'V-1', ...edits } }, ctx)])
    .equipment[0]!;

/** One typed cell, the way the page commits it. */
function type(e: Equipment, edits: Partial<Values>): Equipment {
  const before = { ...doc, equipment: [e] };
  return settled([applyRow({ id: e.id, equipment: e, edits }, { ...ctx, doc: before })], before)
    .equipment[0]!;
}
const stack = (e: Equipment) => ('elements' in e.body ? e.body.elements : []);

describe('pasting a register of 20 items', () => {
  it('finds every column by its heading and reads every cell', () => {
    const r = paste(twentyText());
    expect(r.mapping).toEqual({
      hasHeader: true,
      targets: [
        'tag',
        'service',
        'kind',
        'material',
        'diameter',
        'length',
        'pressure',
        'temperature',
        'corrosion',
        'qty',
        'datasheet',
      ],
    });
    expect(r.problems).toEqual([]);
    expect(r.project.equipment).toHaveLength(20);
  });

  it('gives every item its size, conditions and a weight the schema accepts', () => {
    const { project } = paste(twentyText());
    const result = evaluateProject(project, env);
    // Nothing in the list stops an item from being weighed, a floating-head exchanger included (ADR-0142).
    const stopped = result.equipment.flatMap((e, i) =>
      e.result.diagnostics
        .filter((d) => d.severity === 'error')
        .map((d) => `${project.equipment[i]!.tag}: ${d.message}`),
    );
    expect(stopped).toEqual([]);
    project.equipment.forEach((e, i) => {
      const [cells, diameter, length, kgcm2, temperature] = TWENTY[i]!;
      const v = valuesOf(e);
      expect(EquipmentSchema.safeParse(e).success, e.tag).toBe(true);
      expect([v.tag, v.service, v.diameter], e.tag).toEqual([cells[0], cells[1], diameter]);
      expect(v.length, e.tag).toBeCloseTo(length, 6);
      expect(v.pressure! / MPA_PER.kgcm2, e.tag).toBeCloseTo(kgcm2, 4);
      expect(v.temperature, e.tag).toBe(temperature);
      expect(v.corrosion, e.tag).toBe(Number(cells[8]));
      expect(v.qty, e.tag).toBe(Number(cells[9]));
      expect(v.datasheet, e.tag).toBe(cells[10] === '' ? null : Number(cells[10]) * 1000);
      expect(result.equipment[i]!.result.weights.fabrication!.total, e.tag).toBeGreaterThan(500);
      if (stack(e).length > 0)
        expect(
          stack(e).every((x) => x.thickness > 0),
          e.tag,
        ).toBe(true);
    });
  });

  it('puts each type in its group, with the support it stands on', () => {
    const { project } = paste(twentyText());
    const by = (tag: string) => project.equipment.find((e) => e.tag === tag)!;
    const group = (tag: string) => project.subCategories.find((g) => g.id === by(tag).subCategoryId)!.name;
    expect(['V-101', 'C-201', 'E-402', 'T-501'].map(group)).toEqual([
      'Vessels',
      'Columns',
      'Exchangers',
      'Tanks',
    ]);
    expect(by('V-101').supports[0]!.part.partId).toBe('builtin.saddle-set');
    expect(by('V-105').supports[0]!.part.partId).toBe('builtin.leg-set');
    expect(stack(by('C-201'))[0]!.type).toBe('skirt');
    expect(by('V-101').design).toMatchObject({ vacuum: true });
    expect(by('E-401').design!.tubePressureMPa! / MPA_PER.kgcm2).toBeCloseTo(15, 4);
    expect(by('E-401').body).toMatchObject({ tema: { front: 'A', shell: 'E', rear: 'S' } });
  });

  it('does not put a weight or a pressure in a column it was not said to be', () => {
    const columns = columnsFor().paste;
    const { targets } = guessMapping(columns, [
      [
        'Tag No.',
        'Operating Pressure',
        'Des. Press. (barg)',
        'MDMT',
        'Max. Design Temp',
        'Hydrotest weight',
        'Vendor Wt. (kg)',
        'Tan-Tan length',
      ],
    ]);
    expect(targets).toEqual(['tag', null, 'pressure', null, 'temperature', null, 'bid', 'length']);
  });

  it('reads one size column and metres', () => {
    const r = paste('Tag\tType\tSize (ID x T/T)\nV-9\tVertical\t2400 x 7200');
    expect(valuesOf(r.project.equipment[0]!)).toMatchObject({ diameter: 2400, length: 7200 });
    const m = paste('Tag\tType\tID (m)\tHeight (m)\nT-9\tTank\t12.5\t10');
    expect(valuesOf(m.project.equipment[0]!)).toMatchObject({ diameter: 12500 });
    expect(lengthOf(m.project.equipment[0]!)).toBeCloseTo(10000, 6);
  });

  it('keeps an item whose cell is not understood and says which cell', () => {
    const r = paste('Tag\tType\tMOC\tID\nV-9\tVertical\tKryptonite\t1200');
    expect(r.problems).toMatchObject([{ columnId: 'material', text: 'Kryptonite' }]);
    expect(r.project.equipment).toHaveLength(1);
  });
});

describe('typing in the list', () => {
  it('builds the vessel when its size becomes known, and keeps what was typed before', () => {
    const open = make({ kind: 'vessel-vertical', shell: 14, service: 'Drum' });
    expect(isUnsized(open)).toBe(true);
    expect(listChecks(open, null, [])).toEqual(['Fill in the diameter and length']);
    const e = type(type(open, { diameter: 2000 }), { length: 6000 });
    expect(e.id).toBe(open.id);
    expect(valuesOf(e)).toMatchObject({ diameter: 2000, length: 6000, shell: 14, service: 'Drum' });
    expect(stack(e).map((x) => x.type)).toEqual(['skirt', 'head-ellip', 'shell', 'head-ellip']);
  });

  it('works out a thickness again when the pressure or the diameter changes, but not a typed one', () => {
    const e = make({
      kind: 'vessel-horizontal',
      diameter: 2000,
      length: 6000,
      pressure: 1,
      temperature: 100,
    });
    const first = valuesOf(e).shell!;
    expect(valuesOf(type(e, { pressure: 2 })).shell).toBeGreaterThan(first);
    expect(valuesOf(type(e, { diameter: 3000 })).shell).toBeGreaterThan(first);
    const typed = type(e, { shell: 25 });
    expect(valuesOf(type(typed, { pressure: 2 })).shell).toBe(25);
    // Clearing the cell hands it back.
    expect(valuesOf(type(typed, { shell: null })).shell).toBe(first);
  });

  it('changes the diameter of every part of the stack and leaves the length', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 2000, length: 9000 });
    const wide = type(e, { diameter: 2200 });
    expect(
      new Set(
        stack(wide)
          .filter((x) => x.type !== 'skirt')
          .map((x) => x.diameter),
      ),
    ).toEqual(new Set([2200]));
    expect(lengthOf(wide)).toBe(9000);
    expect(lengthOf(type(wide, { length: 12000 }))).toBe(12000);
  });

  it('builds another type while nothing was added to the item', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 1000, length: 6096, qty: 3, datasheet: 4000 });
    const x = type(e, { kind: 'exchanger/BEM' });
    expect(x).toMatchObject({ type: 'exchanger', qty: 3, statedWeights: { datasheetKg: 4000 } });
    expect(valuesOf(x)).toMatchObject({ diameter: 1000, length: 6096 });
    const nozzled = { ...e, nozzles: [{ id: newId() } as Equipment['nozzles'][number]] };
    expect(canEdit({ id: e.id, equipment: nozzled, edits: {} }, 'kind', doc)).toBe(false);
  });

  it('does not offer one diameter for a stack that has two', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 2000, length: 9000 });
    const two = {
      ...e,
      body: { ...e.body, elements: stack(e).map((x, i) => (i === 1 ? { ...x, diameter: 1500 } : x)) },
    } as Equipment;
    const row = { id: e.id, equipment: two, edits: {} };
    expect([canEdit(row, 'diameter', doc), canEdit(row, 'length', doc)]).toEqual([false, true]);
  });

  it('changes the main material with what follows it', () => {
    const e = make({ kind: 'vessel-horizontal', diameter: 1200, length: 3600 });
    const steel = ctx.specs.find((s) => s.form === 'plate' && /316/.test(s.name))!.id;
    expect(type(e, { material: steel }).formDefaultsOverride).toMatchObject({ plate: steel });
  });
});

describe('copying an item', () => {
  it('takes a free tag, ids of its own and none of the weights others stated', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 1200, length: 3000, datasheet: 1900, pds: 'PDS-1' });
    const c = copyEquipment(e, ['V-1', 'V-1 (2)'], newId);
    expect(c.tag).toBe('V-1 (3)');
    expect([c.statedWeights, c.pdsRef]).toEqual([undefined, undefined]);
    const ids = (x: Equipment) => [x.id, ...stack(x).map((s) => s.id), ...x.supports.map((s) => s.id)];
    expect(ids(c).some((id) => ids(e).includes(id))).toBe(false);
    expect(c.subCategoryId).toBe(e.subCategoryId);
    expect(EquipmentSchema.safeParse(c).success).toBe(true);
  });
});

describe('what the cells say', () => {
  const cellOf = (e: Equipment, id: string, view: 'sizes' | 'weights' = 'sizes') => {
    const project = { ...doc, equipment: [e] };
    const result = evaluateProject(project, env).equipment[0]!.result;
    const all = listColumns({
      ...ctx,
      doc: project,
      pressureUnit: 'bar',
      resultOf: () => result,
      checksOf: (x) => listChecks(x, result, []),
      open: () => {},
    });
    const column = all[view].find((c) => c.id === id)!;
    const row = { id: e.id, equipment: e, edits: {} };
    return { column, row, text: formatCell(column, row) };
  };

  it('marks a preliminary thickness and explains it; a typed one is coloured', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 1500, length: 4500, pressure: 1, temperature: 150 });
    const auto = cellOf(e, 'shell');
    expect(auto.column.mark!(auto.row)).toEqual({ sign: '*', label: 'preliminary' });
    expect(auto.column.basis!(auto.row)).toBeTruthy();
    expect(auto.column.own!(auto.row)).toBeUndefined();
    const typed = cellOf(type(e, { shell: 20 }), 'shell');
    expect(typed.column.mark!(typed.row)).toBeUndefined();
    expect(typed.column.own!(typed.row)).toEqual({});
  });

  it('writes a pressure back the way it is read', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 1500, length: 4500 });
    const { column, row } = cellOf(e, 'pressure');
    for (const text of ['3.5', '3.5 / FV', 'ATM / FV', 'ATM']) {
      const parsed = parseCell(column, text, row);
      expect(parsed.ok && column.format!(parsed.value, row), text).toBe(text);
    }
  });

  it('compares the datasheet weight with ours in percent, and only when the item has a size', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 1500, length: 4500, pressure: 1, temperature: 150 });
    const ours = evaluateProject({ ...doc, equipment: [e] }, env).equipment[0]!.result.weights.fabrication!
      .total;
    // 25 % above ours by construction.
    const compared = type(e, { datasheet: ours * 1.25 });
    expect(cellOf(compared, 'datasheet-difference', 'weights').text).toBe('+25');
    const open = make({ kind: 'vessel-vertical', diameter: 1500, datasheet: 4000 });
    expect(cellOf(open, 'datasheet-difference', 'weights').text).toBe('—');
    expect(cellOf(open, 'fabricated').text).toBe('—');
  });

  it('says first what the engineer has to fill in', () => {
    const e = make({ kind: 'vessel-vertical', diameter: 1500, length: 4500, datasheet: 90000 });
    const messages = listChecks(e, evaluateProject({ ...doc, equipment: [e] }, env).equipment[0]!.result, []);
    expect(messages[0]).toBe('Fill in the pressure and temperature, or the thickness');
    const unread: TableChecks = {
      equipmentId: e.id,
      tab: 'elements',
      data: [],
      cells: [],
      unread: [{ rowId: e.id, columnId: 'material', column: 'Material', text: 'Kryptonite' }],
    };
    expect(listChecks(e, null, [unread])[1]).toContain('Kryptonite');
  });
});
