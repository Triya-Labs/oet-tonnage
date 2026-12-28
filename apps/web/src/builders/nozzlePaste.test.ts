// The nozzle schedule as datasheets write it (ADR-0141). Projections by hand in thirty.ts and in the comments.
import type { Body, NozzleRow } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { applyPaste, guessAnswer, guessMapping, type PasteMapping } from '../components/table/paste';
import { parseTsv } from '../components/table/tsv';
import { readFlangeText, readRating } from './flangeText';
import { finishNozzle, openingOf, prepareNozzlePaste, projectionQuestion, readPlace } from './nozzlePaste';
import { newNozzle, nozzleColumns } from './nozzles';
import { THIRTY_NOZZLES, THIRTY_READ } from './thirty';

const VESSEL = {
  kind: 'vessel',
  orientation: 'vertical',
  elements: [
    { id: 'h1', type: 'head-ellip', diameterBasis: 'ID', diameter: 2400, thickness: 12, straightFlange: 50 },
    { id: 's', type: 'shell', diameterBasis: 'ID', diameter: 2400, thickness: 12, length: 7200 },
    { id: 'h2', type: 'head-ellip', diameterBasis: 'ID', diameter: 2400, thickness: 12, straightFlange: 50 },
  ],
} as Extract<Body, { kind: 'vessel' }>;

const COLUMNS = nozzleColumns({
  unitSystem: 'metric',
  elements: VESSEL.elements,
  projectionTable: [{ maxNps: 12, projectionMm: 200 }],
  specs: [],
  lines: new Map(),
  kernel: new Map(),
});
const QUESTION = projectionQuestion(VESSEL, 'metric');

function paste(text: string, o: { answer?: string; rows?: NozzleRow[]; body?: Body } = {}) {
  const grid = prepareNozzlePaste(parseTsv(text));
  const guess = guessMapping(COLUMNS, grid);
  const answer = o.answer ?? guessAnswer(QUESTION, grid, guess);
  const mapping: PasteMapping = { ...guess, ...(answer !== undefined && { answer }) };
  let n = 0;
  const rows = o.rows ?? [];
  const result = applyPaste<NozzleRow>({
    columns: COLUMNS,
    rows,
    getRowId: (r) => r.id,
    createRow: () => newNozzle(`n${(n += 1)}`, []),
    grid,
    mapping,
    mode: rows.length > 0 ? 'overwrite' : 'append',
    startRow: 0,
    finish: finishNozzle(o.body ?? VESSEL, (mm) => `${mm} mm`),
  });
  return { ...result, mapping };
}

describe('30 nozzles from a client schedule', () => {
  const { rows, problems, mapping } = paste(THIRTY_NOZZLES);

  it('finds every column under its title and unit rows', () => {
    expect(mapping.targets).toEqual([
      'mark',
      'qty',
      'nps',
      'cls',
      'flangeType',
      'facing',
      'service',
      'schedule',
      'projection',
    ]);
    expect(mapping.answer).toBe('centreline');
    expect(problems).toEqual([]);
  });

  it('reads every size, class, type, facing and projection', () => {
    expect(
      rows.map((r) => [r.mark, r.qty, r.nps, r.cls, r.flangeType, r.facing ?? '', r.projection]),
    ).toEqual(THIRTY_READ.map((r) => [...r]));
  });

  it('a manway has its blind and davit, a handhole and a spare with BLRF their blind', () => {
    const by = (f: (r: NozzleRow) => boolean) => rows.filter(f).map((r) => r.mark);
    expect(by((r) => r.blind)).toEqual(['N16', 'N17', 'H1', 'M1']);
    expect(by((r) => r.davit)).toEqual(['M1']);
    expect(rows[0]!.service).toBe('Feed inlet');
  });
});

describe('from where the projection is measured', () => {
  const guess = (header: string | undefined, texts: string[]) => QUESTION.guess(header, texts);

  it('the heading says it', () => {
    expect(guess('Projection from C.L. (mm)', ['200'])).toBe('centreline');
    expect(guess('Projection from vessel centre line', ['200'])).toBe('centreline');
    expect(guess('Projection from shell OD', ['1500'])).toBe('shell');
    expect(guess('Standout', ['1500'])).toBe('shell');
  });

  it('else the numbers: beyond the outside radius 1212 they start at the centreline', () => {
    expect(guess('Projection', ['1400', '1450', '200'])).toBe('centreline');
    expect(guess('Projection', ['200', '250', '1400'])).toBe('shell');
    expect(guess('Projection (m)', ['1.4', '1.45'])).toBe('centreline');
    expect(guess(undefined, ['', '-'])).toBe('shell');
  });

  it('on a head it is measured from the tangent line', () => {
    // 2:1 head ID 2400: 600 + 12 + straight flange 50 = 662; 900 − 662 = 238
    const { rows, problems } = paste('Mark\tSize\tLocation\tProjection from C/L\nN1\t6"\tTop head\t900');
    expect(problems).toEqual([]);
    expect(rows[0]).toMatchObject({ elementId: 'h2', projection: 238 });
  });

  it('a distance that ends inside the vessel is reported and left to the usual projection', () => {
    const { rows, problems } = paste('Mark\tSize\tProjection from C/L\nN1\t6"\t900');
    expect(rows[0]).not.toHaveProperty('projection');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ line: 2, columnId: 'projection', text: '900' });
    expect(problems[0]!.message).toContain('1212 mm');
  });

  it('without a diameter it is left open too', () => {
    const body = { ...VESSEL, elements: [] } as Body;
    const { rows, problems } = paste('Mark\tSize\tProjection from C/L\nN1\t6"\t1400', { body });
    expect(rows[0]).not.toHaveProperty('projection');
    expect(problems[0]!.message).toContain('1400 mm');
  });

  it('a cell that is not understood does not shorten the projection already there', () => {
    const before = { ...newNozzle('x', []), projection: 1500 };
    const { rows, problems } = paste('Mark\tSize\tProjection from C/L\nN1\t6"\tas per std', {
      rows: [before],
    });
    expect(rows[0]!.projection).toBe(1500);
    expect(problems).toHaveLength(1);
  });
});

describe('manways and blinds', () => {
  it('a pasted blind or davit column wins over what the service says', () => {
    const { rows } = paste(
      'Mark\tSize\tService\tBlind\tDavit\nM1\t24"\tManway\tYes\tNo\nM2\t24"\tManway\tNo\tNo',
    );
    expect(rows.map((r) => [r.blind, r.davit])).toEqual([
      [true, false],
      [false, false],
    ]);
  });

  it('knows a manway by its service, or by its mark at NPS 16 and above', () => {
    const is = (mark: string, nps: number, service?: string) =>
      openingOf({ mark, nps, ...(service !== undefined && { service }) });
    expect(is('N5', 20, 'Man hole')).toBe('manway');
    expect(is('A1', 24, 'M.H.')).toBe('manway');
    expect(is('M1', 24)).toBe('manway');
    expect(is('MH-2', 18)).toBe('manway');
    expect(is('M1', 2)).toBeUndefined();
    expect(is('H1', 8, 'Hand hole')).toBe('handhole');
    expect(is('N1', 24, 'Main feed')).toBeUndefined();
  });
});

describe('flange words', () => {
  it.each([
    ['WNRF', { type: 'WN', facing: 'RF' }],
    ['LWN', { type: 'LWN' }],
    ['LWNRF', { type: 'LWN', facing: 'RF' }],
    ['Long weld neck RTJ', { type: 'LWN', facing: 'RTJ' }],
    ['SO/RF', { type: 'SO', facing: 'RF' }],
    ['SOFF', { type: 'SO', facing: 'FF' }],
    ['RFWN', { type: 'WN', facing: 'RF' }],
    ['WN RFSF 125 AARH', { type: 'WN', facing: 'RF' }],
    ['WNRF, B16.47 Series B', { type: 'WN-B', facing: 'RF' }],
    ['WN-B', { type: 'WN-B' }],
    ['WNRF + BLRF', { type: 'WN', facing: 'RF', blind: true }],
    ['RF', { facing: 'RF' }],
    ['BW', { type: 'none' }],
    ['', {}],
  ])('%s', (text, expected) => expect(readFlangeText(text)).toEqual(expected));

  it('refuses what the flange tables do not hold, instead of taking a weld neck', () => {
    for (const text of ['SWRF', 'THRD', 'WN / SO', 'by vendor', 'HB'])
      expect(readFlangeText(text)).toBeUndefined();
    const { problems } = paste('Mark\tSize\tFlange\nN1\t1"\tSWRF');
    expect(problems.map((p) => p.columnId)).toEqual(['flangeType']);
  });

  it('a rating may carry the flange', () => {
    expect(readRating('300# WNRF')).toEqual({ cls: 300, flange: { type: 'WN', facing: 'RF' } });
    expect(readRating('CL 600 RTJ')).toEqual({ cls: 600, flange: { facing: 'RTJ' } });
    expect(readRating('PN 16')).toBeUndefined();
    const { rows } = paste('Mark\tSize\tRating\nN1\t2"\t150# LWN');
    expect(rows[0]).toMatchObject({ cls: 150, flangeType: 'LWN' });
  });
});

describe('where a nozzle sits', () => {
  it('names the heads by how the vessel stands', () => {
    const at = (text: string, vertical = true) => readPlace(text, VESSEL.elements, vertical);
    expect(at('Shell')).toBeNull();
    expect(at('Top head')).toBe('h2');
    expect(at('BTM D’END')).toBe('h1');
    expect(at('Bottom')).toBe('h1');
    expect(at('Left dished end', false)).toBe('h1');
    // The top of a horizontal drum is its shell, not a head.
    expect(at('Top', false)).toBeUndefined();
    expect(at('Boot')).toBeUndefined();
  });
});

describe('headings', () => {
  const target = (heading: string) =>
    guessMapping(COLUMNS, [
      ['Mark', heading],
      ['N1', ''],
    ]).targets[1];
  it.each([
    ['Service', 'service'],
    ['Nozzle Description', 'service'],
    ['No. off', 'qty'],
    ['Size (NB)', 'nps'],
    ['Nominal Bore', 'nps'],
    ['Flange Rating', 'cls'],
    ['ASME Class', 'cls'],
    ['Type of flange', 'flangeType'],
    ['Flange Type / Facing', 'flangeType'],
    ['Facing', 'facing'],
    ['Flange face', 'facing'],
    ['Neck Sch', 'schedule'],
    ['Nozzle projection, mm', 'projection'],
    ['Inside projection (mm)', 'insideProjection'],
    ['Elevation from TL', 'elevation'],
    ['Located on', 'element'],
    ['Remarks', null],
  ])('%s → %s', (heading, id) => expect(target(heading)).toBe(id));
  it.each(['Nozzle No.', 'Nozzle Mark', 'Nozzle Tag', 'Conn. No.'])('%s is the mark', (heading) =>
    expect(
      guessMapping(COLUMNS, [
        [heading, 'Size'],
        ['N1', ''],
      ]).targets[0],
    ).toBe('mark'),
  );
});
