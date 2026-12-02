import { describe, expect, it } from 'vitest';
import { localizeLabel } from './lineLabel';

describe('localizeLabel', () => {
  it('leaves a metric label byte for byte', () => {
    const s = 'Operating liquid, tank, 850 kg/m³, level 3000 mm';
    expect(localizeLabel(s, 'metric')).toBe(s);
  });

  it('converts the SI numbers a kernel label carries', () => {
    // 850 kg/m³ ÷ 16.01846337 = 53.07 lb/ft³ (step 0.1 → 53.1); 3000 mm ÷ 25.4 = 118.11 in = 118 1/8 in (step 1/8)
    expect(localizeLabel('Operating liquid, tank, 850 kg/m³, level 3000 mm', 'imperial')).toBe(
      'Operating liquid, tank, 53.1 lb/ft³, level 118 1/8 in',
    );
    // 1000 kg/m³ → 62.43 lb/ft³ → 62.4
    expect(localizeLabel('Site hydrotest water, 1000 kg/m³, full', 'imperial')).toBe(
      'Site hydrotest water, 62.4 lb/ft³, full',
    );
  });

  it('converts lengths, volumes and elevations, and keeps digits that are not quantities', () => {
    // 6000 mm = 236.22 in = 236 1/4 in; 0.5 m³ = 17.657 ft³ (step 0.01)
    expect(localizeLabel('Pipe run NPS 4 SCH 40 × 6000 mm', 'imperial')).toBe(
      'Pipe run NPS 4 SCH 40 × 236 1/4 in',
    );
    expect(localizeLabel('Coil fluid, 0.5 m³', 'imperial')).toBe('Coil fluid, 17.66 ft³');
    expect(localizeLabel('Platform EL 6000, 180° × 900 mm', 'imperial')).toBe(
      'Platform EL 236 1/4 in, 180° × 35 3/8 in',
    );
  });

  it('reads grouped numbers', () => {
    expect(localizeLabel('Insulation (mineral-wool) 1,200 mm', 'imperial')).toContain('47 1/4 in');
  });
});
