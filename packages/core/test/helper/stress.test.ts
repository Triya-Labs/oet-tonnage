// S lookup for the quick-thickness helper (docs/KERNEL.md §20.2, ADR-0088): one spec's rows of a `stress.*`
// table, linear interpolation on the rows' tempC bounds. Real rows come from the vendored
// `stress.sec2d-small` (values quoted from the file; its human verification is in question, oet-datasets #20);
// the `stress.synthetic` table below is a SYNTHETIC fixture with round numbers, not data.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  allowableStress,
  buildDatasetIndex,
  createDatasetResolver,
  quickThickness,
  stressSpecs,
  type DatasetOverride,
} from '../../src/index';

const FILE = fileURLToPath(new URL('../../../../datasets/stress.sec2d-small.json', import.meta.url));
const SEC2D = JSON.parse(readFileSync(FILE, 'utf8')) as unknown;

const SYNTH = {
  name: 'stress.synthetic',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { stress: 'MPa', temperature: 'C' },
  columns: ['spec', 'temp', 'tempC', 'stressMPa'],
  rows: [
    ['X-1', 'RT', null, 120],
    ['X-2', '100 C', 100, 100],
    ['X-2', '300 C', 300, 80],
    ['X-2', 'RT', null, 110],
  ],
};

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const resolver = (overrides: DatasetOverride[] = []) =>
  createDatasetResolver(buildDatasetIndex([SEC2D, SYNTH]).index, [{ layer: 'project', overrides }]);

describe('allowableStress (stress.sec2d-small)', () => {
  const r = resolver();

  it('a listed temperature returns that row (SA-516 Gr.70, 600 F row, tempC 315.6 → 133.8 MPa)', () => {
    const s = allowableStress(r, 'SA-516 Gr.70', 315.6);
    expect(s.ok).toBe(true);
    if (s.ok) {
      expect(s.value.stressMPa).toBe(133.8);
      expect(s.value.spec).toBe('SA-516 Gr.70');
      expect(s.value.rows).toHaveLength(1);
      expect(s.value.basis).toContain('row 600 F');
    }
  });

  it('interpolates linearly between rows: halfway between 600 F (315.6 °C, 133.8) and 650 F (343.3 °C, 129.6)', () => {
    // T = (315.6 + 343.3)/2 = 329.45 °C → S = 133.8 + 0.5 × (129.6 − 133.8) = 133.8 − 2.1 = 131.7
    const s = allowableStress(r, 'sa-516  gr.70', 329.45);
    expect(s.ok).toBe(true);
    if (s.ok) {
      close(s.value.stressMPa, 131.7);
      expect(s.value.rows.map((x) => x.stressMPa)).toEqual([133.8, 129.6]);
      expect(s.value.basis).toContain(
        'S 131.7 MPa (SA-516 Gr.70 at 329.45 °C, stress.sec2d-small v1.1.0: linear between 600 F 315.6 °C 133.8 and 650 F 343.3 °C 129.6)',
      );
    }
  });

  it('SA-240 316 at 300 °C: between 200 °C 134 and 400 °C 111 → 122.5', () => {
    // 134 + (300 − 200)/(400 − 200) × (111 − 134) = 134 − 11.5 = 122.5
    const s = allowableStress(r, 'SA-240 316', 300);
    expect(s.ok && s.value.stressMPa).toBe(122.5);
  });

  it('below the lowest numeric row: that row (SA-516 Gr.70 at 20 °C → the -20~100 F row, 137.9)', () => {
    const s = allowableStress(r, 'SA-516 Gr.70', 20);
    expect(s.ok && s.value.stressMPa).toBe(137.9);
  });

  it('an RT row without a bound is not interpolated when numeric rows exist (SA-240 S32750 at 50 °C → 100 C row 227, not RT 228)', () => {
    const s = allowableStress(r, 'SA-240 S32750', 50);
    expect(s.ok && s.value.stressMPa).toBe(227);
  });

  it('above the highest row, an unknown spec and a missing table are errors', () => {
    // SA-516 Gr.70 highest row 1000 F = 537.8 °C
    const hi = allowableStress(r, 'SA-516 Gr.70', 540);
    expect(hi.ok).toBe(false);
    if (!hi.ok) expect(hi.diagnostic.code).toBe('helper.stress-above-table');
    const unk = allowableStress(r, 'SA-999', 100);
    expect(!unk.ok && unk.diagnostic.code).toBe('helper.stress-spec-unknown');
    const none = allowableStress(r, 'SA-516 Gr.70', 100, { dataset: 'stress.none' });
    expect(!none.ok && none.diagnostic.code).toBe('helper.stress-table-missing');
  });

  it('lists the specs as printed', () => {
    const specs = stressSpecs(r);
    expect(specs).toContain('SA-516 Gr.70');
    expect(specs).toContain('SB-265 Gr.2');
    // 1.1.0 (oet-datasets #26): 13 specs of 1.0.0 + SA-240 410S, 410, S32101, 317L, S30409, S30909, S30815, S31009 = 21
    expect(specs).toContain('SA-240 S30409');
    expect(specs).toHaveLength(21);
  });

  it('a high-temperature grade printed only from 600 C uses its 600 C row below it (SA-240 S30409 at 100 °C → 64, conservative)', () => {
    // Outokumpu Table 8 prints S30409 (304H) at 600/700/800 C only: 64/27/11 MPa. Rows are upper bounds, so at
    // or below 600 °C the 600 C row governs (64 MPa, lower than the RT-400 °C values of SA-240 304, 107-138).
    const s = allowableStress(r, 'SA-240 S30409', 100);
    expect(s.ok && s.value.stressMPa).toBe(64);
    // 650 °C: 64 + (650 − 600)/(700 − 600) × (27 − 64) = 64 − 18.5 = 45.5
    const mid = allowableStress(r, 'SA-240 S30409', 650);
    expect(mid.ok && mid.value.stressMPa).toBe(45.5);
  });
});

describe('allowableStress (synthetic table)', () => {
  it('a spec with only an RT row uses it at any temperature', () => {
    const s = allowableStress(resolver(), 'X-1', 250, { dataset: 'stress.synthetic' });
    expect(s.ok && s.value.stressMPa).toBe(120);
  });

  it('a project override changes the row the lookup reads', () => {
    // override X-2 at 300 C to 60: at 200 °C → 100 + 0.5 × (60 − 100) = 80
    const r = resolver([
      {
        id: 'o1',
        dataset: 'stress.synthetic',
        key: 'X-2|300 C',
        values: { stressMPa: 60 },
      } as DatasetOverride,
    ]);
    const s = allowableStress(r, 'X-2', 200, { dataset: 'stress.synthetic' });
    expect(s.ok && s.value.stressMPa).toBe(80);
    if (s.ok) expect(s.value.basis).toContain('project override');
  });
});

describe('quickThickness with a table S', () => {
  it('cylinder ID 2000 in SA-516 Gr.70 at 329.45 °C, P 1.5, E 1, CA 3 → S 131.7', () => {
    // R = 1003; t = 1.5 × 1003 / (131.7 − 0.9) = 1504.5 / 130.8 = 11.502294; + 3 = 14.502294 → 16
    const r = quickThickness(
      {
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 2000 },
        designPressureMPa: 1.5,
        designTempC: 329.45,
        stress: { spec: 'SA-516 Gr.70' },
        jointEfficiency: 1,
        corrosionAllowance: 3,
        plateSeriesMm: [6, 8, 10, 12, 14, 16],
      },
      { datasets: resolver() },
    );
    expect(r.diagnostics).toEqual([]);
    close(r.stressMPa, 131.7);
    close(r.formulaThicknessMm, 1504.5 / 130.8);
    expect(r.record!.selectedThickness).toBe(16);
    expect(r.record!.calcLine).toContain('linear between 600 F');
  });

  it('a lookup miss is the helper diagnostic', () => {
    const r = quickThickness(
      {
        geometry: { component: 'cylinder', diameterBasis: 'ID', diameter: 2000 },
        designPressureMPa: 1,
        designTempC: 600,
        stress: { spec: 'SA-516 Gr.70' },
        jointEfficiency: 1,
        corrosionAllowance: 0,
        plateSeriesMm: [6],
      },
      { datasets: resolver(), sourceId: 'e9' },
    );
    expect(r.record).toBeUndefined();
    expect(r.diagnostics).toEqual([
      expect.objectContaining({ code: 'helper.stress-above-table', sourceId: 'e9' }),
    ]);
  });
});
