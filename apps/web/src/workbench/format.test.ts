import { describe, expect, it } from 'vitest';
import { formatSummaryMass } from './format';

describe('formatSummaryMass', () => {
  it('shows kg as tonnes to 2 decimals (PRD §20 summaries)', () => {
    // 5561.01 kg = 5.56101 t → 5.56 t
    expect(formatSummaryMass(5561.01, 'metric')).toEqual({ text: '5.56', unit: 't' });
  });
  it('shows a dash when there is no value', () => {
    expect(formatSummaryMass(undefined, 'metric').text).toBe('—');
  });
});
