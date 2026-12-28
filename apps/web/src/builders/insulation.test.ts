// Insulation/lining tab model (ADR-0041): "applies to" parsing, preset pickers, required/optional cells and the
// kernel's computed cells.
import {
  buildDatasetIndex,
  type Element,
  type EquipmentResult,
  type InsulationLayer,
  type LiningLayer,
} from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  insulationColumns,
  insulationResults,
  liningColumns,
  liningResults,
  matchPreset,
  newInsulationLayer,
  newLayerRates,
  presetChoices,
  surfaceChoice,
  withSurfaceChoice,
  type InsulationColumnsOptions,
  type LiningColumnsOptions,
  type PresetChoice,
} from './insulation';
import { elementRefs, formatElementSet, parseElementSet } from './sectionTable';

const el = (id: string, type: Element['type'], extra: Partial<Element> = {}): Element => ({
  id,
  type,
  diameterBasis: 'ID',
  diameter: 2000,
  thickness: 12,
  ...extra,
});
const elements = [
  el('sk', 'skirt', { length: 2000 }),
  el('h1', 'head-ellip'),
  el('s1', 'shell', { length: 4000 }),
  el('s2', 'shell', { length: 2000 }),
  el('h2', 'head-ellip'),
];
const refs = elementRefs(elements);

const INSULATION: PresetChoice[] = [
  { key: 'MINERAL WOOL', value: 100 },
  { key: 'CALCIUM SILICATE', value: 240.3 },
];
const CLADDING: PresetChoice[] = [{ key: 'ALUMINIUM 0.032 IN', value: 2.2 }];

const layer: InsulationLayer = {
  id: 'i1',
  elementIds: [],
  kind: 'hot',
  thickness: 50,
  density: 100,
  claddingKgPerM2: 2.2,
  extraPct: 0.1,
};

function ins(over: Partial<InsulationColumnsOptions> = {}) {
  const cols = insulationColumns({
    unitSystem: 'metric',
    elements,
    results: { lines: new Map(), areaM2: new Map() },
    kernel: new Map(),
    insulationPresets: INSULATION,
    claddingPresets: CLADDING,
    ...over,
  });
  return (id: string) => cols.find((c) => c.id === id) as Column<InsulationLayer>;
}

describe('element sets', () => {
  it('labels name the type and the stack position', () => {
    expect(refs.map((r) => r.label)).toEqual([
      'Skirt 1',
      '2:1 ellipsoidal head 2',
      'Shell 3',
      'Shell 4',
      '2:1 ellipsoidal head 5',
    ]);
  });

  it('parse: whole body, positions, ranges, labels and type names; unknown text is refused', () => {
    expect(parseElementSet('', refs)).toEqual({ ok: true, value: null });
    expect(parseElementSet('Whole vessel', refs)).toEqual({ ok: true, value: null });
    expect(parseElementSet('all', refs)).toEqual({ ok: true, value: null });
    expect(parseElementSet('3', refs)).toEqual({ ok: true, value: 's1' });
    expect(parseElementSet('2-4', refs)).toEqual({ ok: true, value: 'h1,s1,s2' });
    expect(parseElementSet('shell 4, Shell 3', refs)).toEqual({ ok: true, value: 's1,s2' });
    expect(parseElementSet('shells', refs)).toEqual({ ok: true, value: 's1,s2' });
    expect(parseElementSet('heads', refs)).toEqual({ ok: true, value: 'h1,h2' });
    expect(parseElementSet('shell; 2', refs)).toEqual({ ok: true, value: 'h1,s1,s2' });
    for (const bad of ['9', '4-2', '0-2', 'tank', 'shell 9']) {
      expect(parseElementSet(bad, refs)).toMatchObject({ ok: false });
    }
  });

  it('format: Whole vessel for none, labels in the order given, an unknown id says so', () => {
    expect(formatElementSet(null, refs)).toBe('Whole vessel');
    expect(formatElementSet('s1,h1', refs)).toBe('Shell 3, 2:1 ellipsoidal head 2');
    expect(formatElementSet('gone', refs)).toBe('No longer there');
  });

  it('the column stores ids; Whole vessel stores an empty list', () => {
    const applies = ins()('applies');
    expect(applies.set!(layer, 's1,s2')).toMatchObject({ elementIds: ['s1', 's2'] });
    expect(applies.set!({ ...layer, elementIds: ['s1'] }, null)).toMatchObject({ elementIds: [] });
    expect(formatCell(applies, layer)).toBe('Whole vessel');
    expect(formatCell(applies, { ...layer, elementIds: ['s2'] })).toBe('Shell 4');
  });
});

describe('presets', () => {
  it('read rows of preset.<group> with their numeric column', () => {
    const index = buildDatasetIndex([
      {
        name: 'preset.insulation',
        version: '1.0.0',
        kind: 'preset',
        source: 'synthetic',
        units: { mass: 'kg' },
        columns: ['key', 'kgPerM3', 'basis'],
        rows: [
          ['MINERAL WOOL WIRED MAT', 100, 'x'],
          ['CELLULAR GLASS', 117, 'x'],
        ],
      },
    ]).index;
    expect(presetChoices(index, 'insulation', 'kgPerM3')).toEqual([
      { key: 'CELLULAR GLASS', value: 117 },
      { key: 'MINERAL WOOL WIRED MAT', value: 100 },
    ]);
    expect(presetChoices(index, 'cladding', 'kgPerM2')).toEqual([]);
    expect(presetChoices(undefined, 'insulation', 'kgPerM3')).toEqual([]);
  });

  it('a value matches a preset to 0.01 %; otherwise Custom', () => {
    expect(matchPreset(INSULATION, 240.3)?.key).toBe('CALCIUM SILICATE');
    expect(matchPreset(INSULATION, 240.4)).toBeUndefined();
    expect(matchPreset(INSULATION, undefined)).toBeUndefined();
  });

  it('pickers write the density / cladding and read Own values when nothing matches', () => {
    const material = ins()('material');
    expect(formatCell(material, layer)).toBe('MINERAL WOOL');
    expect(formatCell(material, { ...layer, density: 123 })).toBe('Own values');
    expect(parseCell(material, 'calcium silicate', layer)).toEqual({ ok: true, value: 'CALCIUM SILICATE' });
    expect(material.set!(layer, 'CALCIUM SILICATE')).toMatchObject({ density: 240.3, thickness: 50 });
    expect(ins()('cladding').set!({ ...layer, claddingKgPerM2: 0 }, 'ALUMINIUM 0.032 IN')).toMatchObject({
      claddingKgPerM2: 2.2,
    });
    expect(material.set!(layer, null)).toBe(layer);
  });

  it('new layers copy the last one, else use the quick-start presets (0 without datasets)', () => {
    expect(
      newLayerRates(
        [{ key: 'MINERAL WOOL WIRED MAT', value: 100 }],
        [{ key: 'ALUMINIUM 0.032 IN', value: 2.2 }],
      ),
    ).toEqual({
      density: 100,
      claddingKgPerM2: 2.2,
    });
    expect(newLayerRates([], [])).toEqual({ density: 0, claddingKgPerM2: 0 });
    expect(newInsulationLayer('n', [], { density: 100, claddingKgPerM2: 2.2 })).toEqual({
      id: 'n',
      elementIds: [],
      kind: 'hot',
      thickness: 50,
      density: 100,
      claddingKgPerM2: 2.2,
      extraPct: 0.1,
    });
    expect(
      newInsulationLayer('n', [{ ...layer, kind: 'cold', thickness: 80 }], {
        density: 1,
        claddingKgPerM2: 1,
      }),
    ).toMatchObject({
      kind: 'cold',
      thickness: 80,
      density: 100,
    });
  });
});

describe('insulation columns', () => {
  it('required numbers refuse empty text and keep the value; negatives are an error; units parse', () => {
    const t = ins()('thickness');
    expect(parseCell(t, '', layer)).toMatchObject({ ok: false });
    expect(t.set!(layer, null)).toBe(layer);
    expect(validateCell(t, { ...layer, thickness: -1 }, [])).toBe('Cannot be negative.');
    expect(parseCell(t, '2 in', layer)).toEqual({ ok: true, value: 50.8 });
    expect(parseCell(ins()('claddingKg'), '2.2', layer)).toEqual({ ok: true, value: 2.2 });
  });

  it('extra is stored as a fraction and shown in percent', () => {
    const extra = ins()('extra');
    expect(extra.get(layer)).toBe(10);
    expect(extra.set!(layer, 15)).toMatchObject({ extraPct: 0.15 });
    expect(validateCell(extra, { ...layer, extraPct: 1.5 }, [])).toBe('Must be at most 100');
  });

  it('kernel diagnostics on the element list show on the applies cell', () => {
    const kernel = new Map([['i1', new Map([['elementIds.1', 'element gone is not in the body']])]]);
    expect(validateCell(ins({ kernel })('applies'), layer, [])).toBe('element gone is not in the body');
  });

  it('computed cells read the kernel; the insulation line area is the insulation primitive, not the line total', () => {
    const result = {
      lines: [
        {
          id: 'i1:insulation',
          source: 'insulation',
          sourceId: 'i1',
          finishedKg: 321.5,
          areaM2: 24.6,
          basis: 'area…',
        },
      ],
      primitives: [
        { lineId: 'i1:insulation', id: 'i1:insulation:insulation', areaM2: 12.3 },
        { lineId: 'i1:insulation', id: 'i1:insulation:cladding', areaM2: 12.3 },
      ],
    } as unknown as EquipmentResult;
    const cols = ins({ results: insulationResults(result) });
    expect(cols('area').get(layer)).toBe(12.3);
    expect(cols('weight').get(layer)).toBe(321.5);
    expect(cols('weight').basis?.(layer)).toBe('area…');
    expect(formatCell(ins()('weight'), layer)).toBe('—');
  });
});

describe('lining columns', () => {
  const lining: LiningLayer = { id: 'l1', elementIds: [] };
  function lin(over: Partial<LiningColumnsOptions> = {}) {
    const cols = liningColumns({
      unitSystem: 'metric',
      elements,
      results: { lines: new Map(), areaM2: new Map() },
      kernel: new Map(),
      plateSpecs: [
        {
          id: 'sa-240-316l',
          name: 'SA-240 316L',
          familyId: 'ss316',
          form: 'plate',
          aliases: [],
          scope: 'builtin',
        },
      ],
      ...over,
    });
    return (id: string) => cols.find((c) => c.id === id) as Column<LiningLayer>;
  }

  it('optional numbers: clearing removes the key', () => {
    const th = lin()('thickness');
    expect(th.set!({ ...lining, thickness: 3 }, null)).not.toHaveProperty('thickness');
    expect(th.set!(lining, 3)).toMatchObject({ thickness: 3 });
  });

  it('a layer without a usable rate shows the message on the rate cells; a complete one does not', () => {
    const rate = 'Give a thickness with a density or material, or a mass per area.';
    expect(validateCell(lin()('thickness'), lining, [])).toBe(rate);
    expect(validateCell(lin()('thickness'), { ...lining, thickness: 3 }, [])).toBe(rate);
    expect(validateCell(lin()('thickness'), { ...lining, thickness: 3, density: 7000 }, [])).toBeUndefined();
    expect(validateCell(lin()('kgPerM2'), { ...lining, kgPerM2: 20 }, [])).toBeUndefined();
    expect(
      validateCell(lin()('density'), { ...lining, thickness: 3, materialSpecId: 'sa-240-316l' }, []),
    ).toBeUndefined();
  });

  it('material: set, clear, and a dash when empty', () => {
    const m = lin()('material');
    expect(formatCell(m, lining)).toBe('—');
    expect(m.set!(lining, 'sa-240-316l')).toMatchObject({ materialSpecId: 'sa-240-316l' });
    expect(m.set!({ ...lining, materialSpecId: 'x' }, null)).not.toHaveProperty('materialSpecId');
  });

  it('computed cells read the lining primitive area and the line weight', () => {
    const result = {
      lines: [
        { id: 'l1:lining', source: 'lining', sourceId: 'l1', finishedKg: 226.2, basis: 'inside area…' },
      ],
      primitives: [{ lineId: 'l1:lining', id: 'l1:lining:lining', areaM2: 9.42 }],
    } as unknown as EquipmentResult;
    const cols = lin({ results: liningResults(result) });
    expect(cols('area').get(lining)).toBe(9.42);
    expect(cols('weight').get(lining)).toBe(226.2);
  });
});

describe('tank surfaces (ADR-0076, ADR-0078)', () => {
  it('omitted or both surfaces read as both; one surface reads as itself', () => {
    expect(surfaceChoice(layer)).toBe('both');
    expect(surfaceChoice({ tankSurfaces: ['shell', 'roof'] })).toBe('both');
    expect(surfaceChoice({ tankSurfaces: ['roof', 'shell'] })).toBe('both');
    expect(surfaceChoice({ tankSurfaces: ['shell'] })).toBe('shell');
    expect(surfaceChoice({ tankSurfaces: ['roof'] })).toBe('roof');
  });

  it('writing both removes the key; a single surface stores it', () => {
    const shell = withSurfaceChoice(layer, 'shell');
    expect(shell.tankSurfaces).toEqual(['shell']);
    expect('tankSurfaces' in withSurfaceChoice(shell, 'both')).toBe(false);
    expect(withSurfaceChoice(shell, 'roof').tankSurfaces).toEqual(['roof']);
  });

  it('a tank replaces Applies to with the surfaces select; the cell round-trips through the row', () => {
    const col = ins({ tank: true })('applies');
    expect(col.header).toBe('Covers');
    expect(formatCell(col, layer)).toBe('Shell and roof');
    const next = parseCell(col, 'shell only', layer);
    expect(next.ok).toBe(true);
    const written = col.set!(layer, next.ok ? next.value : null);
    expect(written.tankSurfaces).toEqual(['shell']);
    expect(formatCell(col, written)).toBe('Shell only');
    // 'both' goes back to the default: no key.
    expect('tankSurfaces' in col.set!(written, 'both')).toBe(false);
  });

  it('the kernel message on tankSurfaces (a roof without geometry) shows on the cell', () => {
    const kernel = new Map([['i1', new Map([['tankSurfaces', 'roof has no area']])]]);
    const col = ins({ tank: true, kernel })('applies');
    expect(validateCell(col, layer, [layer])).toBe('roof has no area');
  });

  it('a vessel keeps the element list', () => {
    expect(ins()('applies').header).toBe('Applies to');
  });
});
