// Named sizes with formulas, parts inside parts and parts made in inches (docs/KERNEL.md §15.9, ADR-0131).
import { describe, expect, it } from 'vitest';
import {
  MAX_PART_DEPTH,
  bindingsRead,
  bodyBindings,
  compilePart,
  createEvaluationContext,
  evaluatePart,
  expandPart,
  parsePart,
  type Body,
  type Part,
  type PartPiece,
} from '../../src/index';
import { project } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const UUID = '00000000-0000-4000-8000-00000000000';
const base = (over: Partial<Part>): Part => ({
  id: 'user.test',
  name: 'Test',
  version: '1.0.0',
  scope: 'project',
  inputs: [],
  primitives: [],
  category: 'welded-internal',
  tags: [],
  ...over,
});
const SHELL_ID = {
  name: 'Shell_ID',
  label: 'Shell ID',
  unit: 'mm',
  default: 1000,
  binding: 'shell.ID',
} as const;
const mm = (name: string, value: number, formula?: string) => ({
  name,
  unit: 'mm' as const,
  default: value,
  ...(formula === undefined ? {} : { formula }),
});
const codes = (d: readonly { code: string }[]) => d.map((x) => x.code);

describe('sizes worked out by a formula', () => {
  // Deck = 2400 − 60 = 2340; Hole = Deck/10 = 234, though Hole stands before Deck.
  const part = base({
    inputs: [SHELL_ID, mm('Hole', 1, 'Deck/10'), mm('Deck', 1, 'Shell_ID - 60')],
    primitives: [{ id: 'a', kind: 'plate-circle', params: { d: 'Hole', t: 6 }, qty: 1 }],
  });
  const at = { idPrefix: 'l', bindings: { 'shell.ID': 2400 } };

  it('is worked out after the sizes it uses, whatever the order', () => {
    const x = expandPart(part, { qty: 1 }, at);
    expect(x.diagnostics).toEqual([]);
    expect(x.inputs.map((i) => [i.name, i.value, i.source])).toEqual([
      ['Shell_ID', 2400, 'binding'],
      ['Hole', 234, 'formula'],
      ['Deck', 2340, 'formula'],
    ]);
    expect(x.primitives[0]!.params).toEqual({ d: 234, t: 6 });
    expect(x.basis).toContain('Deck = 2340 mm (Shell ID - 60 = 2400 - 60)');
    expect(x.inputs[0]!.label).toBe('Shell ID');
  });

  it('a typed value wins and keeps what the formula gives', () => {
    // Deck typed 2000 → Hole 200; the formula would give 2340.
    const x = expandPart(part, { qty: 1, inputValues: { Deck: 2000 } }, at);
    expect(x.inputs[2]).toMatchObject({ value: 2000, source: 'entered', auto: 2340 });
    expect(x.primitives[0]!.params['d']).toBe(200);
  });

  it('a formula that needs itself is refused', () => {
    const loop = base({ inputs: [mm('A', 1, 'B + 1'), mm('B', 1, 'A + 1')] });
    const r = parsePart(loop);
    expect(r.ok).toBe(false);
    expect(new Set(codes(r.diagnostics))).toEqual(new Set(['part.formula-cycle']));
  });

  it('a formula with an unknown size is refused, and a table cannot be keyed on a formula', () => {
    expect(codes(parsePart(base({ inputs: [mm('A', 1, 'C + 1')] })).diagnostics)).toEqual([
      'expr.unknown-identifier',
    ]);
    const keyed = base({
      inputs: [mm('A', 1, '2 + 1'), mm('B', 1)],
      tables: [{ name: 't', keyInput: 'A', mode: 'step', rows: [{ key: 1, values: { B: 2 } }] }],
    });
    expect(codes(parsePart(keyed).diagnostics)).toEqual(['part.formula-key']);
  });
});

describe('parts inside parts', () => {
  const RISER = base({
    id: 'user.riser',
    name: 'Riser',
    version: '1.2.0',
    inputs: [SHELL_ID, mm('OD', 100), mm('H', 300)],
    primitives: [
      { id: 'pipe', kind: 'cylinder', params: { d: 'OD', basis: 'OD', L: 'H', t: 6 }, qty: 1 },
      { id: 'hat', kind: 'plate-circle', params: { d: 'OD + 100', t: 4 }, qty: 1 },
    ],
  });
  const TRAY = base({
    inputs: [SHELL_ID, mm('Riser_OD', 212), { name: 'n', unit: 'count', default: 12 }],
    primitives: [
      { id: 'deck', shape: 'disc', kind: 'plate-circle', params: { d: 'Shell_ID - 60', t: 6 }, qty: 1 },
    ],
    parts: [{ id: 'risers', qty: 'n', inputValues: { OD: 'Riser_OD', H: 350 }, part: RISER }],
  });

  it('expands with its own ids, sizes from the outer part and the quantities multiplied', () => {
    const x = expandPart(TRAY, { qty: 2 }, { idPrefix: 'l', bindings: { 'shell.ID': 2400 } });
    expect(x.diagnostics).toEqual([]);
    expect(x.primitives).toEqual([
      { id: 'l:deck', kind: 'plate-circle', params: { d: 2340, t: 6 }, qty: 2 },
      { id: 'l:risers:pipe', kind: 'cylinder', params: { d: 212, basis: 'OD', L: 350, t: 6 }, qty: 24 },
      { id: 'l:risers:hat', kind: 'plate-circle', params: { d: 312, t: 4 }, qty: 24 },
    ]);
    expect(x.basis).toContain('Riser: hat.d = OD + 100 = 212 + 100 = 312');
    expect(x.provenance).toEqual([
      { source: 'part user.test', datasetVersion: '1.0.0' },
      { source: 'part user.riser', datasetVersion: '1.2.0' },
    ]);
  });

  it('names the pieces of the sheet as the engineer named them', () => {
    const named: Part = { ...TRAY, primitives: [{ ...TRAY.primitives[0]!, note: 'Deck plate' }] };
    const x = expandPart(named, { qty: 1 }, { idPrefix: 'l', bindings: { 'shell.ID': 2400 } });
    expect(x.basis).toContain('Shell ID = 2400 mm (shell.ID)');
    expect(x.basis).toContain('Deck plate: d = Shell ID - 60 = 2400 - 60 = 2340');
  });

  it('weighs the hand calculation', () => {
    const ctx = createEvaluationContext(project([]), {
      materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
    });
    const r = evaluatePart(ctx, TRAY, { qty: 1 }, { bindings: { 'shell.ID': 2400 } });
    // deck π/4 × 2.34² × 0.006 = 0.0258031 m³; 12 pipes π × 0.206 × 0.006 × 0.35 = 0.00135905 m³ each;
    // 12 hats π/4 × 0.312² × 0.004 = 0.000305815 m³ each. Σ = 0.0457815 m³ × 7850 = 359.385 kg.
    const PI = Math.PI;
    const m3 =
      (PI / 4) * 2.34 ** 2 * 0.006 + 12 * (PI * 0.206 * 0.006 * 0.35) + 12 * ((PI / 4) * 0.312 ** 2 * 0.004);
    expect(m3 * 7850).toBeCloseTo(359.38, 1);
    expect(r.finishedKg).toBeCloseTo(m3 * 7850, 6);
  });

  it('a saved part survives parsing, and a problem inside is reported with its place', () => {
    expect(parsePart(JSON.parse(JSON.stringify(TRAY)))).toMatchObject({ ok: true, part: TRAY });
    const bad: Part = {
      ...TRAY,
      parts: [
        {
          ...TRAY.parts![0]!,
          part: { ...RISER, primitives: [{ ...RISER.primitives[0]!, params: { d: 'Nope', L: 1, t: 1 } }] },
        },
      ],
    };
    const r = parsePart(bad);
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ['expr.unknown-identifier', 'parts.0.part.primitives.0.params.d'],
    ]);
  });

  it('knows which vessel sizes it reads, also inside', () => {
    const heavy = base({
      parts: [
        {
          id: 'x',
          qty: 1,
          part: base({
            inputs: [{ name: 'W', unit: 'kg', default: 0, binding: 'equipment.emptyKg' }, SHELL_ID],
          }),
        },
      ],
    });
    expect([...bindingsRead(compilePart(heavy))]).toEqual(['equipment.emptyKg', 'shell.ID']);
    const given: Part = { ...heavy, parts: [{ ...heavy.parts![0]!, inputValues: { W: 5 } }] };
    expect([...bindingsRead(compilePart(given))]).toEqual(['shell.ID']);
  });

  it(`stops at ${MAX_PART_DEPTH} parts deep`, () => {
    let p = base({ primitives: [{ id: 'k', kind: 'fixed', params: { kg: 1 }, qty: 1 }] });
    const wrap = (inner: Part): PartPiece[] => [{ id: 'in', qty: 1, part: inner }];
    for (let i = 0; i < MAX_PART_DEPTH; i++) p = base({ parts: wrap(p) });
    expect(parsePart(p).ok).toBe(true);
    const r = parsePart(base({ parts: wrap(p) }));
    expect(r.ok).toBe(false);
    expect(codes(r.diagnostics)).toEqual(['part.nested-too-deep']);
  });
});

describe('a part made in inches', () => {
  // Shell ID 96 in = 2438.4 mm; deck Shell_ID − 2 = 94 in = 2387.6 mm; a typed thickness is stored in mm.
  const part = base({
    lengthUnit: 'in',
    inputs: [SHELL_ID, mm('Rim', 25.4, 'Shell_ID/48')],
    primitives: [
      { id: 'deck', kind: 'plate-circle', params: { d: 'Shell_ID - 2', t: 6.35 }, qty: 'Shell_ID/48' },
      { id: 'load', kind: 'fixed', params: { kg: 'Shell_ID + 4' }, qty: 1 },
    ],
    parts: [
      {
        id: 'in',
        qty: 1,
        inputValues: { D: 'Shell_ID/4' },
        part: base({
          inputs: [mm('D', 10)],
          primitives: [{ id: 'd', kind: 'plate-circle', params: { d: 'D - 100', t: 1 }, qty: 1 }],
        }),
      },
    ],
  });

  it('works its formulas out in inches and pounds and stores SI', () => {
    const x = expandPart(part, { qty: 1 }, { idPrefix: 'l', bindings: { 'shell.ID': 2438.4 } });
    const [deck, load, inner] = x.primitives;
    expect(deck!.params['d']).toBeCloseTo(2387.6, 9);
    expect(deck!.params['t']).toBe(6.35);
    expect(deck!.qty).toBeCloseTo(2, 12); // a count, not a length
    expect(load!.params['kg']).toBeCloseTo(100 * 0.45359237, 9); // 96 + 4 = 100 lb
    expect(x.inputs[1]!.value).toBeCloseTo(50.8, 9); // 96/48 = 2 in
    // 96/4 = 24 in = 609.6 mm into a part made in mm: 609.6 − 100 = 509.6.
    expect(inner!.params['d']).toBeCloseTo(509.6, 9);
    expect(x.basis).toContain('deck.d = Shell ID - 2 = 96 - 2 = 94 = 2387.6');
  });
});

describe('TL to TL', () => {
  const el = (n: number, over: object) => ({
    id: `${UUID}${n}`,
    type: 'shell',
    diameterBasis: 'ID',
    diameter: 2400,
    thickness: 16,
    ...over,
  });
  it('is the distance between the tangent lines, straight flanges included', () => {
    const body = {
      kind: 'vessel',
      orientation: 'vertical',
      elements: [
        el(1, { type: 'head-ellip', straightFlange: 50 }),
        el(2, { length: 8000 }),
        el(3, { type: 'head-ellip', straightFlange: 50 }),
        el(4, { type: 'skirt', length: 3000 }),
      ],
    } as unknown as Body;
    expect(bodyBindings(body)['body.length']).toBe(8100);
  });
  it('is the height of the courses of a tank', () => {
    const body = {
      kind: 'tank',
      diameter: 10000,
      courses: [
        { height: 2000, thickness: 8 },
        { height: 1500, thickness: 6 },
      ],
    } as unknown as Body;
    expect(bodyBindings(body)['body.length']).toBe(3500);
  });
});
