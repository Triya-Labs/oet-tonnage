// Natural-key normalisation (docs/DATASETS.md §3): the same row is found whether a caller writes NPS 1.25,
// "1 1/4" or "1-1/4", schedule "Sch 40" or 40. Keys are canonical label strings joined with "|".
import { describe, expect, it } from 'vitest';
import { datasetKey, normalizeKeyPart } from '../../src/index';

describe('fraction labels (NPS, tube OD in inches)', () => {
  it.each([
    // Canonical label = whole part, "-", fraction reduced from sixteenths.
    [0.125, '1/8'], // 0.125 × 16 = 2 → 2/16 = 1/8
    [0.25, '1/4'],
    [0.375, '3/8'],
    [0.5, '1/2'],
    [0.625, '5/8'], // 10/16 = 5/8
    [0.75, '3/4'],
    [1, '1'],
    [1.25, '1-1/4'], // 20/16 → 1 and 4/16 = 1-1/4
    [1.75, '1-3/4'],
    [2.5, '2-1/2'],
    [6, '6'],
    [48, '48'],
    ['1/8', '1/8'],
    ['1-1/4', '1-1/4'],
    ['1 1/4', '1-1/4'],
    ['1.25', '1-1/4'],
    [' 6 ', '6'],
    ['6"', '6'],
    ['6 in', '6'],
    ['2/4', '1/2'],
    ['3-1/2', '3-1/2'],
  ])('%j → %s', (input, expected) => {
    expect(normalizeKeyPart('fraction', input)).toBe(expected);
  });

  it.each([0, -1, 0.3, 1.1, Number.NaN, Number.POSITIVE_INFINITY, '', 'abc', '1/0', '1-1/4-1', '1 1/4 x'])(
    'rejects %j',
    (input) => {
      expect(normalizeKeyPart('fraction', input)).toBeUndefined();
    },
  );
});

describe('schedule labels', () => {
  it.each([
    [40, '40'],
    ['40', '40'],
    ['Sch 40', '40'],
    ['SCH40', '40'],
    ['sch. 80s', '80S'],
    ['Schedule 160', '160'],
    ['std', 'STD'],
    [' xs ', 'XS'],
    ['XXS', 'XXS'],
    ['10S', '10S'],
  ])('%j → %s', (input, expected) => {
    expect(normalizeKeyPart('schedule', input)).toBe(expected);
  });

  it.each(['', '   ', 'sch', 40.5])('rejects %j', (input) => {
    expect(normalizeKeyPart('schedule', input)).toBeUndefined();
  });
});

describe('integer labels (class, BWG)', () => {
  it.each([
    [150, '150'],
    ['150', '150'],
    [' 300 ', '300'],
    ['#600', '600'],
    ['Class 900', '900'],
    [18, '18'],
  ])('%j → %s', (input, expected) => {
    expect(normalizeKeyPart('integer', input)).toBe(expected);
  });

  it.each([150.5, -150, '', '15O', 'abc', Number.NaN])('rejects %j', (input) => {
    expect(normalizeKeyPart('integer', input)).toBeUndefined();
  });
});

describe('labels (designation, flange type, preset key) and exact text', () => {
  it('folds case and whitespace for labels', () => {
    expect(normalizeKeyPart('label', ' ismb  200 ')).toBe('ISMB 200');
    expect(normalizeKeyPart('label', 'wn')).toBe('WN');
    expect(normalizeKeyPart('label', 12)).toBe('12');
    expect(normalizeKeyPart('label', ' W8x31\t')).toBe('W8X31');
  });

  it('keeps text exact apart from surrounding whitespace', () => {
    expect(normalizeKeyPart('text', ' cs-Plate ')).toBe('cs-Plate');
    expect(normalizeKeyPart('text', 7)).toBe('7');
  });

  it('rejects empty labels and text', () => {
    expect(normalizeKeyPart('label', '  ')).toBeUndefined();
    expect(normalizeKeyPart('text', '')).toBeUndefined();
    expect(normalizeKeyPart('label', Number.NaN)).toBeUndefined();
  });
});

describe('datasetKey', () => {
  it('joins normalised parts in the group key order', () => {
    expect(datasetKey('pipe.b36', [1.25, 'sch 40'])).toEqual({ ok: true, key: '1-1/4|40' });
    expect(datasetKey('flange.anycat', ['6', 150, 'wn'])).toEqual({ ok: true, key: '6|150|WN' });
    expect(datasetKey('tube.tema', ['3/4', 16])).toEqual({ ok: true, key: '3/4|16' });
    expect(datasetKey('section.is', ['ismb 200'])).toEqual({ ok: true, key: 'ISMB 200' });
    expect(datasetKey('materials', ['cs-Plate'])).toEqual({ ok: true, key: 'cs-Plate' });
  });

  it('accepts a "|"-joined string and normalises each part', () => {
    expect(datasetKey('pipe.b36', '1.25|Sch 40')).toEqual({ ok: true, key: '1-1/4|40' });
    expect(datasetKey('flange.x', ' 6 | 150 | wn ')).toEqual({ ok: true, key: '6|150|WN' });
  });

  it('reports the wrong number of parts, a bad part, and an unknown group', () => {
    expect(datasetKey('pipe.b36', ['6'])).toEqual({
      ok: false,
      reason: 'pipe.b36 keys have 2 parts (nps|schedule), got 1',
    });
    expect(datasetKey('pipe.b36', ['0.3', '40'])).toEqual({
      ok: false,
      reason: 'nps "0.3" is not a valid fraction label',
    });
    expect(datasetKey('widgets.acme', ['x'])).toEqual({
      ok: false,
      reason: 'no key layout is registered for dataset group "widgets"',
    });
  });
});
