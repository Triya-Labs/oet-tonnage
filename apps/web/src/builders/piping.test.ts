// Piping tab model (ADR-0040): kind changes, new rows, column read/write/validation and the kernel's computed
// cells. Weights and lengths are the kernel's (tested in core); here only what the table does with them.
import { buildDatasetIndex, type Element, type EquipmentResult, type PipingItem } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  NEW_COIL_TURNS,
  NEW_RUN_LENGTH_MM,
  newPipingRow,
  pipingColumns,
  pipingDiagnostics,
  pipingResults,
  scheduleOptions,
  withKind,
  type PipingColumnsOptions,
} from './piping';
import { parseNps } from './pipeSize';
import { formatNps } from './sectionTable';

const shell: Element = {
  id: 'sh',
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 2000,
  thickness: 10,
  length: 4000,
};
const run: PipingItem = {
  id: 'r1',
  kind: 'run',
  location: 'internal',
  shopFitted: true,
  nps: 6,
  schedule: '40',
  length: 3000,
  fittings: { elbow90: 2, tee: 1 },
};
const coil: PipingItem = {
  id: 'c1',
  kind: 'coil',
  location: 'internal',
  shopFitted: true,
  nps: 2,
  schedule: '40',
  meanDiameter: 1600,
  turns: 10,
};

function columns(over: Partial<PipingColumnsOptions> = {}) {
  const cols = pipingColumns({
    unitSystem: 'metric',
    scheduleOptions: scheduleOptions(undefined),
    pipeSpecs: [
      { id: 'sa-106-b', name: 'SA-106 Gr.B', familyId: 'cs', form: 'pipe', aliases: [], scope: 'builtin' },
    ],
    formDefaultName: 'SA-106 Gr.B',
    elements: [shell],
    results: { lengthM: new Map(), lines: new Map(), fluid: new Map() },
    kernel: new Map(),
    ...over,
  });
  return (id: string) => cols.find((c) => c.id === id) as Column<PipingItem>;
}

describe('NPS text', () => {
  it('parses sizes and fractions', () => {
    for (const [text, n] of [
      ['6', 6],
      ['6"', 6],
      ['NPS 6', 6],
      ['3/4', 0.75],
      ['1-1/2', 1.5],
      ['1 1/4', 1.25],
      ['0.5', 0.5],
    ] as const) {
      expect(parseNps(text)).toBeCloseTo(n, 9);
    }
    expect(parseNps('six')).toBeUndefined();
  });
  it('formats like the datasets', () => {
    expect([6, 0.75, 1.5, 1.25, 0.125, 2].map(formatNps)).toEqual(['6', '3/4', '1-1/2', '1-1/4', '1/8', '2']);
  });
});

describe('piping rows', () => {
  it('changing the kind drops fields the new kind does not use and fills what it needs', () => {
    const toCoil = withKind(run, 'coil', [shell]);
    expect(toCoil).toEqual({
      id: 'r1',
      kind: 'coil',
      location: 'internal',
      shopFitted: true,
      nps: 6,
      schedule: '40',
      meanDiameter: 1600, // 0.8 × first shell ID 2000
      turns: NEW_COIL_TURNS,
    });
    expect(withKind(coil, 'run')).toEqual({
      id: 'c1',
      kind: 'run',
      location: 'internal',
      shopFitted: true,
      nps: 2,
      schedule: '40',
      length: NEW_RUN_LENGTH_MM,
    });
    const limpet = withKind({ ...coil, fluidDensity: 800, elementId: 'sh' }, 'limpet');
    expect(limpet).toMatchObject({ kind: 'limpet', meanDiameter: 1600, fluidDensity: 800, elementId: 'sh' });
    expect(withKind(coil, 'coil')).toBe(coil);
  });

  it('a new row copies the last row (pipe size, location) and its kind when it is a coil', () => {
    expect(newPipingRow('n', [], [shell])).toMatchObject({
      kind: 'run',
      nps: 2,
      schedule: '40',
      length: 1000,
    });
    expect(newPipingRow('n', [run], [shell])).toMatchObject({ kind: 'run', nps: 6, schedule: '40' });
    expect(newPipingRow('n', [coil], [shell])).toMatchObject({
      kind: 'coil',
      nps: 2,
      meanDiameter: 1600,
      turns: 10,
    });
  });
});

describe('piping columns', () => {
  it('kind cells take names and aliases', () => {
    const kind = columns()('kind');
    expect(parseCell(kind, 'limpet', run)).toEqual({ ok: true, value: 'limpet' });
    expect(parseCell(kind, 'Half pipe', run)).toEqual({ ok: true, value: 'limpet' });
    expect(kind.set!(run, 'coil')).toEqual(withKind(run, 'coil', [shell]));
    expect(formatCell(kind, coil)).toBe('Helical coil');
  });

  it('NPS cells accept fractions and refuse empty or non-sizes', () => {
    const nps = columns()('nps');
    expect(parseCell(nps, '1-1/2', run)).toEqual({ ok: true, value: 1.5 });
    expect(parseCell(nps, '', run)).toMatchObject({ ok: false });
    expect(parseCell(nps, 'abc', run)).toMatchObject({ ok: false });
    expect(formatCell(nps, { ...run, nps: 0.75 })).toBe('3/4');
  });

  it('optional numbers: clearing removes the key; a value on the wrong kind is an error', () => {
    const pitch = columns()('pitch');
    expect(pitch.set!({ ...coil, pitch: 150 }, null)).not.toHaveProperty('pitch');
    expect(pitch.set!(coil, 150)).toMatchObject({ pitch: 150 });
    expect(validateCell(pitch, { ...run, pitch: 150 } as unknown as PipingItem, [])).toBe(
      'A pipe run has no pitch; clear it.',
    );
    expect(validateCell(columns()('length'), { ...coil, length: 10 } as unknown as PipingItem, [])).toBe(
      'A helical coil has no length; clear it.',
    );
  });

  it('a coil needs turns or a height; the mean diameter is required and clearing it keeps the old value', () => {
    const turns = columns()('turns');
    const none = { ...coil } as Record<string, unknown>;
    delete none['turns'];
    expect(validateCell(turns, none as unknown as PipingItem, [])).toBe(
      'Give the turns or the covered height.',
    );
    expect(validateCell(turns, { ...none, height: 1500 } as unknown as PipingItem, [])).toBeUndefined();
    const dm = columns()('meanDiameter');
    expect(dm.set!(coil, null)).toBe(coil);
    expect(parseCell(dm, '2 ft', coil)).toEqual({ ok: true, value: 609.6 });
  });

  it('fitting counts live in the run; zero or empty removes them; the last one removes `fittings`', () => {
    const elbow = columns()('fit.elbow90');
    expect(elbow.get(run)).toBe(2);
    expect(elbow.set!(run, 4)).toMatchObject({ fittings: { elbow90: 4, tee: 1 } });
    expect(elbow.set!(run, null)).toMatchObject({ fittings: { tee: 1 } });
    const only: PipingItem = { ...run, fittings: { elbow90: 2 } };
    expect(elbow.set!(only, 0)).not.toHaveProperty('fittings');
    expect(elbow.get(coil)).toBeNull();
  });

  it('reducers warn that they have no weight data', () => {
    const reducer = columns()('fit.reducer');
    expect(validateCell(reducer, { ...run, fittings: { reducer: 2 } }, [])).toBe(
      'There is no weight for reducers, so they are left out. Add them as a loose weight on the Attachments tab.',
    );
    expect(validateCell(columns()('fit.cap'), { ...run, fittings: { cap: 1 } }, [])).toBeUndefined();
  });

  it('flanges and flange pairs ask for the class and type until the row has them (ADR-0087)', () => {
    for (const k of ['flange', 'flangePair'] as const) {
      const col = columns()(`fit.${k}`);
      expect(validateCell(col, { ...run, fittings: { [k]: 2 } }, [])).toMatch(
        /^Give the flange class and type/,
      );
      expect(
        validateCell(col, { ...run, fittings: { [k]: 2 }, flange: { cls: 150, type: 'WN' } }, []),
      ).toBeUndefined();
    }
  });

  it('flange class and type write run.flange; clearing either removes it (ADR-0087)', () => {
    const cols = columns();
    const withClass = cols('flangeClass').set!(run, 300);
    expect(withClass).toMatchObject({ flange: { cls: 300, type: 'WN' } });
    expect(cols('flangeType').set!(withClass, 'SO')).toMatchObject({ flange: { cls: 300, type: 'SO' } });
    expect(cols('flangeType').set!(run, 'LJ')).toMatchObject({ flange: { cls: 150, type: 'LJ' } });
    expect(cols('flangeClass').set!(withClass, null)).not.toHaveProperty('flange');
    expect(cols('flangeClass').get(coil)).toBeNull();
    expect(cols('flangeClass').set!(coil, 150)).toBe(coil);
  });

  it('closures: a count adds rings 10 mm thick, the thickness needs a count, clearing removes them', () => {
    const cols = columns();
    const closed = cols('closures').set!(run, 4);
    expect(closed).toMatchObject({ closures: { count: 4, thickness: 10 } });
    expect(cols('closureThickness').set!(closed, 12)).toMatchObject({
      closures: { count: 4, thickness: 12 },
    });
    expect(cols('closureThickness').set!(run, 12)).toBe(run);
    expect(validateCell(cols('closureThickness'), run, [])).toBeUndefined();
    expect(cols('closures').set!(closed, null)).not.toHaveProperty('closures');
  });

  it('side and annulus: the annulus column offers the other runs by description', () => {
    const inner: PipingItem = { ...run, id: 'r0', label: 'Inner pipe' };
    const rows = [inner, run, coil];
    const cols = columns({ rows });
    expect(cols('side').set!(run, 'tube')).toMatchObject({ side: 'tube' });
    expect(cols('side').set!({ ...run, side: 'tube' }, null)).not.toHaveProperty('side');
    const around = cols('annulusOf');
    expect(around.set!(run, 'r0')).toMatchObject({ annulusOf: 'r0' });
    expect(formatCell(around, { ...run, annulusOf: 'r0' })).toBe('Inner pipe');
    expect(formatCell(around, { ...inner, annulusOf: 'r1' })).toBe('Run 2');
    expect(validateCell(around, { ...run, annulusOf: 'r1' }, rows)).toBe('A run cannot be inside itself.');
    expect(around.set!({ ...run, annulusOf: 'r0' }, null)).not.toHaveProperty('annulusOf');
  });

  it('a run turned into a coil drops its hairpin fields', () => {
    const r: PipingItem = {
      ...run,
      side: 'shell',
      annulusOf: 'x',
      flange: { cls: 150, type: 'WN' },
      closures: { count: 4, thickness: 10 },
    };
    const c = withKind(r, 'coil', [shell]);
    for (const f of ['side', 'annulusOf', 'flange', 'closures']) expect(c).not.toHaveProperty(f);
  });

  it('kernel diagnostics show on the cell by path', () => {
    const kernel = pipingDiagnostics(
      [
        { severity: 'error', code: 'dataset.row-missing', message: 'no pipe row', path: 'piping.0.schedule' },
        {
          severity: 'warning',
          code: 'piping.fitting-unsupported',
          message: 'no data',
          path: 'piping.0.fittings.cap',
        },
        { severity: 'info', code: 'x', message: 'ignored', path: 'piping.0.nps' },
      ],
      [run],
    );
    expect(validateCell(columns({ kernel })('schedule'), run, [])).toBe('no pipe row');
    expect(validateCell(columns({ kernel })('fit.cap'), { ...run, fittings: { cap: 1 } }, [])).toBe(
      'no data',
    );
    expect(validateCell(columns({ kernel })('nps'), run, [])).toBeUndefined();
  });

  it('computed cells read the kernel result; no result shows a dash', () => {
    const result = {
      lines: [
        {
          id: 'c1:coil',
          source: 'piping',
          sourceId: 'c1',
          category: 'coil',
          finishedKg: 123.4,
          basis: 'torus…',
        },
        {
          id: 'c1:fluid',
          source: 'piping',
          sourceId: 'c1',
          category: 'liquid',
          finishedKg: 50,
          basis: 'volume…',
        },
      ],
      primitives: [{ lineId: 'c1:coil', id: 'c1:coil:coil', lengthM: 31.5 }],
    } as unknown as EquipmentResult;
    const cols = columns({ results: pipingResults(result) });
    expect(cols('weight').get(coil)).toBe(123.4);
    expect(formatCell(cols('weight'), coil)).toBe('123');
    expect(cols('weight').basis?.(coil)).toBe('torus…');
    expect(cols('fluidWeight').get(coil)).toBe(50);
    expect(cols('coilLength').get(coil)).toBe(31.5);
    expect(columns()('weight').get(coil)).toBeNull();
    expect(formatCell(columns()('weight'), coil)).toBe('—');
  });

  it('the material column shows the usual material when empty', () => {
    expect(formatCell(columns()('material'), run)).toBe('SA-106 Gr.B (usual)');
    expect(columns()('material').set!({ ...run, materialSpecId: 'x' }, null)).not.toHaveProperty(
      'materialSpecId',
    );
  });
});

describe('schedule options', () => {
  it('come from the pipe dataset in schedule order, without repeats', () => {
    const index = buildDatasetIndex([
      {
        name: 'pipe.b36',
        version: '1.0.0',
        kind: 'computed',
        source: 'synthetic',
        units: { length: 'mm' },
        columns: ['nps', 'schedule', 'standard', 'odMm', 'wallMm'],
        rows: [
          ['6', 'XS', 'B36.10M', 168.3, 10.97],
          ['6', '40', 'B36.10M', 168.3, 7.11],
          ['4', '40', 'B36.10M', 114.3, 6.02],
          ['6', '10S', 'B36.19M', 168.3, 2.77],
          ['6', '160', 'B36.10M', 168.3, 18.26],
        ],
      },
    ]).index;
    expect(scheduleOptions(index).map((o) => o.value)).toEqual(['40', '160', '10S', 'XS']);
  });
});
