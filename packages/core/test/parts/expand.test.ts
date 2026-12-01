// parts/ expansion: input binding precedence, lookup tables, expressions → numeric primitives, basis lines,
// line items (docs/KERNEL.md §15.3–15.4). Masses are recomputed by geometry/ and checked against hand values.
import { describe, expect, it } from 'vitest';
import {
  compilePart,
  expandPart,
  partLineItem,
  primitiveGeometry,
  resolvePartInputs,
  sumLineMass,
  type Part,
  type Primitive,
} from '../../src/index';
import { LUG, NECK, PACK, SADDLE } from '../fixtures/parts';

const params = (ps: Primitive[], id: string) => ps.find((p) => p.id === id)!.params;

function expectClose(actual: number, expected: number): void {
  expect(Math.abs(actual - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(1e-9);
}

describe('resolvePartInputs — precedence entered > table > binding > default', () => {
  it('binds shell.OD / shell.t and drives h_web, ribs from the step table', () => {
    // D = 3000 (shell.OD), t_shell = 12 (shell.t); table row for 3000 is the 2800 row → h_web 450, ribs 4.
    const r = resolvePartInputs(compilePart(SADDLE), {}, { 'shell.OD': 3000, 'shell.t': 12 });
    expect(r.diagnostics).toEqual([]);
    expect(r.scope).toEqual({ D: 3000, t_shell: 12, h_web: 450, ribs: 4 });
    expect(r.inputs.map((i) => [i.name, i.source])).toEqual([
      ['D', 'binding'],
      ['t_shell', 'binding'],
      ['h_web', 'table'],
      ['ribs', 'table'],
    ]);
    expect(r.inputs[2]!.table).toEqual({ name: 'saddle_dims', keyInput: 'D', key: 3000, rowKey: 2800 });
  });

  it('an entered value beats the table and the binding', () => {
    // D entered 1500 (beats shell.OD 3000) → table row 1000: h_web 250 … but h_web entered 500 wins; ribs 2.
    const r = resolvePartInputs(
      compilePart(SADDLE),
      { D: 1500, h_web: 500 },
      { 'shell.OD': 3000, 'shell.t': 12 },
    );
    expect(r.scope).toEqual({ D: 1500, t_shell: 12, h_web: 500, ribs: 2 });
    expect(r.inputs.map((i) => i.source)).toEqual(['entered', 'binding', 'entered', 'table']);
  });

  it('a missing binding falls back to the default with a warning per input', () => {
    // No bindings: D = 2000 (default) → table row 2000: h_web 350, ribs 3; t_shell = 10 (default).
    const r = resolvePartInputs(compilePart(SADDLE), {}, {});
    expect(r.scope).toEqual({ D: 2000, t_shell: 10, h_web: 350, ribs: 3 });
    expect(r.diagnostics.map((d) => [d.severity, d.code, d.path])).toEqual([
      ['warning', 'part.binding-missing', 'inputs.D'],
      ['warning', 'part.binding-missing', 'inputs.t_shell'],
    ]);
  });

  it('below the first step row: first row with a warning', () => {
    // D = 800 < 1000 → first row (h_web 250, ribs 2), warned once for the table.
    const r = resolvePartInputs(compilePart(SADDLE), { D: 800, t_shell: 10 }, {});
    expect(r.scope).toMatchObject({ h_web: 250, ribs: 2 });
    expect(r.diagnostics.map((d) => [d.severity, d.code])).toEqual([['warning', 'part.table-below-range']]);
  });

  it('no exact match: error, the driven input keeps its lower-precedence value', () => {
    // cls 200 is not a row of lug_t (150, 300) → t stays at its default 20.
    const r = resolvePartInputs(compilePart(LUG), { cls: 200 }, {});
    expect(r.scope).toEqual({ cls: 200, t: 20 });
    expect(r.inputs[1]!.source).toBe('default');
    expect(r.diagnostics.map((d) => [d.severity, d.code, d.path])).toEqual([
      ['error', 'part.table-no-match', 'tables.0'],
    ]);
  });

  it('a matched row without a value for a driven input warns and falls back', () => {
    const part: Part = {
      ...SADDLE,
      tables: [
        {
          ...SADDLE.tables![0]!,
          rows: [
            { key: 0, values: { h_web: 111 } },
            { key: 5000, values: { ribs: 9 } },
          ],
        },
      ],
    };
    // D = 2000 → row 0: h_web 111; ribs missing in that row → default 2.
    const r = resolvePartInputs(compilePart(part), { D: 2000, t_shell: 10 }, {});
    expect(r.scope).toMatchObject({ h_web: 111, ribs: 2 });
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([['part.table-value-missing', 'inputs.ribs']]);
  });

  it('tables chain in dependency order (key input driven by another table)', () => {
    const chain: Part = {
      ...SADDLE,
      tables: [
        // Declared before the table that drives its key: order must come from the dependency, not the list.
        { name: 'by_ribs', keyInput: 'ribs', mode: 'exact', rows: [{ key: 4, values: { t_shell: 14 } }] },
        SADDLE.tables![0]!,
      ],
    };
    // D = 3000 → ribs 4 → t_shell 14 (table beats the shell.t binding 12).
    const r = resolvePartInputs(compilePart(chain), {}, { 'shell.OD': 3000, 'shell.t': 12 });
    expect(r.scope).toEqual({ D: 3000, t_shell: 14, h_web: 450, ribs: 4 });
  });

  it('entered names that are not inputs are warned about and ignored', () => {
    const r = resolvePartInputs(compilePart(LUG), { cls: 150, thk: 3 }, {});
    expect(r.scope).toEqual({ cls: 150, t: 10 });
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([['part.input-unknown', 'inputValues.thk']]);
  });

  it('tables in a cycle are ignored (validation reports the cycle)', () => {
    const loop: Part = {
      ...SADDLE,
      tables: [
        { name: 'a', keyInput: 'h_web', mode: 'step', rows: [{ key: 0, values: { ribs: 1 } }] },
        { name: 'b', keyInput: 'ribs', mode: 'step', rows: [{ key: 0, values: { h_web: 1 } }] },
      ],
    };
    const r = resolvePartInputs(compilePart(loop), {}, { 'shell.OD': 3000, 'shell.t': 12 });
    expect(r.scope).toEqual({ D: 3000, t_shell: 12, h_web: 300, ribs: 2 });
  });
});

describe('expandPart — saddle at shell OD 3000, t 12, instance qty 2', () => {
  const x = expandPart(
    SADDLE,
    { qty: 2 },
    { idPrefix: 'sup1', bindings: { 'shell.OD': 3000, 'shell.t': 12 } },
  );

  it('evaluates every expression param to a number and multiplies qty by the instance qty', () => {
    expect(x.diagnostics).toEqual([]);
    // web: w = 0.3·3000 = 900, h = h_web = 450, t = max(12, 8) = 12; qty 1 × 2 = 2
    expect(params(x.primitives, 'sup1:web')).toEqual({ w: 900, h: 450, t: 12 });
    // base: w = 0.3·3000 + 50 = 950, h = 200 (number, kept), t = 12
    expect(params(x.primitives, 'sup1:base')).toEqual({ w: 950, h: 200, t: 12 });
    // ribs: kg = 4·3.5 = 14
    expect(params(x.primitives, 'sup1:ribs')).toEqual({ kg: 14 });
    expect(x.primitives.map((p) => [p.id, p.qty])).toEqual([
      ['sup1:web', 2],
      ['sup1:base', 2],
      ['sup1:ribs', 2],
      ['sup1:hole', -4], // −2 per saddle × 2
    ]);
    expect(x.primitives[2]!.note).toBe('rib set'); // non-param fields are carried over
  });

  it('feeds geometry/ to the hand-computed mass', () => {
    // ρ 7850 kg/m³:
    //   web  900 × 450 = 405 000 mm² = 0.405 m² × 0.012 m × 7850 = 38.151 kg × 2 = 76.302 kg
    //   base 950 × 200 = 190 000 mm² = 0.190 m² × 0.012 × 7850   = 17.898 kg × 2 = 35.796 kg
    //   ribs 14 kg × 2                                                         = 28 kg
    //   hole π/4 × 50² = 1963.495408 mm² × 0.012 × 7850 / 10⁶  = 0.1849612675 kg × −4 = −0.7398450699 kg
    //   line = 76.302 + 35.796 + 28 − 0.7398450699                             = 139.3581549301 kg
    const kgs = x.primitives.map((p) => primitiveGeometry(p, { densityKgM3: 7850 }));
    expect(kgs.flatMap((g) => g.diagnostics)).toEqual([]);
    expectClose(kgs[3]!.finishedKg, -0.7398450699);
    expectClose(
      sumLineMass(
        'sup1',
        kgs.map((g) => g.finishedKg),
      ).finishedKg,
      139.3581549301,
    );
  });

  it('writes a calculator-checkable basis: inputs with their source, then each expression', () => {
    expect(x.basis).toEqual([
      'D = 3000 mm (shell.OD)',
      't_shell = 12 mm (shell.t)',
      'h_web = 450 mm (table saddle_dims, D = 3000 → row 2800)',
      'ribs = 4 (table saddle_dims, D = 3000 → row 2800)',
      'web.w = 0.3*D = 0.3*3000 = 900',
      'web.h = h_web = 450',
      'web.t = max(t_shell, 8) = max(12, 8) = 12',
      'base.w = 0.3*D + 50 = 0.3*3000 + 50 = 950',
      'base.t = max(t_shell, 8) = max(12, 8) = 12',
      'ribs.kg = ribs*3.5 = 4*3.5 = 14',
      'hole.t = max(t_shell, 8) = max(12, 8) = 12',
    ]);
    expect(x.provenance).toEqual([{ source: 'part test-saddle', datasetVersion: '1.0.0' }]);
  });

  it('is deterministic and does not mutate the part', () => {
    const before = JSON.stringify(SADDLE);
    const again = expandPart(
      SADDLE,
      { qty: 2 },
      { idPrefix: 'sup1', bindings: { 'shell.OD': 3000, 'shell.t': 12 } },
    );
    expect(again).toEqual(x);
    expect(JSON.stringify(SADDLE)).toBe(before);
  });

  it('accepts a compiled part (compile once, expand many)', () => {
    const c = compilePart(SADDLE);
    expect(
      expandPart(c, { qty: 2 }, { idPrefix: 'sup1', bindings: { 'shell.OD': 3000, 'shell.t': 12 } }),
    ).toEqual(x);
  });
});

describe('expandPart — labels, nps from an input, point lists', () => {
  const x = expandPart(
    NECK,
    { qty: 1, inputValues: { L: 500 } },
    { idPrefix: 'n1', bindings: { 'nozzle.NPS': 6 } },
  );

  it('evaluates nps naming an input, keeps label params verbatim', () => {
    expect(x.diagnostics).toEqual([]);
    expect(params(x.primitives, 'n1:neck')).toEqual({ nps: 6, schedule: '40', L: 500 });
    expect(params(x.primitives, 'n1:neck2')).toEqual({ nps: '1 1/2', schedule: 'XS', L: 100 });
    expect(params(x.primitives, 'n1:sec')).toEqual({ designation: 'ISMC 100', L: 500 });
  });

  it('evaluates every coordinate of a point list', () => {
    // R = 100 (default), L = 500 → L/10 = 50: a 10 × 50 mm rectangle profile from r = 100 to 110.
    expect(params(x.primitives, 'n1:ring')).toEqual({
      profile: [
        [100, 0],
        [110, 0],
        [110, 50],
        [100, 50],
      ],
    });
    expect(x.basis).toContain('ring.profile[1][0] = R + 10 = 100 + 10 = 110');
    expect(x.basis).toContain('ring.profile[2][1] = L/10 = 500/10 = 50');
    expect(x.basis).toContain('neck.nps = NPS = 6');
  });

  it('the revolve then weighs as a solid ring by Pappus (hand check)', () => {
    // Solid ring r 100…110, height 50: V = π·(110² − 100²)·50 = π·2100·50 = 329 867.228627 mm³
    //   × 7850 kg/m³ × 1e-9 = 2.5894577447 kg
    const g = primitiveGeometry(
      x.primitives.find((p) => p.id === 'n1:ring')!,
      { densityKgM3: 7850 },
    );
    expect(g.diagnostics).toEqual([]);
    expectClose(g.finishedKg, Math.PI * 2100 * 50 * 7850 * 1e-9);
    expectClose(g.finishedKg, 2.5894577447);
  });
});

describe('expandPart — expression errors are diagnostics, never throws', () => {
  it('division by zero at evaluation: error on the derived primitive, param left as text', () => {
    const part: Part = {
      ...LUG,
      primitives: [
        { id: 'plate', kind: 'plate-rect', params: { w: '100/(cls - 150)', h: 200, t: 't' }, qty: 1 },
      ],
    };
    const x = expandPart(part, { qty: 1 }, { idPrefix: 'L1' });
    expect(x.diagnostics.map((d) => [d.severity, d.code, d.sourceId, d.path])).toEqual([
      ['error', 'expr.division-by-zero', 'L1:plate', 'params.w'],
    ]);
    expect(params(x.primitives, 'L1:plate')).toEqual({ w: '100/(cls - 150)', h: 200, t: 10 });
    // geometry/ then refuses the unresolved param, so the primitive weighs 0 (KERNEL §1.1).
    const g = primitiveGeometry(x.primitives[0]!, { densityKgM3: 7850 });
    expect(g.finishedKg).toBe(0);
    expect(g.diagnostics[0]!.code).toBe('geometry.param-unresolved');
    expect(x.basis).toContain('plate.w = 100/(cls - 150) = 100/(150 - 150) = NaN');
  });

  it('a save-time problem (unknown input) is reported at expansion too, on the derived id', () => {
    const part: Part = {
      ...LUG,
      primitives: [{ id: 'plate', kind: 'plate-rect', params: { w: 'Wd', h: 200, t: 't' }, qty: 1 }],
    };
    const x = expandPart(part, { qty: 1 }, { idPrefix: 'L1' });
    expect(x.diagnostics.map((d) => [d.code, d.sourceId, d.path])).toEqual([
      ['expr.unknown-identifier', 'L1:plate', 'params.w'],
    ]);
    expect(params(x.primitives, 'L1:plate').w).toBe('Wd');
  });

  it('part-level problems are reported on the line (idPrefix) with the part-relative path', () => {
    const part: Part = { ...LUG, tables: [{ ...LUG.tables![0]!, keyInput: 'nope' }] };
    const x = expandPart(part, { qty: 1 }, { idPrefix: 'L1' });
    expect(x.diagnostics.map((d) => [d.code, d.sourceId, d.path])).toEqual([
      ['part.table-key-unknown', 'L1', 'tables.0.keyInput'],
    ]);
    // The broken table is ignored: t stays at its default 20.
    expect(params(x.primitives, 'L1:plate').t).toBe(20);
  });
});

describe('partLineItem', () => {
  it('wraps the expansion in a LineItem with the part category and the caller ids', () => {
    const { line, expansion } = partLineItem(
      SADDLE,
      { partId: 'test-saddle', partVersion: '1.0.0', qty: 2 },
      {
        id: 'sup1',
        source: 'supports',
        sourceId: '01890a5d-ac96-774b-bcce-b302099a8057',
        bindings: { 'shell.OD': 3000, 'shell.t': 12 },
      },
    );
    expect(line).toEqual({
      id: 'sup1',
      source: 'supports',
      sourceId: '01890a5d-ac96-774b-bcce-b302099a8057',
      label: 'Test saddle × 2',
      category: 'support',
      primitives: expansion.primitives,
      flags: {},
    });
  });

  it('keeps a caller label, flags and bucket override; qty 1 has no suffix', () => {
    const { line } = partLineItem(
      LUG,
      { partId: 'test-lug', partVersion: '1.0.0', qty: 1 },
      {
        id: 'a1',
        source: 'attachments',
        sourceId: 'a1',
        flags: { shopFitted: false },
        bucketOverride: { fabrication: false },
      },
    );
    expect(line.label).toBe('Test lug');
    expect(line.flags).toEqual({ shopFitted: false });
    expect(line.bucketOverride).toEqual({ fabrication: false });
    const named = partLineItem(
      LUG,
      { partId: 'test-lug', partVersion: '1.0.0', qty: 3 },
      {
        id: 'a1',
        source: 'attachments',
        sourceId: 'a1',
        label: 'Lifting lug',
      },
    );
    expect(named.line.label).toBe('Lifting lug');
  });
});

describe('expandPart with a pack table replacing the part table', () => {
  it('uses the pack rows and names the pack in the basis and provenance', () => {
    const c = compilePart(SADDLE, {
      tables: new Map([
        ['saddle_dims', { table: PACK.tables[0]!, packId: PACK.id, packVersion: PACK.version }],
      ]),
    });
    // D = 3000 → pack row 0 (next row is 4000): h_web 600, ribs 6.
    const x = expandPart(c, { qty: 1 }, { idPrefix: 's', bindings: { 'shell.OD': 3000, 'shell.t': 12 } });
    expect(x.diagnostics).toEqual([]);
    expect(params(x.primitives, 's:web')).toEqual({ w: 900, h: 600, t: 12 });
    expect(x.basis).toContain(
      'h_web = 600 mm (table saddle_dims from pack acme-supports v1.2.0, D = 3000 → row 0)',
    );
    expect(x.provenance).toEqual([
      { source: 'part test-saddle', datasetVersion: '1.0.0' },
      { source: 'pack acme-supports', datasetVersion: '1.2.0', layer: 'pack', rowId: 'saddle_dims|0' },
    ]);
  });
});

describe('expandPart — primitive qty from an expression (schema v2, ADR-0024)', () => {
  // Anchor-chair-like part: gussets = 2 per chair, chair count from a step table on D.
  //   chairs   table on D: ≤ 1000 → 4, 2000 → 8 (step)
  //   gusset   plate-rect 150 × 200 × t    qty "2*n_chairs"
  //   top      plate-rect 200 × 200 × t    qty "n_chairs"
  //   hole     plate-circle d 40, t        qty "-n_chairs"  (one bolt hole per top plate)
  const CHAIRS: Part = {
    id: 'test-chairs',
    name: 'Test chairs',
    version: '1.0.0',
    scope: 'builtin',
    inputs: [
      { name: 'D', unit: 'mm', default: 1000, binding: 'shell.OD' },
      { name: 'n_chairs', unit: 'count', default: 4 },
      { name: 't', unit: 'mm', default: 20 },
    ],
    tables: [
      {
        name: 'chairs',
        keyInput: 'D',
        mode: 'step',
        rows: [
          { key: 0, values: { n_chairs: 4 } },
          { key: 2000, values: { n_chairs: 8 } },
        ],
      },
    ],
    primitives: [
      { id: 'gusset', kind: 'plate-rect', params: { w: 150, h: 200, t: 't' }, qty: '2*n_chairs' },
      { id: 'top', kind: 'plate-rect', params: { w: 200, h: 200, t: 't' }, qty: 'n_chairs' },
      { id: 'hole', kind: 'plate-circle', params: { d: 40, t: 't' }, qty: '-n_chairs' },
    ],
    category: 'support',
    tags: [],
  };

  it('evaluates qty over the resolved inputs, then multiplies by the instance qty', () => {
    // D = 2400 (shell.OD) → row 2000 → n_chairs 8; instance qty 1.
    //   gusset 2·8 = 16, top 8, hole −8.
    const x = expandPart(CHAIRS, { qty: 1 }, { idPrefix: 's', bindings: { 'shell.OD': 2400 } });
    expect(x.diagnostics).toEqual([]);
    expect(x.primitives.map((p) => [p.id, p.qty])).toEqual([
      ['s:gusset', 16],
      ['s:top', 8],
      ['s:hole', -8],
    ]);
    // Instance qty 2 doubles each: 32, 16, −16.
    const y = expandPart(CHAIRS, { qty: 2 }, { idPrefix: 's', bindings: { 'shell.OD': 2400 } });
    expect(y.primitives.map((p) => p.qty)).toEqual([32, 16, -16]);
  });

  it('writes a basis line per qty expression and weighs to the hand value', () => {
    // D = 1500 → row 0 → n_chairs 4; t = 20 mm; ρ 7850 kg/m³.
    //   gusset 0.150 × 0.200 × 0.020 = 0.0006 m³ × 7850 = 4.71 kg × 8   = 37.68 kg
    //   top    0.200 × 0.200 × 0.020 = 0.0008 m³ × 7850 = 6.28 kg × 4   = 25.12 kg
    //   hole   π/4 × 0.040² × 0.020 = 2.513274123e-5 m³ × 7850 = 0.1972920187 kg × −4 = −0.7891680748 kg
    //   total 37.68 + 25.12 − 0.7891680748 = 62.0108319252 kg
    const x = expandPart(CHAIRS, { qty: 1 }, { idPrefix: 's', bindings: { 'shell.OD': 1500 } });
    expect(x.basis).toEqual([
      'D = 1500 mm (shell.OD)',
      'n_chairs = 4 (table chairs, D = 1500 → row 0)',
      't = 20 mm (default)',
      'gusset.t = t = 20',
      'gusset.qty = 2*n_chairs = 2*4 = 8',
      'top.t = t = 20',
      'top.qty = n_chairs = 4',
      'hole.t = t = 20',
      'hole.qty = -n_chairs = -4',
    ]);
    const kgs = x.primitives.map((p) => primitiveGeometry(p, { densityKgM3: 7850 }).finishedKg);
    expectClose(sumLineMass('s', kgs).finishedKg, 62.0108319252);
  });

  it('a qty expression naming an unknown input is a save-time error on primitives.<i>.qty', () => {
    const part: Part = { ...CHAIRS, primitives: [{ ...CHAIRS.primitives[1]!, qty: 'n_chair' }] };
    expect(compilePart(part).issues.map((i) => [i.code, i.path])).toEqual([
      ['expr.unknown-identifier', 'primitives.0.qty'],
    ]);
    // At expansion: reported on the derived primitive, path `qty`, and the primitive is left out (qty 0).
    const x = expandPart(part, { qty: 3 }, { idPrefix: 's', bindings: { 'shell.OD': 1500 } });
    expect(x.diagnostics.map((d) => [d.severity, d.code, d.sourceId, d.path])).toEqual([
      ['error', 'expr.unknown-identifier', 's:top', 'qty'],
    ]);
    expect(x.primitives[0]!.qty).toBe(0);
  });

  it('a qty expression failing at evaluation leaves the primitive out (qty 0) with an error', () => {
    // n_chairs entered 0 → 8/n_chairs divides by zero.
    const part: Part = { ...CHAIRS, primitives: [{ ...CHAIRS.primitives[1]!, qty: '8/n_chairs' }] };
    const x = expandPart(part, { qty: 1, inputValues: { n_chairs: 0 } }, { idPrefix: 's' });
    expect(x.diagnostics.filter((d) => d.severity === 'error').map((d) => [d.code, d.path])).toEqual([
      ['expr.division-by-zero', 'qty'],
    ]);
    expect(x.primitives[0]!.qty).toBe(0);
  });

  it('a numeric qty is unchanged (v1 parts behave as before)', () => {
    const part: Part = { ...CHAIRS, primitives: [{ ...CHAIRS.primitives[1]!, qty: 3 }] };
    const x = expandPart(part, { qty: 2 }, { idPrefix: 's', bindings: { 'shell.OD': 1500 } });
    expect(x.primitives[0]!.qty).toBe(6);
    expect(x.basis.some((b) => b.includes('.qty'))).toBe(false);
  });
});
