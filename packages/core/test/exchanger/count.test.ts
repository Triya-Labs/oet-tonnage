// Exchanger tube count (docs/KERNEL.md §6.2, ADR-0056): OTL from the preset (§6.1) → layout → countEstimated;
// a datasheet count wins. Synthetic preset rows mirror the vendored FIXED / U-TUBE rule (600, 16, 24).
// Shell ID 136 ≤ 600 → OTL = 136 − 16 = 120 mm, the OTL of the hand-counted layouts in layout.test.ts.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createDatasetResolver,
  exchangerTubeCount,
  type ExchangerBody,
} from '../../src/index';
import { uid } from '../fixtures/evaluate';

const OTL = {
  name: 'preset.otl-clearance',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['key', 'idBreakMm', 'clearanceSmallMm', 'clearanceLargeMm'],
  rows: [
    ['FIXED', 600, 16, 24],
    ['U-TUBE', 600, 16, 24],
  ],
};
const INDEX = buildDatasetIndex([OTL]).index;
const resolver = () => createDatasetResolver(INDEX);

function body(letters: string, tubes: Partial<ExchangerBody['tubes']> = {}): ExchangerBody {
  return {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements: [
      { id: uid('e1'), type: 'shell', diameterBasis: 'ID', diameter: 136, thickness: 8, length: 3000 },
    ],
    tema: { front: letters[0]!, shell: letters[1]!, rear: letters[2]! },
    tubes: {
      od: 19,
      wall: 2,
      wallBasis: 'mm',
      length: 3000,
      pitch: 25,
      layoutDeg: 90,
      passes: 1,
      uTube: letters[2] === 'U',
      ...tubes,
    },
    tubesheets: [],
    baffles: { type: 'single', thickness: 6 },
  };
}

describe('exchangerTubeCount', () => {
  it('BEM, 90° square, 1 pass: OTL 120 → 13 tubes estimated by layout', () => {
    // Hand count in layout.test.ts: 13 holes. Area check π·50.5²/625 = 12.819.
    const r = exchangerTubeCount(resolver(), body('BEM'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const v = r.value;
    expect(v.otl.otlMm).toBe(120);
    expect(v).toMatchObject({ countEstimated: 13, holesEstimated: 13, count: 13, source: 'estimated' });
    expect(v.method).toBe('layout');
    expect(v.layout?.holeCount).toBe(13);
    expect(v.formulaHoles).toBeCloseTo(12.819, 3);
    expect(v.note).toBe(
      '13 tubes estimated: 90° layout, pitch 25 mm, OD 19 mm, 1 pass inside OTL 120 mm (area check 12.8 holes)',
    );
    expect(v.diagnostics).toEqual([]);
  });

  it('a datasheet count wins; the estimate stays alongside', () => {
    const r = exchangerTubeCount(resolver(), body('BEM', { count: 13, countEstimated: 99 }));
    expect(r.ok && r.value).toMatchObject({ count: 13, source: 'datasheet', countEstimated: 13 });
    if (r.ok) expect(r.value.note).toBe('13 tubes from the datasheet (layout estimate 13)');
  });

  it('a datasheet count more than 10 % off the estimate gets an info note', () => {
    // |10 − 13| / 13 = 23 % > 10 %.
    const r = exchangerTubeCount(resolver(), body('BEM', { count: 10 }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.count).toBe(10);
    expect(r.value.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'info',
        code: 'exchanger.tube-count-differs',
        path: 'body.tubes.count',
      }),
    ]);
  });

  it('BEU, 2 passes, lane 10, min bend 20: 4 U-tubes (8 holes) with bend lengths', () => {
    // layout.test.ts: rows ±20 (3 each), ±45 (1 each) → 8 holes, 4 U-tubes, Σπ·R = 105π = 329.867 mm.
    const r = exchangerTubeCount(resolver(), body('BEU', { passes: 2 }), {
      laneWidthMm: 10,
      minBendRadiusMm: 20,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ countEstimated: 4, holesEstimated: 8, otl: { key: 'U-TUBE' } });
    expect(r.value.layout?.uTube?.bendLengthTotalMm).toBeCloseTo(329.867, 3);
    expect(r.value.note).toContain('4 U-tubes estimated');
  });

  it('defaults: lane 16 mm, min bend 1.5 × OD', () => {
    // BEM 2 passes: lane half width 8 + 9.5 = 17.5 → rows y = ±17.5, ±42.5.
    // y = 17.5: x² ≤ 2550.25 − 306.25 = 2244 → |x| ≤ 47.4 → 3; y = 42.5: x² ≤ 744 → |x| ≤ 27.3 → 3. → 12.
    const r = exchangerTubeCount(resolver(), body('BEM', { passes: 2 }));
    expect(r.ok && r.value.countEstimated).toBe(12);
    expect(r.ok && r.value.layout?.lanes[0]?.halfWidthMm).toBe(17.5);
  });

  it('the impingement plate in the body removes tubes', () => {
    // Plate 80 × 6: cut y > 29.22 → (0, 50) removed from the 13 → 12.
    const b = { ...body('BEM'), impingement: { width: 80, length: 200, thickness: 6 } };
    const r = exchangerTubeCount(resolver(), b);
    expect(r.ok && r.value.countEstimated).toBe(12);
  });

  it('falls back to the formula above the layout limit', () => {
    // maxLayoutHoles 10 < 12.819 → formula: 12.819 → 12 (multiple of 1 pass).
    const r = exchangerTubeCount(resolver(), body('BEM'), { maxLayoutHoles: 10 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ method: 'formula', countEstimated: 12, holesEstimated: 12 });
    expect(r.value.layout).toBeUndefined();
    expect(r.value.diagnostics).toEqual([
      expect.objectContaining({ severity: 'info', code: 'exchanger.layout-formula' }),
    ]);
  });

  it('errors: OTL row missing, U-tube with odd passes, pitch ≤ OD', () => {
    const code = (r: ReturnType<typeof exchangerTubeCount>) => (r.ok ? undefined : r.diagnostic.code);
    expect(code(exchangerTubeCount(resolver(), body('AES')))).toBe('dataset.row-missing');
    expect(code(exchangerTubeCount(resolver(), body('BEU', { passes: 3 })))).toBe('exchanger.u-tube-passes');
    expect(code(exchangerTubeCount(resolver(), body('BEM', { pitch: 19 })))).toBe(
      'exchanger.pitch-too-small',
    );
  });

  it('records the OTL preset row as used', () => {
    const res = resolver();
    exchangerTubeCount(res, body('BEM'));
    expect(Object.keys(res.used()).some((k) => k.includes('FIXED'))).toBe(true);
  });

  describe('NTIW baffles: tubes only in the band between the window chords (KERNEL §6.2, ADR-0063)', () => {
    const ntiw = (letters: string, tubes: Partial<ExchangerBody['tubes']> = {}, cutPct?: number) => ({
      ...body(letters, tubes),
      baffles: {
        type: 'ntiw' as const,
        thickness: 6,
        ...(cutPct === undefined ? {} : { cutPct }),
      },
    });

    it('BEM 90°, cut 25 % (default): band |y| ≤ 136 × (0.5 − 0.25) = 34 → rows j = −1, 0, 1 → 11 tubes', () => {
      // 13-hole layout (centres i·25, j·25, i² + j² ≤ 50.5²/625 = 4.08): j = 0 → i = −2…2 (5);
      // j = ±1 → i² ≤ 3.08 → i = −1, 0, 1 (3 each); j = ±2 (|y| = 50 > 34) removed. 5 + 3 + 3 = 11.
      const r = exchangerTubeCount(resolver(), ntiw('BEM'));
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.value).toMatchObject({ countEstimated: 11, holesEstimated: 11, count: 11, ntiwBandMm: 34 });
      expect(r.value.layout?.holeCount).toBe(11);
      expect(r.value.layout?.holes.every((h) => Math.abs(h.y) <= 34)).toBe(true);
      expect(r.value.layout?.compartmentHoles).toEqual([11]);
      expect(r.value.note).toContain('NTIW band |y| ≤ 34 mm');
    });

    it('an entered cut of 40 % → band 136 × 0.1 = 13.6 → only row j = 0 → 5 tubes', () => {
      const r = exchangerTubeCount(resolver(), ntiw('BEM', {}, 0.4));
      expect(r.ok && r.value.countEstimated).toBe(5);
    });

    it('U-tubes keep paired legs: rows ±20 stay, ±45 go → 3 U-tubes, bends 3 × π × 20', () => {
      // layout.test.ts BEU (lane 10, min bend 20): rows ±20 (3 holes each), ±45 (1 each). Band 34 keeps ±20:
      // 6 holes = 3 U-tubes, every bend radius 20 → Σ π·R = 60π = 188.496 mm, mean R = 20.
      const r = exchangerTubeCount(resolver(), ntiw('BEU', { passes: 2 }), {
        laneWidthMm: 10,
        minBendRadiusMm: 20,
      });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.value).toMatchObject({ countEstimated: 3, holesEstimated: 6 });
      expect(r.value.layout?.uTube).toMatchObject({ legHoles: 3, meanBendRadiusMm: 20, maxBendRadiusMm: 20 });
      expect(r.value.layout?.uTube?.bendLengthTotalMm).toBeCloseTo(60 * Math.PI, 9);
    });

    it('formula path: holes × the band share of the centre-limit circle', () => {
      // Rc = 50.5, d = 34: seg = Rc²·acos(d/Rc) − d·√(Rc² − d²); share = 1 − 2·seg/(π·Rc²).
      // holes = π·Rc²/625 × share = 12.819 × 0.78692 = 10.09 → 10 (1 pass).
      const rc = 50.5;
      const d = 34;
      const seg = rc * rc * Math.acos(d / rc) - d * Math.sqrt(rc * rc - d * d);
      const share = 1 - (2 * seg) / (Math.PI * rc * rc);
      const holes = ((Math.PI * rc * rc) / 625) * share;
      expect(holes).toBeCloseTo(10.09, 2);
      const r = exchangerTubeCount(resolver(), ntiw('BEM'), { maxLayoutHoles: 10 });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.value).toMatchObject({ method: 'formula', countEstimated: 10, holesEstimated: 10 });
      expect(r.value.formulaHoles).toBeCloseTo(holes, 9);
    });

    it('a datasheet count still wins', () => {
      const r = exchangerTubeCount(resolver(), ntiw('BEM', { count: 13 }));
      expect(r.ok && r.value).toMatchObject({ count: 13, countEstimated: 11 });
    });

    it('other baffle types keep the whole tube field', () => {
      const r = exchangerTubeCount(resolver(), body('BEM'));
      expect(r.ok && r.value.countEstimated).toBe(13);
      expect(r.ok && r.value.ntiwBandMm).toBeUndefined();
    });
  });

  // ROADMAP M5 acceptance: "tube count within ±2 % of published table rows in fixtures". The published
  // fixture is tubecount.ch330; the layout does not reach ±2 % on every row (ADR-0065, statistics pinned in
  // tubecount-table.test.ts). The acceptance waits for the maintainer's decision (issue #102).
  it.todo('within ±2 % of the published tube-count table rows');
});
