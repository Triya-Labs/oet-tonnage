// Part authoring model (PRD §12.6, ADR-0050): the draft is a kernel `Part`; these helpers edit it and map the
// kernel's compile issues onto cells. No weight is computed here.
import { BINDINGS, compilePart, type Part, type PartPrimitive } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell } from '../components/table/columns';
import {
  bumpPatch,
  formatParams,
  inputColumns,
  issuesByCell,
  newPart,
  newPrimitive,
  nextPrimitiveId,
  parseParams,
  primitiveColumns,
  renameInput,
  uniqueId,
  usedBindings,
  withKind,
  withParamsText,
  type PrimitiveRow,
} from './authoring';

const SADDLE: Part = {
  id: 'custom.saddle',
  name: 'Saddle',
  version: '1.0.0',
  scope: 'project',
  inputs: [
    { name: 'D', unit: 'mm', default: 2000, binding: 'shell.OD' },
    { name: 't_shell', unit: 'mm', default: 10, binding: 'shell.t' },
    { name: 'n', unit: 'count', default: 2 },
  ],
  primitives: [
    { id: 'web', kind: 'plate-rect', params: { w: '0.3*D', h: 450, t: 'max(t_shell, 8)' }, qty: 'n' },
    {
      id: 'ring',
      kind: 'revolve',
      params: {
        profile: [
          ['D/2', 0],
          ['D/2 + 50', 0],
        ],
        t: 10,
      },
      qty: 1,
    },
  ],
  category: 'support',
  tags: [],
};

describe('newPart / newPrimitive', () => {
  it('a new part is a valid project part with one plate, offered in the Attachments tab', () => {
    const p = newPart([]);
    expect(p).toMatchObject({ id: 'custom.new-part', version: '1.0.0', scope: 'project', inputs: [] });
    expect(p.tags).toContain('attachment');
    expect(p.primitives).toEqual([
      { id: 'plate1', kind: 'plate-rect', params: { w: 200, h: 100, t: 10 }, qty: 1 },
    ]);
    expect(compilePart(p).issues).toEqual([]);
  });

  it('ids are unique against those taken', () => {
    expect(newPart(['custom.new-part']).id).toBe('custom.new-part-2');
    expect(uniqueId('custom.a', ['custom.a', 'custom.a-2'])).toBe('custom.a-3');
    expect(nextPrimitiveId('cylinder', [{ id: 'cylinder1' }, { id: 'web' }])).toBe('cylinder2');
    expect(newPrimitive('cone', SADDLE.primitives)).toMatchObject({ id: 'cone1', kind: 'cone', qty: 1 });
  });
});

describe('params text', () => {
  it('formats scalar params in the kind order and summarises point lists', () => {
    expect(formatParams(SADDLE.primitives[0]!)).toBe('w=0.3*D; h=450; t=max(t_shell, 8)');
    expect(formatParams(SADDLE.primitives[1]!)).toBe('profile: 2 points; t=10');
  });

  it('parses numbers, expressions and labels; comparisons are not separators', () => {
    expect(parseParams('w = 0.3*D; h=450 ; t=if(D>=2000, 12, 10)', 'plate-rect')).toEqual({
      ok: true,
      params: { w: '0.3*D', h: 450, t: 'if(D>=2000, 12, 10)' },
    });
    expect(parseParams('nps=2; schedule=40; L=1e3', 'pipe')).toEqual({
      ok: true,
      params: { nps: '2', schedule: '40', L: 1000 },
    });
    expect(parseParams('', 'fixed')).toEqual({ ok: true, params: {} });
  });

  it('refuses malformed entries, duplicates and point lists typed as text', () => {
    expect(parseParams('w 200', 'plate-rect')).toMatchObject({ ok: false });
    expect(parseParams('w=1; w=2', 'plate-rect')).toMatchObject({ ok: false });
    expect(parseParams('w=', 'plate-rect')).toMatchObject({ ok: false });
    expect(parseParams('profile=1', 'revolve')).toMatchObject({ ok: false });
  });

  it('withParamsText keeps the point lists, which are edited in the inspector', () => {
    const next = withParamsText(SADDLE.primitives[1]!, { t: 12, sweepDeg: 180 });
    expect(next.params).toEqual({ profile: SADDLE.primitives[1]!.params['profile'], t: 12, sweepDeg: 180 });
  });
});

describe('withKind', () => {
  it('keeps the params the new kind takes and fills its required ones', () => {
    const p: PartPrimitive = { id: 'a', kind: 'plate-rect', params: { w: 'D', h: 100, t: 't' }, qty: 1 };
    expect(withKind(p, 'plate-circle').params).toEqual({ d: 200, t: 't' });
    expect(withKind(p, 'fixed').params).toEqual({ kg: 10 });
    expect(withKind(p, 'plate-rect')).toBe(p);
  });
});

describe('inputs', () => {
  it('renameInput rewrites whole-word references in expressions and table keys, not labels', () => {
    const part: Part = {
      ...SADDLE,
      tables: [{ name: 'tbl', keyInput: 'D', mode: 'step', rows: [{ key: 0, values: { n: 2 } }] }],
      primitives: [
        ...SADDLE.primitives,
        { id: 'neck', kind: 'section', params: { designation: 'D', L: 'D*2 + DD' }, qty: 1 },
      ],
    };
    const next = renameInput(part, 'D', 'OD');
    expect(next.inputs[0]!.name).toBe('OD');
    expect(next.primitives[0]!.params['w']).toBe('0.3*OD');
    expect(next.primitives[1]!.params['profile']).toEqual([
      ['OD/2', 0],
      ['OD/2 + 50', 0],
    ]);
    expect(next.primitives[2]!.params).toEqual({ designation: 'D', L: 'OD*2 + DD' });
    expect(next.tables![0]!.keyInput).toBe('OD');
  });

  it('usedBindings lists each bound property once, in input order', () => {
    expect(usedBindings(SADDLE)).toEqual(['shell.OD', 'shell.t']);
  });

  it('input columns validate names (identifier, unique, not reserved) and offer every binding', () => {
    const cols = inputColumns({ evaluation: undefined });
    const name = cols.find((c) => c.id === 'name')!;
    const rows = SADDLE.inputs;
    expect(validateCell(name, { ...rows[0]!, name: '2x' }, rows)).toMatch(/letter/);
    expect(validateCell(name, { ...rows[0]!, name: 'max' }, rows)).toMatch(/reserved/);
    expect(validateCell(name, rows[0]!, [...rows, rows[0]!])).toMatch(/twice/);
    const binding = cols.find((c) => c.id === 'binding')!;
    expect(binding.options!.map((o) => o.value)).toEqual(['', ...BINDINGS]);
    const set = binding.set!(rows[0]!, '');
    expect(set).not.toHaveProperty('binding');
  });
});

describe('primitive columns', () => {
  const rows: PrimitiveRow[] = SADDLE.primitives;
  const cols = primitiveColumns({
    part: SADDLE,
    issues: issuesByCell(compilePart(SADDLE).issues, SADDLE),
    specs: [],
    weights: undefined,
  });
  const col = (id: string) => cols.find((c) => c.id === id)!;

  it('qty takes a number or an expression over the inputs', () => {
    expect(parseCell(col('qty'), '-2', rows[0]!)).toEqual({ ok: true, value: -2 });
    expect(parseCell(col('qty'), 'n*2', rows[0]!)).toEqual({ ok: true, value: 'n*2' });
    expect(col('qty').set!(rows[0]!, 'n*2').qty).toBe('n*2');
    expect(col('qty').set!(rows[0]!, 3).qty).toBe(3);
  });

  it('the params cell refuses params the kind does not take and asks for missing ones', () => {
    const odd = { ...rows[0]!, params: { w: 1, h: 1, t: 1, od: 3 } };
    expect(validateCell(col('params'), odd, rows)).toBe('A plate-rect has no od; clear it.');
    const short = { ...rows[0]!, params: { w: 1, t: 1 } };
    expect(validateCell(col('params'), short, rows)).toBe('A plate-rect needs h.');
    expect(formatCell(col('params'), rows[0]!)).toBe('w=0.3*D; h=450; t=max(t_shell, 8)');
  });

  it('kernel compile issues land on their cell', () => {
    const bad: Part = {
      ...SADDLE,
      primitives: [{ ...SADDLE.primitives[0]!, params: { w: '0.3*DD', h: 1, t: 1 }, qty: 'nn' }],
    };
    const issues = issuesByCell(compilePart(bad).issues, bad);
    const c = primitiveColumns({ part: bad, issues, specs: [], weights: undefined });
    const r = bad.primitives[0]!;
    expect(
      validateCell(
        c.find((x) => x.id === 'params')!,
        r,
        bad.primitives,
      ),
    ).toMatch(/DD/);
    expect(
      validateCell(
        c.find((x) => x.id === 'qty')!,
        r,
        bad.primitives,
      ),
    ).toMatch(/nn/);
  });

  it('ids are required, unique and contain no colon or space', () => {
    expect(validateCell(col('id'), { ...rows[0]!, id: 'a:b' }, rows)).toMatch(/colon/);
    expect(validateCell(col('id'), rows[0]!, [...rows, rows[0]!])).toMatch(/twice/);
  });

  it('changing the kind keeps the id and refits the params', () => {
    const next = col('kind').set!(rows[0]!, 'annulus');
    expect(next).toMatchObject({
      id: 'web',
      kind: 'annulus',
      params: { od: 300, id: 200, t: 'max(t_shell, 8)' },
    });
  });
});

describe('bumpPatch', () => {
  it('increments the patch number and drops a pre-release', () => {
    expect(bumpPatch('1.0.0')).toBe('1.0.1');
    expect(bumpPatch('2.3.9-rc.1')).toBe('2.3.10');
    expect(bumpPatch('junk')).toBe('1.0.0');
  });
});
