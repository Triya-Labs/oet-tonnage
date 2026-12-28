// The one list of checks (ADR-0120): kernel diagnostics placed on their tab and row, table errors, unread pasted
// cells, and what is not entered yet.
import { CATALOGUE, type Diagnostic, type Equipment, type EquipmentResult } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { tabData, type TableChecks } from '../store/checks';
import { countChecks, diagnosticPlace, equipmentChecks } from './checks';

// Every usual item said to be not needed, so that the other lines stand alone.
const SETTLED = Object.fromEntries(CATALOGUE.map((i) => [i.key, 'not-needed'] as const));

const eq = (over: Partial<Equipment> = {}): Equipment =>
  ({
    id: 'eq-1',
    type: 'vessel-vertical',
    body: {
      kind: 'vessel',
      orientation: 'vertical',
      elements: [
        { id: 'el-1', type: 'head-ellip' },
        { id: 'el-2', type: 'shell' },
      ],
    },
    nozzles: [{ id: 'nz-1' }, { id: 'nz-2' }],
    supports: [{ id: 'su-1', part: { partId: 'p', partVersion: '1.0.0', qty: 1 } }],
    internals: [],
    piping: [],
    platforms: [],
    insulation: [],
    lining: [],
    attachments: [],
    liquids: [],
    itemMarks: SETTLED,
    ...over,
  }) as unknown as Equipment;
const result = (...diagnostics: Partial<Diagnostic>[]) => ({ diagnostics }) as unknown as EquipmentResult;
const table = (e: Equipment, over: Partial<TableChecks>): TableChecks => ({
  equipmentId: e.id,
  tab: 'nozzles',
  data: tabData(e, over.tab ?? 'nozzles'),
  cells: [],
  unread: [],
  ...over,
});

describe('diagnosticPlace', () => {
  const at = (path?: string, sourceId?: string, e = eq()) =>
    diagnosticPlace({ severity: 'error', code: 'x', message: 'm', path, sourceId } as Diagnostic, e);

  it('takes the tab and the row from the path', () => {
    expect(at('nozzles.1.nps')).toEqual({ tab: 'nozzles', row: 2, rowId: 'nz-2' });
    expect(at('supports.0.part.partVersion')).toEqual({ tab: 'supports', row: 1, rowId: 'su-1' });
    expect(at('body.elements.1.thickness')).toEqual({ tab: 'elements', row: 2, rowId: 'el-2' });
    expect(at('lining.0')).toEqual({ tab: 'insulation' });
    expect(at('formDefaultsOverride.forging')).toEqual({ tab: 'settings' });
    expect(at('body.sphere.bracing')).toEqual({ tab: 'supports' });
  });

  it('falls back to the item named, then to the body tab', () => {
    expect(at(undefined, 'nz-1')).toEqual({ tab: 'nozzles', row: 1, rowId: 'nz-1' });
    expect(at(undefined, 'nz-2:nozzle:neck')).toEqual({ tab: 'nozzles', row: 2, rowId: 'nz-2' });
    expect(at(undefined, 'el-2:shell')).toEqual({ tab: 'elements', row: 2, rowId: 'el-2' });
    expect(at()).toEqual({ tab: 'elements' });
    const tank = eq({ body: { kind: 'tank' } } as unknown as Partial<Equipment>);
    expect(at('body.roof.rafters', undefined, tank)).toEqual({ tab: 'tank' });
  });
});

describe('equipmentChecks', () => {
  it('lists kernel errors before warnings, leaves infos out and shows a repeated one once', () => {
    const e = eq();
    const r = result(
      { severity: 'warning', message: 'W', path: 'nozzles.0' },
      { severity: 'error', message: 'E', path: 'supports.0' },
      { severity: 'error', message: 'E', path: 'supports.0.part' },
      { severity: 'info', message: 'I' },
    );
    const checks = equipmentChecks(e, r, [], 'elements');
    expect(checks.map((c) => [c.level, c.tab, c.message])).toEqual([
      ['error', 'supports', 'E'],
      ['warning', 'nozzles', 'W'],
    ]);
    expect(countChecks(checks)).toEqual({ error: 1, warning: 1, open: 0 });
  });

  it('adds what a table refuses, without repeating the kernel message shown on the cell', () => {
    const e = eq();
    const cells = [
      { rowId: 'nz-1', row: 1, columnId: 'nps', column: 'NPS', message: 'the same in other words' },
      { rowId: 'nz-2', row: 2, columnId: 'mark', column: 'Mark', message: 'Mark is used twice.' },
    ];
    const r = result({ severity: 'error', message: 'from the kernel', path: 'nozzles.0.nps' });
    const checks = equipmentChecks(e, r, [table(e, { cells })], 'supports');
    expect(checks.map((c) => c.message)).toEqual(['from the kernel', 'Mark: Mark is used twice.']);
    // The rows changed while the tab was closed: its old report no longer counts, the open tab's always does.
    const changed = { ...e, nozzles: [...e.nozzles] };
    const old = [table(e, { cells })];
    expect(equipmentChecks(changed, null, old, 'supports')).toEqual([]);
    expect(equipmentChecks(changed, null, old, 'nozzles')).toHaveLength(2);
  });

  it('keeps a pasted cell that was not understood until its row goes', () => {
    const e = eq();
    const unread = [{ rowId: 'nz-2', columnId: 'schedule', column: 'Schedule', text: 'heavy' }];
    const [c] = equipmentChecks(e, null, [table(e, { unread })], 'supports');
    expect(c).toMatchObject({
      level: 'warning',
      tab: 'nozzles',
      message: 'Schedule: the pasted "heavy" was not understood, so the cell shows another value.',
      accept: { rowId: 'nz-2', columnId: 'schedule' },
    });
    const without = { ...e, nozzles: [e.nozzles[0]!] };
    expect(equipmentChecks(without, null, [table(e, { unread })], 'supports')).toEqual([]);
  });

  it('counts missing nozzles and supports apart; a skirt is a support', () => {
    const bare = eq({ nozzles: [], supports: [] });
    expect(equipmentChecks(bare, null, [], 'elements').map((c) => [c.level, c.tab])).toEqual([
      ['open', 'nozzles'],
      ['open', 'supports'],
    ]);
    const skirted = eq({
      supports: [],
      body: { kind: 'vessel', orientation: 'vertical', elements: [{ id: 's', type: 'skirt' }] },
    } as unknown as Partial<Equipment>);
    expect(equipmentChecks(skirted, null, [], 'elements')).toEqual([]);
    const lump = eq({ nozzles: [], supports: [], body: { kind: 'custom' } } as unknown as Partial<Equipment>);
    expect(equipmentChecks(lump, null, [], 'custom')).toEqual([]);
  });

  it('says in one line which usual items are not settled, and opens the list on them', () => {
    const checks = equipmentChecks(eq({ itemMarks: undefined } as Partial<Equipment>), null, [], 'elements');
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ level: 'open', catalogue: true });
    expect(checks[0]!.message).toMatch(/^Usual items not settled: .+; .+; .+ and \d+ more\.$/);
    expect(countChecks(checks).open).toBe(1);
  });
});
