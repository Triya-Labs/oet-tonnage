import { describe, expect, it } from 'vitest';
import { deltaChip } from './delta';

describe('deltaChip', () => {
  it('shows the signed change in tonnes', () => {
    // 12 590 kg − 12 000 kg = 590 kg = 0.59 t (summary masses show t to 2 decimals)
    expect(deltaChip(12000, 12590, 'metric')).toEqual({ direction: 'up', text: '+0.59 t' });
    expect(deltaChip(12590, 12000, 'metric')).toEqual({ direction: 'down', text: '−0.59 t' });
  });

  it('shows nothing for no change or a change that rounds to zero', () => {
    expect(deltaChip(12000, 12000, 'metric')).toBeNull();
    // 3 kg = 0.003 t → 0.00 t at 2 decimals
    expect(deltaChip(12000, 12003, 'metric')).toBeNull();
    expect(deltaChip(Number.NaN, 5, 'metric')).toBeNull();
  });

  it('formats in short tons for imperial projects', () => {
    // 1 000 kg = 1.10231 short tons → 1.10 sh tn
    const c = deltaChip(0, 1000, 'imperial');
    expect(c?.direction).toBe('up');
    expect(c?.text.startsWith('+1.10')).toBe(true);
  });
});
