import { describe, expect, it } from 'vitest';
import {
  editText,
  filterOptions,
  formatCell,
  parseBoolean,
  parseCell,
  parseOption,
  validateCell,
} from './columns';
import { NPS_OPTIONS, sampleColumns, sampleNozzles, type SampleNozzle } from './sample';

const metric = sampleColumns('metric');
const imperial = sampleColumns('imperial');
const col = (cols: typeof metric, id: string) => cols.find((c) => c.id === id)!;
const rows = sampleNozzles();
const n1 = rows[0]!;

describe('formatting', () => {
  it('shows quantities in the display unit with the rounding table, through core units', () => {
    expect(col(metric, 'projection').unit).toBe('mm');
    expect(formatCell(col(metric, 'projection'), n1)).toBe('200');
    // 200 mm ÷ 25.4 = 7.874 in → nearest 1/8 in = 7 7/8
    expect(col(imperial, 'projection').unit).toBe('in');
    expect(formatCell(col(imperial, 'projection'), n1)).toBe('7 7/8');
  });

  it('writes a placeholder for empty values, but the editor starts blank', () => {
    const empty: SampleNozzle = { ...n1, projection: null, nps: null };
    expect(formatCell(col(metric, 'projection'), empty)).toBe('—');
    expect(formatCell(col(metric, 'nps'), empty)).toBe('—');
    expect(editText(col(metric, 'projection'), empty)).toBe('');
  });

  it('shows yes/no for checkboxes', () => {
    expect(formatCell(col(metric, 'blind'), n1)).toBe('No');
    expect(formatCell(col(metric, 'blind'), rows[2]!)).toBe('Yes');
  });
});

describe('parsing typed and pasted text', () => {
  it('reads quantities in the project unit, or in an explicit unit', () => {
    expect(parseCell(col(metric, 'projection'), '250', n1)).toEqual({ ok: true, value: 250 });
    // 10 in × 25.4 = 254 mm
    expect(parseCell(col(metric, 'projection'), '10 in', n1)).toEqual({ ok: true, value: 254 });
    // imperial project: a bare 8 is inches → 203.2 mm
    expect(parseCell(col(imperial, 'projection'), '8', n1)).toEqual({ ok: true, value: 203.2 });
    expect(parseCell(col(metric, 'projection'), '', n1)).toEqual({ ok: true, value: null });
    expect(parseCell(col(metric, 'projection'), 'abc', n1).ok).toBe(false);
  });

  it('reads whole numbers only in integer columns', () => {
    expect(parseCell(col(metric, 'qty'), ' 1,200 ', n1)).toEqual({ ok: true, value: 1200 });
    expect(parseCell(col(metric, 'qty'), '2.5', n1)).toEqual({
      ok: false,
      message: '"2.5" is not a whole number',
    });
  });

  it('matches select options by value, label or alias, ignoring case and spacing', () => {
    expect(parseOption(NPS_OPTIONS, '6"')).toEqual({ ok: true, value: '6' });
    expect(parseOption(NPS_OPTIONS, 'nps  1 1/2')).toEqual({ ok: true, value: '1 1/2' });
    expect(parseCell(col(metric, 'type'), 'Weld Neck', n1)).toEqual({ ok: true, value: 'WN' });
    expect(parseCell(col(metric, 'rating'), '300#', n1)).toEqual({ ok: true, value: '300' });
    expect(parseOption(NPS_OPTIONS, '7')).toEqual({
      ok: false,
      message: '"7" is not one of the listed options',
    });
  });

  it('reads yes/no words for checkboxes', () => {
    for (const w of ['Y', 'yes', 'TRUE', '1', 'x'])
      expect(parseBoolean(w)).toEqual({ ok: true, value: true });
    for (const w of ['n', 'No', 'false', '0', ''])
      expect(parseBoolean(w)).toEqual({ ok: true, value: false });
    expect(parseBoolean('maybe').ok).toBe(false);
  });

  it('filters options for type-ahead, prefix matches first', () => {
    expect(filterOptions(NPS_OPTIONS, '1').map((o) => o.value)).toEqual([
      '1/2',
      '1',
      '1 1/2',
      '10',
      '12',
      '14',
      '16',
      '18',
    ]);
    // No option starts with "/2"; two contain it.
    expect(filterOptions(NPS_OPTIONS, '/2').map((o) => o.value)).toEqual(['1/2', '1 1/2']);
    expect(filterOptions(NPS_OPTIONS, '')).toHaveLength(NPS_OPTIONS.length);
  });
});

describe('validation', () => {
  it('flags required, minimum, "more than" and cross-row rules', () => {
    const bad: SampleNozzle = { ...n1, id: 'x', mark: 'N2', qty: 0, nps: null, projection: 0 };
    const all = [...rows, bad];
    expect(validateCell(col(metric, 'mark'), bad, all)).toBe('Mark N2 is used by another row');
    expect(validateCell(col(metric, 'qty'), bad, all)).toBe('Must be at least 1');
    expect(validateCell(col(metric, 'nps'), bad, all)).toBe('Required');
    expect(validateCell(col(metric, 'projection'), bad, all)).toBe('Must be more than 0 mm');
    expect(validateCell(col(metric, 'mark'), n1, rows)).toBeUndefined();
  });

  it('never validates computed cells', () => {
    expect(validateCell(col(metric, 'projectionIn'), { ...n1, projection: null }, rows)).toBeUndefined();
  });
});
