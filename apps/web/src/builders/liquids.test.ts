// Liquids, hydrotest and displacement tab model (ADR-0035): row <-> spec, exclusive level fields, kernel
// diagnostics by cell, kernel lines by row. Values are the kernel's; expected numbers are hand-derived.
import type { Compartment, Diagnostic, EquipmentResult, EvaluatedLine } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  WHOLE,
  displacerRows,
  hydrotestColumns,
  hydrotestDiagnostics,
  levelRangeText,
  liquidColumns,
  liquidDiagnostics,
  liquidLines,
  newLiquid,
  scopeOptions,
  specId,
  sumKg,
  sumVolume,
  testWaterLines,
  toHydrotest,
  toHydrotestRow,
  toRow,
  toSpec,
  type HydrotestRow,
  type LiquidRow,
} from './liquids';

// Horizontal 1000 ID × 2000: levels 0…1000 mm, full π/2 m³.
const comp: Compartment = {
  fullVolumeM3: Math.PI / 2,
  levelRangeMm: { min: 0, max: 1000 },
  volumeAtLevelM3: () => 0,
};
const line = (id: string, over: Partial<EvaluatedLine> = {}): EvaluatedLine =>
  ({
    id,
    source: 'liquid',
    label: id,
    category: 'liquid',
    primitives: [],
    flags: {},
    finishedKg: 100,
    basis: `basis ${id}`,
    buckets: {},
    allowancePct: 0,
    ...over,
  }) as unknown as EvaluatedLine;

function cols(over: Partial<Parameters<typeof liquidColumns>[0]> = {}) {
  const all = liquidColumns({
    unitSystem: 'metric',
    scopes: scopeOptions([{ id: 'e1', type: 'shell', diameterBasis: 'ID', diameter: 1000, thickness: 10 }]),
    exchanger: false,
    compartment: () => comp,
    lines: new Map(),
    kernel: new Map(),
    ...over,
  });
  return (id: string) => all.find((c) => c.id === id) as Column<LiquidRow>;
}

describe('liquid rows', () => {
  it('row ids are not part of the model spec and are stable per spec object', () => {
    const spec = { density: 800, levelMm: 400 };
    const row = toRow(spec, 'r1');
    expect(toSpec(row)).toEqual(spec);
    expect(specId(spec, () => 'a')).toBe('a');
    expect(specId(spec, () => 'b')).toBe('a');
  });

  it('a new liquid continues from the last row (side and density) else 1000 kg/m³', () => {
    expect(newLiquid('n', [])).toEqual({ id: 'n', density: 1000 });
    expect(newLiquid('n', [{ id: 'x', density: 850, side: 'shell', levelMm: 5 }])).toEqual({
      id: 'n',
      density: 850,
      side: 'shell',
    });
  });

  it('level in mm and level in % exclude each other', () => {
    const c = cols();
    let row: LiquidRow = { id: 'r', density: 800, levelPct: 0.5 };
    row = c('levelMm').set!(row, 400);
    expect(row).toEqual({ id: 'r', density: 800, levelMm: 400 });
    row = c('levelPct').set!(row, 75);
    expect(row).toEqual({ id: 'r', density: 800, levelPct: 0.75 });
    row = c('levelPct').set!(row, null);
    expect(row).toEqual({ id: 'r', density: 800 });
  });

  it('percent shows and parses as 0 to 100; out of range is a cell error', () => {
    const pct = cols()('levelPct');
    const row: LiquidRow = { id: 'r', density: 1, levelPct: 0.6 };
    expect(formatCell(pct, row)).toBe('60');
    expect(parseCell(pct, '45 %', row)).toEqual({ ok: true, value: 45 });
    expect(parseCell(pct, '', row)).toEqual({ ok: true, value: null });
    expect(validateCell(pct, { ...row, levelPct: 1 }, [])).toBeUndefined();
    expect(pct.validate!(120, row, [row])).toMatch(/0 and 100/);
  });

  it('scope: whole vessel or one element; clearing returns to the whole vessel', () => {
    const c = cols()('scope');
    const row: LiquidRow = { id: 'r', density: 1 };
    expect(formatCell(c, row)).toBe('Whole vessel');
    const el = c.set!(row, 'e1');
    expect(el.elementId).toBe('e1');
    expect(formatCell(c, el)).toMatch(/Element 1/);
    expect(c.set!(el, WHOLE)).toEqual(row);
  });

  it('density must be positive', () => {
    const d = cols()('density');
    const row: LiquidRow = { id: 'r', density: 0 };
    expect(validateCell(d, row, [row])).toMatch(/more than 0/);
    expect(validateCell(d, { ...row, density: 850 }, [])).toBeUndefined();
  });

  it('the level cell explains the valid range from the kernel compartment', () => {
    const level = cols()('levelMm');
    expect(level.basis?.({ id: 'r', density: 1 })).toMatch(/0 to 1000 mm/);
    const none = cols({ compartment: () => undefined })('levelMm');
    expect(none.basis?.({ id: 'r', density: 1 })).toMatch(/volume of this equipment is not known/);
  });

  it('computed volume and mass read the kernel line of the row', () => {
    const c = cols({ lines: new Map([['r', line('eq:liquid:0', { finishedKg: 1234.5, volumeM3: 1.5 })]]) });
    const row: LiquidRow = { id: 'r', density: 823 };
    expect(formatCell(c('volume'), row)).toBe('1.500');
    expect(formatCell(c('mass'), row)).toContain('1');
    expect(c('mass').basis?.(row)).toBe('basis eq:liquid:0');
    expect(formatCell(c('mass'), { ...row, id: 'other' })).toBe('—');
  });

  it('name: what is stored, trimmed; blank removes the key (LiquidSpec.label, ADR-0084)', () => {
    const c = cols()('label');
    const row: LiquidRow = { id: 'r', density: 1200 };
    expect(c.header).toBe('Name');
    expect(c.set!(row, '  Cement ')).toEqual({ ...row, label: 'Cement' });
    expect(c.set!({ ...row, label: 'Cement' }, '  ')).toEqual(row);
    expect(c.set!({ ...row, label: 'Cement' }, null)).toEqual(row);
  });

  it('a silo says bulk density and stored instead of density and liquid (ADR-0084)', () => {
    expect(cols()('density').header).toBe('Density');
    expect(cols()('mass').header).toBe('Liquid');
    expect(cols({ stored: true })('density').header).toBe('Bulk density');
    expect(cols({ stored: true })('mass').header).toBe('Stored');
  });

  it('the side column exists for exchangers only', () => {
    expect(cols()('side')).toBeUndefined();
    const side = cols({ exchanger: true })('side');
    expect(side.set!({ id: 'r', density: 1 }, 'tube').side).toBe('tube');
  });

  it('kernel diagnostics land on the row and field by index', () => {
    const ds: Diagnostic[] = [
      {
        severity: 'warning',
        code: 'liquid.level-out-of-range',
        message: 'clamped',
        path: 'liquids[1].levelMm',
      },
      {
        severity: 'error',
        code: 'liquid.compartment-missing',
        message: 'gone',
        path: 'liquids[0].elementId',
      },
      { severity: 'info', code: 'liquid.level-missing', message: 'full', path: 'liquids[2]' },
      { severity: 'error', code: 'x', message: 'not ours', path: 'nozzles.0' },
    ];
    const m = liquidDiagnostics(ds);
    expect(m.get(1)?.get('levelMm')).toBe('clamped');
    expect(m.get(0)?.get('elementId')).toBe('gone');
    expect(m.has(2)).toBe(false);
    expect(m.size).toBe(2);
    const c = cols({ kernel: new Map([['r', new Map([['levelMm', 'clamped']])]]) });
    const row: LiquidRow = { id: 'r', density: 1, levelMm: 5000 };
    expect(validateCell(c('levelMm'), row, [row])).toBe('clamped');
  });
});

describe('result lookups', () => {
  const result = {
    equipmentId: 'eq',
    lines: [
      line('eq:e1:element', { source: 'elements' }),
      line('eq:liquid:0', { finishedKg: 500, volumeM3: 0.5 }),
      line('eq:liquid:1', { finishedKg: 250, volumeM3: 0.25 }),
      line('eq:test-water:shop:shell', { finishedKg: 1000, volumeM3: 1 }),
      line('eq:test-water:shop:tube', { finishedKg: 200, volumeM3: 0.2 }),
      line('eq:test-water:site', { finishedKg: 900, volumeM3: 0.9 }),
      line('t1', {
        source: 'internals',
        label: 'Tray 1',
        flags: { installedDuringTest: true, shopFitted: false },
      }),
      line('t2', { source: 'internals', label: 'Tray 2', flags: { installedDuringTest: true } }),
      line('p1', { source: 'internals', flags: {} }),
    ],
    primitives: [
      { lineId: 't1', id: 'a', kind: 'plate', qty: 1, finishedKg: 1, solidVolumeM3: 0.01, basis: '' },
      { lineId: 't1', id: 'b', kind: 'plate', qty: 1, finishedKg: 1, solidVolumeM3: 0.02, basis: '' },
    ],
    diagnostics: [],
    weights: {},
  } as unknown as EquipmentResult;

  it('liquid lines by index, test water by test (one line per exchanger side)', () => {
    expect([...liquidLines(result, 'eq').keys()]).toEqual([0, 1]);
    const w = testWaterLines(result, 'eq');
    expect(w.shop).toHaveLength(2);
    expect(w.site).toHaveLength(1);
    expect(sumKg(w.shop)).toBe(1200); // 1000 + 200
    expect(sumVolume(w.shop)).toBeCloseTo(1.2, 12); // 1 + 0.2
    expect(sumVolume([line('x')])).toBeUndefined();
  });

  it('displacers are the lines flagged installed during test, with the kernel material volume', () => {
    const rows = displacerRows(result);
    expect(rows.map((r) => r.id)).toEqual(['t1', 't2']);
    expect(rows[0]).toMatchObject({ shopFitted: false, volumeM3: 0.03 }); // 0.01 + 0.02
    expect(rows[1]).toMatchObject({ shopFitted: true, volumeM3: undefined });
  });

  it('the kernel’s displacedM3 wins (exchanger tubes displace their outside volume, KERNEL §6.6)', () => {
    const withDisplaced = {
      ...result,
      lines: result.lines.map((l) => (l.id === 't2' ? { ...l, displacedM3: 0.168 } : l)),
    } as EquipmentResult;
    const rows = displacerRows(withDisplaced);
    expect(rows[1]).toMatchObject({ id: 't2', volumeM3: 0.168 });
    expect(rows[0]).toMatchObject({ volumeM3: 0.03 });
  });
});

describe('hydrotest row', () => {
  const water = {
    shop: [line('s', { finishedKg: 1000, volumeM3: 1 })],
    site: [line('t', { finishedKg: 800, volumeM3: 0.8 })],
  };
  function h(over: Partial<Parameters<typeof hydrotestColumns>[0]> = {}) {
    const all = hydrotestColumns({
      unitSystem: 'metric',
      densityInForce: 1000,
      ...water,
      rangeText: 'range text',
      kernel: new Map(),
      ...over,
    });
    return (id: string) => all.find((c) => c.id === id) as Column<HydrotestRow>;
  }
  const base: HydrotestRow = toHydrotestRow({ shopFill: 'full', siteFill: 'full' });

  it('round trips without the row id', () => {
    expect(toHydrotest(base)).toEqual({ shopFill: 'full', siteFill: 'full' });
  });

  it('site fill back to full drops the level; optional cells cleared remove the key', () => {
    const lvl = { ...base, siteFill: 'level' as const, levelMm: 1500, densityOverride: 1025 };
    expect(h()('siteFill').set!(lvl, 'full')).toEqual({ ...base, densityOverride: 1025 });
    expect(h()('densityOverride').set!(lvl, null)).not.toHaveProperty('densityOverride');
    expect(h()('levelMm').set!(base, 800)).toMatchObject({ levelMm: 800 });
    expect(h()('shopFill').set!(base, 'none').shopFill).toBe('none');
  });

  it('a level with a full site test is an error; the level cell shows the valid range', () => {
    const row = { ...base, levelMm: 500 };
    expect(validateCell(h()('levelMm'), row, [row])).toMatch(/site test is full/);
    expect(h()('levelMm').basis?.(base)).toBe('range text');
  });

  it('water cells are the kernel lines: shop 1000 kg, site 800 kg, 0.8 m³', () => {
    expect(h()('shopKg').get(base)).toBe(1000);
    expect(h()('siteKg').get(base)).toBe(800);
    expect(h()('siteM3').get(base)).toBe(0.8);
    expect(h({ shop: [] })('shopKg').get(base)).toBeNull();
  });

  it('kernel hydrotest diagnostics by field', () => {
    const m = hydrotestDiagnostics([
      {
        severity: 'warning',
        code: 'hydrotest.level-missing',
        message: 'no level',
        path: 'hydrotest.levelMm',
      },
      { severity: 'info', code: 'i', message: 'i', path: 'hydrotest.shopFill' },
    ]);
    expect([...m]).toEqual([['levelMm', 'no level']]);
    const col = h({ kernel: m })('levelMm');
    const row = { ...base, siteFill: 'level' as const };
    expect(validateCell(col, row, [row])).toBe('no level');
  });
});

describe('level range hint (ADR-0075)', () => {
  it('a vessel states its range only', () => {
    expect(levelRangeText(comp, 'metric')).toMatch(/^Valid level 0 to 1000 mm, from the bottom tangent line/);
    expect(levelRangeText(comp, 'metric')).not.toMatch(/roof|Full is/);
  });

  it('a tank adds where stated levels end in the roof space and what full is', () => {
    // Shell 12 000, cone rise 625: levels to 12 625 count the roof space; full is the shell top.
    const tank: Compartment = {
      ...comp,
      levelRangeMm: { min: 0, max: 12000 },
      maxLevelMm: 12625,
      fullLevelMm: 12000,
    };
    const text = levelRangeText(tank, 'metric');
    expect(text).toMatch(/Valid level 0 to 12000 mm/);
    expect(text).toMatch(/up to 12625 mm counts the roof space/);
    expect(text).toMatch(/Full is the top of the shell, 12000 mm\./);
  });

  it('a compartment whose max equals its range adds nothing about a roof; no compartment says so', () => {
    expect(levelRangeText({ ...comp, maxLevelMm: 1000 }, 'metric')).not.toMatch(/roof space/);
    expect(levelRangeText(undefined, 'metric')).toMatch(/volume of this equipment is not known/);
  });
});
