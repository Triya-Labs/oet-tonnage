// Supports tab model (ADR-0033): part switching, the inputs text cell, kernel cells.
import type { Diagnostic, EvaluatedLine, Part, SupportItem } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  SUPPORT_COLUMN_ORDER,
  asSkirtBase,
  defaultSupportPart,
  describeInputs,
  formatInputs,
  newSupport,
  outdatedSupports,
  parseInputs,
  supportColumns,
  supportDiagnostics,
  supportLines,
  withCurrentVersion,
  withPart,
  type SupportColumnsOptions,
} from './supports';

const part = (id: string, inputs: [string, number][], over: Partial<Part> = {}): Part => ({
  id,
  name: id.replace('builtin.', ''),
  version: '1.0.0',
  scope: 'builtin',
  inputs: inputs.map(([name, d]) => ({ name, unit: 'mm', default: d })),
  primitives: [],
  category: 'support',
  tags: [],
  ...over,
});
const saddles = part('builtin.saddle-set', [
  ['n_saddles', 2],
  ['arc', 120],
]);
const legs = part('builtin.leg-set', [
  ['n_legs', 4],
  ['L_leg', 1500],
]);
const clip = part('builtin.clip', [['n', 1]], { category: 'welded-external' });
const parts = [saddles, legs, clip];

const item = (over: Partial<SupportItem['part']> = {}): SupportItem => ({
  id: 's1',
  part: { partId: 'builtin.saddle-set', partVersion: '1.0.0', qty: 1, ...over },
});

function columns(over: Partial<SupportColumnsOptions> = {}) {
  const cols = supportColumns({
    unitSystem: 'metric',
    parts,
    elements: [{ id: 'e2', type: 'shell', diameterBasis: 'ID', diameter: 1800, thickness: 10, length: 6000 }],
    plateSpecs: [],
    formDefaultName: undefined,
    lines: new Map(),
    kernel: new Map(),
    ...over,
  });
  return (id: string) => cols.find((c) => c.id === id) as Column<SupportItem>;
}

describe('support rows', () => {
  it('a new row uses saddles on a horizontal body and legs on a vertical one', () => {
    expect(defaultSupportPart(parts, 'horizontal')?.id).toBe('builtin.saddle-set');
    expect(defaultSupportPart(parts, 'vertical')?.id).toBe('builtin.leg-set');
    expect(defaultSupportPart([clip], 'vertical')).toBeUndefined();
    expect(newSupport('x', legs)).toEqual({
      id: 'x',
      part: { partId: 'builtin.leg-set', partVersion: '1.0.0', qty: 1 },
    });
  });

  it('changing the part pins its version and drops inputs it does not have', () => {
    const moved = withPart(item({ inputValues: { n_saddles: 3, L_leg: 900 }, qty: 2, elevation: 100 }), legs);
    expect(moved).toEqual({
      id: 's1',
      part: {
        partId: 'builtin.leg-set',
        partVersion: '1.0.0',
        qty: 2,
        elevation: 100,
        inputValues: { L_leg: 900 },
      },
    });
    expect(withPart(moved, { ...legs, version: '2.0.0' })).toBe(moved); // same id → untouched
    expect(withPart(item({ inputValues: { n_saddles: 3 } }), legs).part).not.toHaveProperty('inputValues');
  });
});

describe('steel sections and older skirt parts', () => {
  const beams = { ...legs, sections: [{ name: 'section', default: 'L3X3X1/4' }] };
  const picked = item({ partId: 'x', sections: { section: 'ISMC 150' }, inputValues: { L_leg: 900 } });
  it('a picked section stays with a part that takes one and goes with a part that does not', () => {
    expect(withPart(picked, beams).part.sections).toEqual({ section: 'ISMC 150' });
    expect(withPart(picked, saddles).part).not.toHaveProperty('sections');
  });
  it('an older skirt part becomes a skirt base without its typed sizes', () => {
    const base = part('builtin.skirt-base', [['w_ring', 150]]);
    expect(
      asSkirtBase(item({ partId: 'builtin.base-ring', inputValues: { k_w: 0.1 }, elementId: 'e1' }), base),
    ).toEqual({
      id: 's1',
      part: { partId: 'builtin.skirt-base', partVersion: '1.0.0', qty: 1, elementId: 'e1' },
    });
  });
});

describe('inputs text', () => {
  it('parses name=value pairs, matching names case-insensitively', () => {
    expect(parseInputs('n_saddles=3; ARC=150', saddles)).toEqual({
      ok: true,
      values: { n_saddles: 3, arc: 150 },
    });
    expect(parseInputs('n_saddles: 3, arc 150', saddles)).toEqual({
      ok: true,
      values: { n_saddles: 3, arc: 150 },
    });
    expect(parseInputs('', saddles)).toEqual({ ok: true, values: {} });
    expect(parseInputs('arc=1,5', saddles)).toEqual({ ok: true, values: { arc: 1.5 } });
  });
  it('names the problem and the part inputs', () => {
    expect(parseInputs('arc', saddles)).toMatchObject({
      ok: false,
      message: expect.stringContaining('name=value'),
    });
    const bad = parseInputs('width=3', saddles);
    expect(bad).toMatchObject({ ok: false });
    expect(!bad.ok && bad.message).toMatch(/saddle-set has no input "width".*n_saddles, arc/);
  });
  it('uses the names given on the custom part sheet', () => {
    const tray = part('own.tray', [], {
      inputs: [
        { name: 'Riser_OD', label: 'Riser OD', unit: 'mm', default: 212 },
        { name: 'Pitch', label: 'Pitch', unit: 'mm', default: 0, formula: '2*Riser_OD' },
      ],
    });
    for (const text of ['Riser OD=300', 'riser od 300', 'riser_od: 300'])
      expect(parseInputs(text, tray)).toEqual({ ok: true, values: { Riser_OD: 300 } });
    expect(formatInputs({ Riser_OD: 300 }, tray)).toBe('Riser OD=300');
    // A size worked out by a formula is not one to type.
    expect(describeInputs(tray)).toBe('Riser OD = 212 mm');
  });
  it('formats in the part order and round-trips', () => {
    const text = formatInputs({ arc: 150, n_saddles: 3 }, saddles);
    expect(text).toBe('n_saddles=3; arc=150');
    expect(parseInputs(text, saddles)).toEqual({ ok: true, values: { n_saddles: 3, arc: 150 } });
    expect(formatInputs(undefined, saddles)).toBe('');
  });
  it('describes the inputs with defaults, units and bindings', () => {
    const p = part('p', [['D', 2000]], {
      inputs: [
        { name: 'D', unit: 'mm', default: 2000, binding: 'shell.OD' },
        { name: 'n', unit: 'count', default: 4 },
      ],
    });
    expect(describeInputs(p)).toBe('D = 2000 mm (shell.OD)\nn = 4 ×');
  });
});

describe('support columns', () => {
  it('lists every declared column in order', () => {
    expect(SUPPORT_COLUMN_ORDER.map((id) => columns()(id)?.id)).toEqual([...SUPPORT_COLUMN_ORDER]);
  });
  it('offers support parts only, by name', () => {
    expect(columns()('part').options?.map((o) => o.value)).toEqual(['builtin.saddle-set', 'builtin.leg-set']);
    expect(formatCell(columns()('part'), item())).toBe('saddle-set');
  });
  it('the part cell switches part, and flags a part that is not loaded', () => {
    const next = columns()('part').set!(item({ inputValues: { n_saddles: 3 } }), 'builtin.leg-set');
    expect(next.part).toMatchObject({ partId: 'builtin.leg-set' });
    expect(validateCell(columns()('part'), item({ partId: 'gone.part' }), [])).toMatch(
      /gone\.part.*not available/,
    );
    expect(validateCell(columns()('part'), item(), [])).toBeUndefined();
  });
  it('offers an older skirt part only where a row already has one', () => {
    const old = part('builtin.base-ring', [['D', 2000]]);
    const options = (inUse: string[]) =>
      columns({ parts: [saddles, old], inUse: new Set(inUse) })('part').options?.map((o) => o.value);
    expect(options([])).toEqual(['builtin.saddle-set']);
    expect(options(['builtin.base-ring'])).toEqual(['builtin.saddle-set', 'builtin.base-ring']);
  });
  it('quantity is a required whole number ≥ 1', () => {
    const qty = columns()('qty');
    expect(qty.set!(item(), 3).part.qty).toBe(3);
    expect(qty.set!(item(), null).part.qty).toBe(0);
    expect(validateCell(qty, item({ qty: 0 }), [])).toBeDefined();
  });
  it('element and elevation keys are removed when cleared', () => {
    expect(columns()('element').set!(item({ elementId: 'e2' }), null).part).not.toHaveProperty('elementId');
    expect(columns()('element').set!(item(), 'e2').part.elementId).toBe('e2');
    expect(columns()('elevation').set!(item({ elevation: 500 }), null).part).not.toHaveProperty('elevation');
    expect(columns()('elevation').set!(item(), 1200).part.elevation).toBe(1200);
    expect(parseCell(columns()('elevation'), '2 ft', item())).toEqual({ ok: true, value: 609.6 });
  });
  it('weight is the sum of the support lines, with their basis', () => {
    const lines = supportLines([
      {
        id: 's1:part',
        source: 'supports',
        sourceId: 's1',
        finishedKg: 300,
        basis: 'saddle plates',
      } as EvaluatedLine,
      { id: 'a', source: 'attachments', sourceId: 's1', finishedKg: 5, basis: '' } as EvaluatedLine,
    ]);
    const w = columns({ lines })('weight');
    expect(w.get(item())).toBe(300);
    expect(w.basis!(item())).toBe('saddle plates');
    expect(w.get({ ...item(), id: 'none' })).toBeNull();
  });
});

describe('kernel diagnostics', () => {
  const d = (over: Partial<Diagnostic>): Diagnostic =>
    ({ severity: 'warning', code: 'c', message: 'm', ...over }) as Diagnostic;
  it('map by item id (expansion) or path (instance lookup) to a cell', () => {
    const items = [item(), { ...item(), id: 's2' }];
    const map = supportDiagnostics(
      [
        d({ message: 'bad input', sourceId: 's1', path: 'inputValues.arc' }),
        d({ message: 'no part', path: 'supports.1.part.partId' }),
        d({ message: 'unknown element', path: 'supports.0.part.elementId' }),
        d({ message: 'info', sourceId: 's1', severity: 'info' }),
        d({ message: 'other', sourceId: 'zzz' }),
      ],
      items,
    );
    expect(map.get('s1')?.get('part')).toBe('bad input');
    expect(map.get('s1')?.get('element')).toBe('unknown element');
    expect(map.get('s2')?.get('part')).toBe('no part');
    expect(map.size).toBe(2);
  });
});

describe('supports saved with an older built-in version', () => {
  const current = part('builtin.saddle-set', [['n_saddles', 2]], { version: '3.0.0' });

  it('are listed, and take the current version without inputs it no longer has', () => {
    const old = item({ inputValues: { n_saddles: 3, k_wear: 0.3 } });
    expect(outdatedSupports([old], [current])).toEqual([{ item: old, part: current }]);
    const next = withCurrentVersion(old, current);
    expect(next.part).toMatchObject({ partVersion: '3.0.0', inputValues: { n_saddles: 3 } });
    expect(next.part.inputValues).not.toHaveProperty('k_wear');
    expect(outdatedSupports([next], [current])).toEqual([]);
  });

  it('leave library and project parts, and unknown parts, alone', () => {
    expect(outdatedSupports([item()], [{ ...current, scope: 'library' }])).toEqual([]);
    expect(outdatedSupports([item()], [])).toEqual([]);
  });
});
