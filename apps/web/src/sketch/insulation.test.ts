// Insulation bands in the sketch (ADR-0041): each covered element's outline pushed outwards along its normal by
// the cumulative layer thickness, with a minimum drawn thickness so thin layers stay visible. mm.
import { bodyLayout, type Element, type InsulationLayer } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { insulationBands, MIN_BAND_FRACTION, offsetOutline } from './insulation';

const el = (id: string, type: Element['type'], extra: Partial<Element> = {}): Element => ({
  id,
  type,
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  ...extra,
});

const layer = (id: string, patch: Partial<InsulationLayer> = {}): InsulationLayer => ({
  id,
  elementIds: [],
  kind: 'hot',
  thickness: 50,
  density: 100,
  claddingKgPerM2: 2,
  extraPct: 0,
  ...patch,
});

describe('offsetOutline', () => {
  it('a straight shell moves out by the thickness: r 510 → 560, z unchanged', () => {
    expect(
      offsetOutline(
        [
          { z: 0, r: 510 },
          { z: 2000, r: 510 },
        ],
        50,
      ),
    ).toEqual([
      { z: 0, r: 560 },
      { z: 2000, r: 560 },
    ]);
  });

  it('along a 45° wall the normal is (1, −1)/√2: a point moves 50 mm perpendicular to the wall', () => {
    // Wall from (r 100, z 0) to (r 200, z 100): tangent (100, 100) → outward normal (nr, nz) = (dz, −dr)/√2.
    const [a] = offsetOutline(
      [
        { z: 0, r: 100 },
        { z: 100, r: 200 },
      ],
      50,
    );
    expect(a!.r).toBeCloseTo(100 + 50 / Math.SQRT2, 9);
    expect(a!.z).toBeCloseTo(0 - 50 / Math.SQRT2, 9);
  });

  it('never goes through the axis', () => {
    const o = offsetOutline(
      [
        { z: 0, r: 0 },
        { z: 10, r: 100 },
      ],
      1000,
    );
    expect(o.every((p) => p.r >= 0)).toBe(true);
  });
});

describe('insulationBands', () => {
  const elements = [
    el('sk', 'skirt', { diameter: 1020, length: 1000 }),
    el('h1', 'head-hemi'),
    el('sh', 'shell', { length: 2000 }),
    el('h2', 'head-hemi'),
  ];
  const layout = bodyLayout({ orientation: 'vertical', elements });

  it('an empty element list covers everything except the skirt', () => {
    const bands = insulationBands(layout, [layer('L1')], 'vertical');
    expect(bands.map((b) => b.elementId).sort()).toEqual(['h1', 'h2', 'sh']);
    expect(bands.every((b) => b.layerId === 'L1' && b.kind === 'hot')).toBe(true);
  });

  it('named elements only; unknown ids and zero thickness are skipped', () => {
    expect(
      insulationBands(layout, [layer('L1', { elementIds: ['sh', 'nope'] })], 'vertical').map(
        (b) => b.elementId,
      ),
    ).toEqual(['sh']);
    expect(insulationBands(layout, [layer('L1', { thickness: 0 })], 'vertical')).toEqual([]);
  });

  it('the shell band is the outline at OD/2 + t: 510 + 50 = 560 on both sides, z 0…2000 (vertical: y = −z)', () => {
    const [b] = insulationBands(layout, [layer('L1', { elementIds: ['sh'] })], 'vertical');
    expect(b!.d).toBe('M560 0 L560 -2000 L-560 -2000 L-560 0 Z');
  });

  it('layers stack: the second layer on the same element is drawn from the first one outwards, outermost painted first', () => {
    const bands = insulationBands(
      layout,
      [
        layer('L1', { elementIds: ['sh'], thickness: 100 }),
        layer('L2', { elementIds: ['sh'], thickness: 80 }),
      ],
      'vertical',
    );
    expect(bands.map((b) => b.layerId)).toEqual(['L2', 'L1']);
    expect(bands[0]!.d).toContain('M690 '); // 510 + 100 + 80
    expect(bands[1]!.d).toContain('M610 ');
  });

  it('a layer thinner than the minimum drawn thickness is drawn at the minimum', () => {
    const extent = Math.max(layout.max - layout.min, 2 * layout.maxRadius);
    const min = MIN_BAND_FRACTION * extent;
    const [b] = insulationBands(layout, [layer('L1', { elementIds: ['sh'], thickness: 1 })], 'vertical');
    expect(b!.d.startsWith(`M${Math.round((510 + min) * 10) / 10} `)).toBe(true);
  });
});
