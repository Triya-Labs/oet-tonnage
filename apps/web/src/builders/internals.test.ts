// Internals tab model (ADR-0034): kind changes, optional cells, kernel cells and diagnostics by item.
import type { Element, InternalItem, Part } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  NEW_BED_HEIGHT_MM,
  NEW_TRAY_SPACING_MM,
  internalColumns,
  internalDiagnostics,
  internalParts,
  newInternal,
  withKind,
  type PresetLists,
} from './internals';

const presets: PresetLists = {
  trays: ['GENERIC'],
  packing: ['PALL RING 15 METAL', 'PALL RING 25 METAL'],
  demister: ['METAL MESH 80'],
};
const shell: Element = {
  id: 'e1',
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1800,
  thickness: 10,
  length: 6000,
};
const trays: InternalItem = newInternal('i1');
const packing: InternalItem = {
  id: 'i2',
  kind: 'packing',
  presetId: 'PALL RING 15 METAL',
  bedHeight: 3000,
};

const part = (over: Partial<Part>): Part => ({
  id: 'builtin.internal-dome',
  name: 'Internal dome with hole',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [
    { name: 'D', unit: 'mm', default: 2000, binding: 'shell.ID' },
    { name: 'd_hole', unit: 'mm', default: 300 },
  ],
  primitives: [],
  category: 'welded-internal',
  tags: ['internal'],
  ...over,
});
const dome = part({});
const lug = part({ id: 'builtin.lifting-lug', name: 'Lifting lug', tags: ['attachment'] });
const own = part({ id: 'refcase-vortex-breaker', name: 'Vortex breaker', scope: 'project', tags: [] });
const dome2 = part({ version: '1.1.0' });
const PARTS = [dome, lug, dome2, own];
const breaker: InternalItem = {
  id: 'i3',
  kind: 'part',
  part: { partId: 'refcase-vortex-breaker', partVersion: '1.0.0', qty: 1 },
};

function cols(lines = new Map<string, { kg: number; labels: string[] }>()) {
  const c = internalColumns({
    unitSystem: 'metric',
    elements: [shell],
    presets,
    plateSpecs: [],
    parts: PARTS,
    lines,
    kernel: new Map(),
  });
  return (id: string) => c.find((x) => x.id === id) as Column<InternalItem>;
}

describe('internal rows', () => {
  it('a new row is one tray at the first tangent line', () => {
    expect(trays).toEqual({
      id: 'i1',
      kind: 'trays',
      trayType: 'sieve',
      bottomElevation: 0,
      topElevation: 0,
      spacing: NEW_TRAY_SPACING_MM,
    });
  });

  it('changing the kind keeps id, flags and element, and drops the rest', () => {
    const t: InternalItem = {
      ...trays,
      shopFitted: false,
      elementId: 'e1',
      bottomElevation: 500,
    } as InternalItem;
    const p = withKind(t, 'packing', presets);
    expect(p).toEqual({
      id: 'i1',
      kind: 'packing',
      shopFitted: false,
      presetId: 'PALL RING 15 METAL',
      elementId: 'e1',
      bedHeight: NEW_BED_HEIGHT_MM,
      bottomElevation: 500,
    });
    expect(withKind(p, 'demister', presets)).toEqual({
      id: 'i1',
      kind: 'demister',
      shopFitted: false,
      presetId: 'METAL MESH 80',
      elementId: 'e1',
    });
    expect(withKind(p, 'packing', presets)).toBe(p);
  });
});

describe('internal columns', () => {
  it('a value in a column the kind does not use is an error', () => {
    expect(
      validateCell(cols()('bedHeight'), { ...trays, bedHeight: 10 } as unknown as InternalItem, []),
    ).toBe('A trays has no bed height; clear it.');
    expect(validateCell(cols()('bedHeight'), trays, [])).toBeUndefined();
  });

  it('required numbers: clearing writes 0 and shows the error; optional ones drop the key', () => {
    const spacing = cols()('spacing');
    const cleared = spacing.set!(trays, null);
    expect(cleared).toMatchObject({ spacing: 0 });
    expect(validateCell(spacing, cleared, [])).toBe('Must be more than 0.');
    const count = cols()('count');
    const withCount = count.set!(trays, 8);
    expect(withCount).toMatchObject({ count: 8 });
    expect(count.set!(withCount, null)).not.toHaveProperty('count');
    expect(formatCell(count, trays)).toBe('auto');
    // 1.2 m typed in a metric project is 1200 mm; elevations may be 0.
    expect(parseCell(spacing, '1.2 m', trays)).toEqual({ ok: true, value: 1200 });
    expect(validateCell(cols()('bottomElevation'), trays, [])).toBeUndefined();
  });

  it('presets must belong to the row kind', () => {
    const p = cols()('presetId');
    expect(validateCell(p, { ...packing, presetId: 'METAL MESH 80' } as InternalItem, [])).toBe(
      'Not a packing preset.',
    );
    expect(validateCell(p, packing, [])).toBeUndefined();
    // Trays may leave it empty (kernel default GENERIC).
    expect(validateCell(p, trays, [])).toBeUndefined();
    expect(formatCell(p, trays)).toBe('GENERIC (default)');
  });

  it('flags: absent shopFitted reads as shop-fitted; unchecking stores false', () => {
    const f = cols()('shopFitted');
    expect(f.get(trays)).toBe(true);
    const site = f.set!(trays, false);
    expect(site).toMatchObject({ shopFitted: false });
    expect(f.get(site)).toBe(false);
    expect(f.set!(site, true)).not.toHaveProperty('shopFitted');
    const test = cols()('installedDuringTest');
    expect(test.get(trays)).toBe(false);
    expect(test.set!(trays, true)).toMatchObject({ installedDuringTest: true });
  });

  it('tray support ring: unchecked is stored as false, checked removes the key', () => {
    const r = cols()('supportRing');
    const off = r.set!(trays, false);
    expect(off).toMatchObject({ supportRing: false });
    expect(r.set!(off, true)).not.toHaveProperty('supportRing');
    expect(r.get(packing)).toBeNull();
  });

  it('packing grid and hold-down rates live in their sub-items and keep a preset reference', () => {
    const g = cols()('gridKgPerM2');
    const withGrid = g.set!(packing, 25);
    expect(withGrid).toMatchObject({ supportGrid: { kgPerM2: 25 } });
    expect(g.get(withGrid)).toBe(25);
    expect(g.set!(withGrid, null)).not.toHaveProperty('supportGrid');
    const keep = { ...packing, supportGrid: { presetId: 'X', kgPerM2: 25 } } as InternalItem;
    expect(g.set!(keep, null)).toMatchObject({ supportGrid: { presetId: 'X' } });
  });

  it('weight is the sum of the item lines, with their labels as the basis', () => {
    const w = cols(
      new Map([['i1', { kg: 1234.5, labels: ['Trays (sieve) × 10', 'Tray support rings × 10'] }]]),
    )('weight');
    expect(w.get(trays)).toBe(1234.5);
    expect(w.basis!(trays)).toBe('Trays (sieve) × 10; Tray support rings × 10');
    expect(w.get(packing)).toBeNull();
  });

  it('kernel diagnostics land on the item and column', () => {
    const d = internalDiagnostics(
      [
        {
          severity: 'error',
          code: 'internals.range-invalid',
          message: 'top below bottom',
          path: 'internals.0.topElevation',
        },
        {
          severity: 'warning',
          code: 'internals.rate-missing',
          message: 'grid rate',
          path: 'internals.1.supportGrid',
        },
        { severity: 'info', code: 'x', message: 'ignored', path: 'internals.1.presetId' },
        { severity: 'error', code: 'y', message: 'elsewhere', path: 'platforms.0.presetId' },
      ],
      [trays, packing],
    );
    expect(d.get('i1')?.get('topElevation')).toBe('top below bottom');
    expect(d.get('i2')?.get('gridKgPerM2')).toBe('grid rate');
    expect(d.size).toBe(2);
  });
});

describe('part rows (ADR-0054)', () => {
  it('offers parts tagged internal and every project part, one option per id', () => {
    expect(internalParts(PARTS).map((p) => `${p.id}@${p.version}`)).toEqual([
      'builtin.internal-dome@1.0.0',
      'builtin.internal-dome@1.1.0',
      'refcase-vortex-breaker@1.0.0',
    ]);
    const options = cols()('part').options!.map((o) => o.value);
    expect(options).toEqual(['builtin.internal-dome', 'refcase-vortex-breaker']);
  });

  it('kind → Library part points the row at the first offered part, keeping id, flags and element', () => {
    const t = { ...trays, installedDuringTest: true, elementId: 'e1' } as InternalItem;
    expect(cols()('kind').set!(t, 'part')).toEqual({
      id: 'i1',
      kind: 'part',
      installedDuringTest: true,
      part: { partId: 'builtin.internal-dome', partVersion: '1.0.0', qty: 1, elementId: 'e1' },
    });
    // Without a part to point to the row is unchanged; back to trays keeps the element.
    expect(withKind(trays, 'part', presets)).toBe(trays);
    expect(withKind(cols()('kind').set!(t, 'part'), 'trays', presets)).toMatchObject({
      kind: 'trays',
      elementId: 'e1',
      installedDuringTest: true,
    });
  });

  it('Part picks the newest version, keeps inputs the new part has, and names a missing part', () => {
    const c = cols()('part');
    const withInputs: InternalItem = {
      ...breaker,
      part: { ...breaker.part, inputValues: { d_hole: 2000, NPS: 8 } },
    };
    expect(c.set!(withInputs, 'builtin.internal-dome')).toEqual({
      ...breaker,
      part: { partId: 'builtin.internal-dome', partVersion: '1.1.0', qty: 1, inputValues: { d_hole: 2000 } },
    });
    expect(formatCell(c, breaker)).toBe('Vortex breaker');
    expect(validateCell(c, breaker, [])).toBeUndefined();
    const gone: InternalItem = { ...breaker, part: { ...breaker.part, partId: 'acme.gone' } };
    expect(validateCell(c, gone, [])).toBe('Part acme.gone is not in the library or the project.');
    expect(validateCell(c, trays, [])).toBeUndefined();
  });

  it('Inputs: name=value text over the part inputs; unknown names are refused; not used by trays', () => {
    const c = cols()('inputs');
    const row: InternalItem = { ...breaker, part: { ...breaker.part, partId: 'builtin.internal-dome' } };
    expect(parseCell(c, 'D_HOLE=2000', row)).toEqual({ ok: true, value: 'd_hole=2000' });
    const set = c.set!(row, 'd_hole=2000');
    expect(set).toEqual({ ...row, part: { ...row.part, inputValues: { d_hole: 2000 } } });
    expect(formatCell(c, set)).toBe('d_hole=2000');
    expect(c.set!(set, null)).toEqual(row);
    expect(parseCell(c, 'R=8000', row)).toMatchObject({ ok: false });
    expect(validateCell(c, trays, [])).toBeUndefined();
  });

  it('count is the instance qty (never below 1); element and EL live on the part instance', () => {
    const count = cols()('count');
    expect(count.get(breaker)).toBe(1);
    expect(count.set!(breaker, 2)).toMatchObject({ part: { qty: 2 } });
    expect(count.set!(breaker, null)).toMatchObject({ part: { qty: 1 } });
    const el = cols()('elevation');
    const placed = el.set!(breaker, -900);
    expect(placed).toMatchObject({ part: { elevation: -900 } });
    expect(el.get(placed)).toBe(-900);
    expect(el.set!(placed, null)).toEqual(breaker);
    expect(validateCell(el, placed, [])).toBeUndefined();
    const on = cols()('elementId').set!(breaker, 'e1');
    expect(on).toMatchObject({ part: { elementId: 'e1' } });
    expect(cols()('elementId').set!(on, null)).toEqual(breaker);
    // Trays still refuse an EL.
    expect(validateCell(el, { ...trays, elevation: 5 } as unknown as InternalItem, [])).toBe(
      'A trays has no el; clear it.',
    );
  });

  it('kernel diagnostics of a part instance land on the Part cell', () => {
    const d = internalDiagnostics(
      [{ severity: 'error', code: 'part.not-found', message: 'no part', path: 'internals.0.part.partId' }],
      [breaker],
    );
    expect(d.get('i3')?.get('part')).toBe('no part');
  });
});
