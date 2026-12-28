// parts/ validation at save time: reserved input names, expressions parsed against the declared inputs,
// table wiring, duplicate ids (docs/KERNEL.md §15.1).
import { describe, expect, it } from 'vitest';
import {
  EXPR_RESERVED_NAMES,
  LABEL_PARAMS,
  PART_DIAGNOSTIC_CODES,
  parsePart,
  validatePart,
  type Part,
} from '../../src/index';
import { LUG, NECK, SADDLE } from '../fixtures/parts';

const codes = (part: Part) => validatePart(part).map((d) => d.code);

describe('validatePart — clean parts', () => {
  it.each([SADDLE, LUG, NECK])('$id has no diagnostics', (part) => {
    expect(validatePart(part)).toEqual([]);
  });

  it('label params are never parsed as expressions', () => {
    // NECK has schedule "40" / "XS", nps "1 1/2" and designation "ISMC 100": none is an input reference.
    expect([...LABEL_PARAMS]).toEqual(['basis', 'schedule', 'designation', 'shape', 'type']);
    expect(validatePart(NECK)).toEqual([]);
  });

  it('exposes its diagnostic codes', () => {
    expect(PART_DIAGNOSTIC_CODES).toContain('part.input-reserved');
    expect(PART_DIAGNOSTIC_CODES).toContain('part.table-cycle');
  });
});

describe('validatePart — inputs', () => {
  it.each(EXPR_RESERVED_NAMES.map((n) => [n]))('input named %s is rejected (reserved by expr/)', (name) => {
    const part: Part = { ...LUG, inputs: [...LUG.inputs, { name, unit: 'none', default: 0 }] };
    const ds = validatePart(part);
    expect(ds).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'part.input-reserved',
        sourceId: 'test-lug',
        path: 'inputs.2.name',
      }),
    ]);
  });
});

describe('validatePart — expressions', () => {
  it('reports a typo in an input name at save time, with the param path', () => {
    const part: Part = {
      ...SADDLE,
      primitives: SADDLE.primitives.map((p) =>
        p.id === 'base' ? { ...p, params: { ...p.params, w: '0.3*Dia + 50' } } : p,
      ),
    };
    const ds = validatePart(part);
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({
      severity: 'error',
      code: 'expr.unknown-identifier',
      sourceId: 'test-saddle',
      path: 'primitives.1.params.w',
    });
    expect(ds[0]!.message).toContain("'Dia'");
    expect(ds[0]!.message).toContain('base.w');
  });

  it('reports syntax errors in point-list coordinates with the coordinate path', () => {
    const part: Part = {
      ...NECK,
      primitives: NECK.primitives.map((p) =>
        p.id === 'ring'
          ? {
              ...p,
              params: {
                profile: [
                  ['R', 0],
                  ['R +', 0],
                ],
              },
            }
          : p,
      ),
    };
    const ds = validatePart(part);
    expect(ds.map((d) => [d.code, d.path])).toEqual([['expr.syntax', 'primitives.2.params.profile.1.0']]);
  });

  it('an nps that names an input is an expression; one that is a fraction label is not', () => {
    // nps 'NPS' is bound to the input; nps '1 1/2' is a label (it does not parse as an expression).
    expect(validatePart(NECK)).toEqual([]);
    // An nps naming no declared input is a label too (a typo here surfaces as a missing dataset row).
    const p2: Part = {
      ...NECK,
      primitives: [{ id: 'n', kind: 'pipe', params: { nps: 'NPSX', schedule: '40', L: 1 }, qty: 1 }],
    };
    expect(validatePart(p2)).toEqual([]);
  });

  it('reports duplicate primitive ids (derived line ids must be unique)', () => {
    const part: Part = { ...LUG, primitives: [LUG.primitives[0]!, LUG.primitives[0]!] };
    expect(validatePart(part)).toEqual([
      expect.objectContaining({ code: 'part.primitive-duplicate-id', path: 'primitives.1.id' }),
    ]);
  });
});

describe('validatePart — lookup tables', () => {
  const table = SADDLE.tables![0]!;

  it('key input must be a declared input', () => {
    const part: Part = { ...SADDLE, tables: [{ ...table, keyInput: 'OD' }] };
    expect(validatePart(part)).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'part.table-key-unknown',
        path: 'tables.0.keyInput',
      }),
    ]);
  });

  it('table values must name declared inputs (a table drives inputs)', () => {
    const part: Part = {
      ...SADDLE,
      tables: [{ ...table, rows: [{ key: 0, values: { h_web: 1, base_w: 2 } }] }],
    };
    expect(validatePart(part)).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'part.table-value-unknown',
        path: 'tables.0.rows.0.values.base_w',
      }),
    ]);
  });

  it('duplicate table names are rejected (packs replace tables by name)', () => {
    const part: Part = {
      ...SADDLE,
      tables: [table, { ...table, rows: [{ key: 0, values: { ribs: 1 } }] }],
    };
    expect(codes(part)).toEqual(['part.table-duplicate-name']);
  });

  it('two tables driving the same input conflict; the later one is reported', () => {
    const part: Part = { ...SADDLE, tables: [table, { ...table, name: 'other' }] };
    const ds = validatePart(part);
    expect(ds.map((d) => [d.code, d.path])).toEqual([['part.table-conflict', 'tables.1']]);
    expect(ds[0]!.message).toContain('h_web');
  });

  it('a table that drives its own key input, or a longer loop, is a cycle', () => {
    const self: Part = {
      ...SADDLE,
      tables: [{ ...table, rows: [{ key: 0, values: { D: 1 } }] }],
    };
    expect(codes(self)).toEqual(['part.table-cycle']);

    const loop: Part = {
      ...SADDLE,
      tables: [
        { name: 'a', keyInput: 'h_web', mode: 'step', rows: [{ key: 0, values: { ribs: 1 } }] },
        { name: 'b', keyInput: 'ribs', mode: 'step', rows: [{ key: 0, values: { h_web: 1 } }] },
      ],
    };
    const ds = validatePart(loop);
    expect(ds.map((d) => d.code)).toEqual(['part.table-cycle']);
    expect(ds[0]!.message).toMatch(/h_web.*ribs|ribs.*h_web/);
  });

  it('a chain of tables (key input driven by another table) is fine', () => {
    const chain: Part = {
      ...SADDLE,
      tables: [
        table,
        { name: 'by_ribs', keyInput: 'ribs', mode: 'exact', rows: [{ key: 4, values: { t_shell: 14 } }] },
      ],
    };
    expect(validatePart(chain)).toEqual([]);
  });
});

describe('parsePart', () => {
  it('validates the schema, then the part', () => {
    expect(parsePart(SADDLE)).toEqual({ ok: true, part: SADDLE, diagnostics: [] });
  });

  it('schema problems come back as part.invalid with dotted paths, never throws', () => {
    const r = parsePart({ ...SADDLE, version: 'v1', inputs: [{ name: '1x', unit: 'mm', default: 0 }] });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.every((d) => d.code === 'part.invalid')).toBe(true);
    expect(r.diagnostics.map((d) => d.path).sort()).toEqual(['inputs.0.name', 'version']);
    expect(parsePart(null)).toMatchObject({ ok: false });
    expect(parsePart('x')).toMatchObject({ ok: false });
  });

  it('a schema-valid part with errors is refused; warnings alone would pass', () => {
    const bad = { ...LUG, inputs: [...LUG.inputs, { name: 'PI', unit: 'none', default: 0 }] };
    const r = parsePart(bad);
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['part.input-reserved']);
  });
});
