// The tube layout against the published tube-count table `tubecount.ch330` (ADR-0061, ADR-0065, issue #90).
// ROADMAP M5 tube-count acceptance, as restated by the maintainer on 2026-12-02 (#102): the layout stays at least
// as close to the table as measured in ADR-0065, pass count by pass count (±2 % on every row is not reachable).
// Rows: only those with a printed OTL (page 1, shells 8.07–19¼ in); the table's triangles are drawn at 30°, its
// squares at 90°; lane 16 mm (DEFAULT_TUBE_LAYOUT). Error = drawn holes / published count − 1.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUBE_LAYOUT, tubeLayout } from '../../src/index';

const FILE = fileURLToPath(new URL('../../../../datasets/tubecount.ch330.json', import.meta.url));
const data = JSON.parse(readFileSync(FILE, 'utf8')) as { columns: string[]; rows: unknown[][] };
interface Row {
  layout: string;
  passes: number;
  count: number;
  otlMm: number | null;
  odMm: number;
  pitchMm: number;
}
const rows = data.rows.map(
  (r) => Object.fromEntries(data.columns.map((c, i) => [c, r[i]])) as unknown as Row,
);
const printed = rows.filter((r) => typeof r.otlMm === 'number');

function errors(passes: number): number[] {
  return printed
    .filter((r) => r.passes === passes)
    .map((r) => {
      const l = tubeLayout({
        otlMm: r.otlMm!,
        tubeOdMm: r.odMm,
        pitchMm: r.pitchMm,
        layoutDeg: r.layout === 'square' ? 90 : 30,
        passes,
        uTube: false,
        laneWidthMm: DEFAULT_TUBE_LAYOUT.laneWidthMm,
      });
      if (!l.ok) throw new Error(l.diagnostic.message);
      return l.value.holeCount / r.count - 1;
    });
}

describe('tube layout vs tubecount.ch330 (M5 acceptance, ADR-0065, #102)', () => {
  it('uses the 197 rows with a printed OTL', () => {
    expect(printed.length).toBe(197);
  });

  // Measured with this layout (ADR-0065): rows within ±2 %, mean error %.
  const measured: [passes: number, rows: number, within2: number, meanPct: number][] = [
    [1, 42, 19, -0.12],
    [2, 41, 22, 0.69],
    [4, 41, 11, 2.18],
    [6, 40, 8, -5.89],
    [8, 33, 6, -6.11],
  ];
  for (const [passes, n, within2, meanPct] of measured) {
    it(`${passes} pass${passes === 1 ? '' : 'es'}: ${within2} of ${n} rows within ±2 %, mean ${meanPct} %`, () => {
      const e = errors(passes);
      expect(e.length).toBe(n);
      expect(e.filter((x) => Math.abs(x) <= 0.02).length).toBeGreaterThanOrEqual(within2);
      const mean = (100 * e.reduce((a, b) => a + b, 0)) / e.length;
      // Not worse than measured: |mean| may shrink, never grow by more than 0.05 percentage points.
      expect(Math.abs(mean)).toBeLessThanOrEqual(Math.abs(meanPct) + 0.05);
    });
  }
});
