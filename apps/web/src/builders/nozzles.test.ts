// Nozzles tab model (ADR-0033): NPS parsing, new rows, column read/write/validation, kernel cells.
import type { Diagnostic, EvaluatedLine, NozzleRow } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  NOZZLE_COLUMN_ORDER,
  formatNps,
  newNozzle,
  nextMark,
  nozzleColumns,
  nozzleDiagnostics,
  nozzleLines,
  nozzleWeight,
  parseNps,
  tankHostText,
  type NozzleColumnsOptions,
} from './nozzles';

const row = (over: Partial<NozzleRow> = {}): NozzleRow => ({
  id: 'n1',
  mark: 'N1',
  qty: 1,
  nps: 6,
  cls: 150,
  flangeType: 'WN',
  schedule: '40',
  blind: false,
  davit: false,
  ...over,
});

const line = (over: Partial<EvaluatedLine>): EvaluatedLine =>
  ({ id: 'l', source: 'nozzles', sourceId: 'n1', finishedKg: 0, basis: '', ...over }) as EvaluatedLine;

function columns(over: Partial<NozzleColumnsOptions> = {}) {
  const cols = nozzleColumns({
    unitSystem: 'metric',
    elements: [
      { id: 'e1', type: 'head-ellip', diameterBasis: 'ID', diameter: 1800, thickness: 10 },
      { id: 'e2', type: 'shell', diameterBasis: 'ID', diameter: 1800, thickness: 10, length: 6000 },
    ],
    projectionTable: [{ maxNps: 12, projectionMm: 200 }],
    specs: [
      { id: 'sa-106-b', name: 'SA-106 Gr.B', familyId: 'cs', form: 'pipe', aliases: [], scope: 'builtin' },
      { id: 'sa-516-70', name: 'SA-516 Gr.70', familyId: 'cs', form: 'plate', aliases: [], scope: 'builtin' },
    ],
    lines: new Map(),
    kernel: new Map(),
    ...over,
  });
  return (id: string) => cols.find((c) => c.id === id) as Column<NozzleRow>;
}

describe('parseNps', () => {
  it('reads datasheet spellings', () => {
    expect(parseNps('6')).toBe(6);
    expect(parseNps('6"')).toBe(6);
    expect(parseNps('6 in')).toBe(6);
    expect(parseNps('NPS 24')).toBe(24);
    expect(parseNps('0.75')).toBe(0.75);
    expect(parseNps('3/4')).toBe(0.75);
    expect(parseNps('1-1/2')).toBe(1.5);
    expect(parseNps('1 1/2"')).toBe(1.5);
    expect(parseNps('2,5')).toBe(2.5);
  });
  it('refuses anything else, zero included', () => {
    for (const bad of ['', 'abc', '0', '1/0', '-6', '6x']) expect(parseNps(bad)).toBeUndefined();
  });
  it('prints the stored number', () => {
    expect(formatNps(1.5)).toBe('1.5');
    expect(formatNps(0.75)).toBe('0.75');
  });
});

describe('new rows', () => {
  it('continues the mark sequence and the class and schedule of the last row', () => {
    const rows = [
      row({ mark: 'N1', cls: 300, schedule: '80' }),
      row({ id: 'n2', mark: 'N2', cls: 300, schedule: '80' }),
    ];
    expect(nextMark(rows)).toBe('N3');
    expect(newNozzle('x', rows)).toEqual({
      id: 'x',
      mark: 'N3',
      qty: 1,
      nps: 2,
      cls: 300,
      flangeType: 'WN',
      schedule: '80',
      blind: false,
      davit: false,
    });
  });
  it('keeps a letter prefix and skips marks in use', () => {
    expect(nextMark([row({ mark: 'M1' })])).toBe('M2');
    expect(nextMark([row({ mark: 'M2' }), row({ id: 'b', mark: 'M2' })])).toBe('M3');
    expect(nextMark([])).toBe('N1');
  });
});

describe('nozzle columns', () => {
  it('lists every declared column in order', () => {
    expect(columns()('mark')).toBeDefined();
    const ids = NOZZLE_COLUMN_ORDER.map((id) => columns()(id)?.id);
    expect(ids).toEqual([...NOZZLE_COLUMN_ORDER]);
  });

  it('parses NPS and class and writes them as numbers', () => {
    const nps = columns()('nps');
    expect(parseCell(nps, '1-1/2', row())).toEqual({ ok: true, value: 1.5 });
    expect(parseCell(nps, 'abc', row())).toMatchObject({ ok: false });
    expect(nps.set!(row(), 1.5)).toMatchObject({ nps: 1.5 });
    const cls = columns()('cls');
    expect(parseCell(cls, '#300', row())).toEqual({ ok: true, value: 300 });
    expect(parseCell(cls, '300 lb', row())).toEqual({ ok: true, value: 300 });
    expect(cls.set!(row(), null)).toMatchObject({ cls: 0 });
    expect(validateCell(cls, { ...row(), cls: 0 }, [])).toBeDefined();
  });

  it('removes optional keys when cleared and takes lengths with units', () => {
    const proj = columns()('projection');
    const withProj = row({ projection: 250 });
    expect(proj.set!(withProj, null)).not.toHaveProperty('projection');
    expect(parseCell(proj, '10 in', row())).toEqual({ ok: true, value: 254 });
    expect(formatCell(proj, withProj)).toBe('250');
    expect(columns()('elevation').set!(row({ elevation: 100 }), null)).not.toHaveProperty('elevation');
    expect(validateCell(columns()('projection'), row({ projection: -5 }), [])).toBe('Must not be negative.');
  });

  it('an inside projection on a long weld neck is an error', () => {
    const inside = columns()('insideProjection');
    expect(validateCell(inside, row({ flangeType: 'LWN', insideProjection: 50 }), [])).toMatch(
      /long weld neck/i,
    );
    expect(validateCell(inside, row({ insideProjection: 50 }), [])).toBeUndefined();
  });

  it('pad: Rule / None, and its dimensions override the rule', () => {
    const pad = columns()('pad');
    const padOd = columns()('padOd');
    const padT = columns()('padThickness');
    expect(pad.get(row())).toBe('rule');
    expect(pad.set!(row(), 'none')).toMatchObject({ pad: false });
    expect(pad.get(row({ pad: false }))).toBe('none');
    // Setting a dimension on a rule row makes a pad override; clearing the last one returns to the rule.
    const custom = padOd.set!(row(), 800);
    expect(custom).toMatchObject({ pad: { od: 800 } });
    expect(padT.set!(custom, 12)).toMatchObject({ pad: { od: 800, thickness: 12 } });
    expect(padOd.set!(custom, null)).not.toHaveProperty('pad');
    // Back to Rule keeps explicit dimensions, drops `false`.
    expect(pad.set!(custom, 'rule')).toMatchObject({ pad: { od: 800 } });
    expect(pad.set!(row({ pad: false }), 'rule')).not.toHaveProperty('pad');
    // A dimension on a padless nozzle is an error.
    expect(validateCell(padOd, { ...row(), pad: false } as NozzleRow, [])).toBeUndefined(); // empty cell is fine
    expect(padOd.validate!(800, row({ pad: false }), [])).toMatch(/no pad/i);
  });

  it('material overrides write and clear their own slot only', () => {
    const neck = columns()('neckMaterial');
    const flange = columns()('flangeMaterial');
    expect(neck.options?.map((o) => o.value)).toEqual(['sa-106-b']);
    const a = neck.set!(row(), 'sa-106-b');
    expect(a).toMatchObject({ materialOverride: { neck: 'sa-106-b' } });
    const b = flange.set!(a, 'x');
    expect(b).toMatchObject({ materialOverride: { neck: 'sa-106-b', flange: 'x' } });
    expect(neck.set!(a, null)).not.toHaveProperty('materialOverride');
    expect(formatCell(neck, row())).toBe('Form default');
    expect(formatCell(neck, a)).toBe('SA-106 Gr.B');
  });

  it('marks are unique and required', () => {
    const mark = columns()('mark');
    const rows = [row(), row({ id: 'n2', mark: 'n1' })];
    expect(validateCell(mark, rows[1]!, rows)).toBe('Another nozzle has this mark.');
    expect(validateCell(mark, row({ mark: '' }), [])).toBe('Required');
  });

  it('schedule is upper-cased and loses a "SCH" prefix', () => {
    expect(parseCell(columns()('schedule'), 'sch 80s', row())).toEqual({ ok: true, value: '80S' });
    expect(parseCell(columns()('schedule'), 'std', row())).toEqual({ ok: true, value: 'STD' });
  });

  it('the element column lists the stack and defaults to the first shell', () => {
    const element = columns()('element');
    expect(element.options?.map((o) => o.value)).toEqual(['e1', 'e2']);
    expect(formatCell(element, row())).toBe('First shell');
    expect(formatCell(element, row({ elementId: 'e2' }))).toBe('2 · Shell');
    expect(element.set!(row({ elementId: 'e2' }), null)).not.toHaveProperty('elementId');
  });

  it('orientation accepts degrees and refuses values beyond a turn', () => {
    const o = columns()('orientation');
    expect(parseCell(o, '90°', row())).toEqual({ ok: true, value: 90 });
    expect(parseCell(o, 'north', row())).toMatchObject({ ok: false });
    expect(o.validate!(400, row(), [])).toBe('Use 0 to 360 degrees.');
  });

  it('shows the kernel weight (sum of the nozzle and bolting lines) with its basis', () => {
    const lines = nozzleLines([
      line({ id: 'n1:nozzle', finishedKg: 120.5, basis: 'neck + flange' }),
      line({ id: 'n1:bolting', finishedKg: 4.5, basis: 'studs' }),
      line({ id: 'x', source: 'supports', sourceId: 'n1', finishedKg: 999 }),
    ]);
    const weight = columns({ lines })('weight');
    expect(weight.get(row())).toBe(125);
    expect(weight.basis!(row())).toBe('neck + flange\nstuds');
    expect(nozzleWeight(undefined)).toBeNull();
    expect(weight.get(row({ id: 'other' }))).toBeNull();
  });
});

describe('kernel diagnostics', () => {
  const d = (path: string, message: string, severity: Diagnostic['severity'] = 'warning'): Diagnostic =>
    ({ severity, code: 'c', message, path }) as Diagnostic;
  it('land on the cell named by the path, else on the mark', () => {
    const rows = [row(), row({ id: 'n2', mark: 'N2' })];
    const map = nozzleDiagnostics(
      [
        d('nozzles.0.schedule', 'no pipe row'),
        d('nozzles.1.elementId', 'unknown element'),
        d('nozzles.1', 'no shell'),
        d('nozzles.0.flangeType', 'info only', 'info'),
        d('nozzles.9.schedule', 'out of range'),
        d('body.elements.0', 'not mine'),
      ],
      rows,
    );
    expect(map.get('n1')?.get('schedule')).toBe('no pipe row');
    expect(map.get('n1')?.has('flangeType')).toBe(false);
    expect(map.get('n2')?.get('element')).toBe('unknown element');
    expect(map.get('n2')?.get('mark')).toBe('no shell');
    expect(map.size).toBe(2);
  });
  it('show on the cell through validate', () => {
    const kernel = new Map([['n1', new Map([['schedule', 'no pipe row']])]]);
    expect(validateCell(columns({ kernel })('schedule'), row(), [])).toBe('no pipe row');
  });
});

// A tank: 3 courses 2400 high (thickness 14/10/6), roof 5 mm, bottom sketch 6 mm. Shell height 7200.
const tank = {
  diameter: 20000,
  courses: [
    { height: 2400, thickness: 14 },
    { height: 2400, thickness: 10 },
    { height: 2400, thickness: 6 },
  ],
  roof: { type: 'cone-self' as const, thickness: 5, slope: 1 / 16 },
  bottom: { type: 'flat' as const, sketchThickness: 6 },
};

describe('tank nozzles (ADR-0076, ADR-0078)', () => {
  const fmt = (mm: number) => String(mm);
  it('the host text follows the elevation: course by band (seam to the upper), roof above the shell, bottom below 0', () => {
    // 1500 is in course 1 (0…2400) t 14; 2400 is the seam, so course 2 (t 10); 7200 is the top edge, course 3.
    expect(tankHostText(tank, 1500, fmt)).toBe('Course 1, t 14');
    expect(tankHostText(tank, 2400, fmt)).toBe('Course 2, t 10');
    expect(tankHostText(tank, 7200, fmt)).toBe('Course 3, t 6');
    expect(tankHostText(tank, 7300, fmt)).toBe('Roof, t 5');
    expect(tankHostText(tank, -50, fmt)).toBe('Bottom, t 6');
  });

  it('no elevation reads as the bottom course and says it is a guess', () => {
    expect(tankHostText(tank, undefined, fmt)).toBe('Course 1, t 14 (no elevation)');
  });

  it('a tank has an On column in place of On element; it is read-only and follows the row', () => {
    const col = columns({ tank })('element');
    expect(col.header).toBe('On');
    expect(col.kind).toBe('computed');
    expect(formatCell(col, row({ elevation: 7300 }))).toBe('Roof, t 5');
    expect(columns({ tank })('elevation').description).toMatch(/top of the bottom plate/);
  });

  it('a vessel keeps the On element selector', () => {
    expect(columns()('element').header).toBe('On element');
  });
});
