import { describe, expect, it } from 'vitest';
import { lengthText, unitVars } from './unitText';

describe('unitText', () => {
  it('writes a length with its unit in the project units', () => {
    expect(lengthText(50, 'metric')).toBe('50 mm');
    // 50 mm ÷ 25.4 = 1.97 in → 2 in at the 1/8 in step
    expect(lengthText(50, 'imperial')).toBe('2 in');
  });

  it('gives the unit labels and the metric numbers of the help strings in either system', () => {
    const m = unitVars('metric');
    expect(m).toMatchObject({ len: 'mm', linear: 'kg/m', areal: 'kg/m²', density: 'kg/m³', mm150: '150 mm' });
    expect(m['plates']).toBe('6000, 8000 or 10000 mm');
    const i = unitVars('imperial');
    expect(i).toMatchObject({
      len: 'in',
      linear: 'lb/ft',
      areal: 'lb/ft²',
      density: 'lb/ft³',
      mm08: '0.03 in',
    });
    // 150 mm ÷ 25.4 = 5.91 in = 5 7/8 in at the 1/8 in step
    expect(i['mm150']).toBe('5 7/8 in');
  });
});
