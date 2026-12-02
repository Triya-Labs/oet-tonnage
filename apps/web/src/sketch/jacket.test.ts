// Jackets in the sketch (ADR-0086): the dashed outline follows the kernel's jacket geometry.
import type { Element, VesselJacket } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { jacketMarks } from './jacket';

const head = (id: string): Element => ({
  id,
  type: 'head-ellip',
  diameterBasis: 'ID',
  diameter: 2000,
  thickness: 12,
  straightFlange: 50,
});
const elements: Element[] = [
  head('h1'),
  { id: 's', type: 'shell', diameterBasis: 'ID', diameter: 2000, thickness: 12, length: 2900 },
  head('h2'),
];
const settings = { plateSeriesMm: [] };

describe('jacket marks', () => {
  it('a band jacket: vessel OD → jacket OD at both ends, mirrored', () => {
    // OD 2024 → r 1012; Dj 2124 + 2 × 8 → r 1070; band 500 … 2500 (y = −z on a vertical sketch)
    const j: VesselJacket = { id: 'j', kind: 'conventional', bottom: 500, top: 2500, gap: 50, thickness: 8 };
    const [m] = jacketMarks({ orientation: 'vertical', elements, jackets: [j] }, settings);
    expect(m!.d).toBe(
      'M1012 -500 L1070 -500 L1070 -2500 L1012 -2500 M-1012 -500 L-1070 -500 L-1070 -2500 L-1012 -2500',
    );
  });

  it('a jacket head starts at its apex: gap + jacket t below the vessel apex', () => {
    // vessel apex z = −512; jacket head tangent −31, outside depth 531 + 8 → apex −570 = −512 − 50 − 8
    const j: VesselJacket = {
      id: 'j',
      kind: 'conventional',
      bottomHead: true,
      top: 2400,
      gap: 50,
      thickness: 8,
    };
    const [m] = jacketMarks({ orientation: 'vertical', elements, jackets: [j] }, settings);
    expect(m!.d.startsWith('M0 570 L')).toBe(true);
  });

  it('leaves out a jacket the kernel cannot place', () => {
    const j: VesselJacket = { id: 'j', kind: 'conventional', bottom: 500, top: 3100, gap: 50, thickness: 8 };
    expect(jacketMarks({ orientation: 'vertical', elements, jackets: [j] }, settings)).toEqual([]);
  });
});
