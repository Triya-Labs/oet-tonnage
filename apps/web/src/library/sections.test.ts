// The one pick list of steel sections: every section table, the user's own rows, weights in the user's units.
import { describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { tablesInUse } from './available';
import { sectionOptions } from './sections';

const { env } = await loadBaseEnvironment();

describe('sectionOptions', () => {
  it('lists every section once, the home region first', () => {
    const rows = [...env.datasets!.datasets]
      .filter(([name]) => name.startsWith('section.'))
      .reduce((n, [, d]) => n + d.rows.size, 0);
    const metric = sectionOptions(env.datasets, 'metric');
    expect(metric).toHaveLength(rows);
    expect(new Set(metric.map((o) => o.value)).size).toBe(rows);
    expect(metric[0]!.value).toMatch(/^IS/);
    expect(sectionOptions(env.datasets, 'imperial')[0]!.value).toMatch(/^(W|L|C|M)/);
    const angles = metric.map((o) => o.value).filter((v) => /^ISA (20|50|100)X\1X/.test(v));
    expect(angles.indexOf('ISA 50X50X6')).toBeLessThan(angles.indexOf('ISA 100X100X6'));
    expect(angles.indexOf('ISA 100X100X8')).toBeLessThan(angles.indexOf('ISA 100X100X10'));
    // ISMC 100: 9.56 kg/m ÷ 1.488164 = 6.42 lb/ft.
    const of = (units: 'metric' | 'imperial') =>
      sectionOptions(env.datasets, units).find((o) => o.value === 'ISMC 100')!.detail;
    expect(of('metric')).toMatch(/^9\.\d+ kg\/m$/);
    expect(of('imperial')).toMatch(/^6\.\d+ lb\/ft$/);
  });

  it('includes a section the user added', () => {
    const own = [
      {
        id: '0190a1b2-0000-7000-8000-000000000001',
        dataset: 'section.is',
        key: 'ISMC 999',
        values: { series: 'ISMC', kgPerM: 99.9 },
      },
    ];
    expect(sectionOptions(tablesInUse(env, own), 'metric').some((o) => o.value === 'ISMC 999')).toBe(true);
  });
});
