// Nozzle and support marks on the sketch (ADR-0033). Coordinates in mm, derived by hand in the comments.
import { bodyLayout, type Element, type NozzleRow, type SupportItem } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { radiusAt, sketchFittings } from './fittings';
import { sketchGeometry } from './geometry';

// Shell ID 1000, t 10 → outside radius 510; 0…2000 (vertical).
const shell: Element = {
  id: 'sh',
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 2000,
};
const table = [{ maxNps: 12, projectionMm: 200 }];
const nozzle = (over: Partial<NozzleRow> = {}): NozzleRow => ({
  id: 'n1',
  mark: 'N1',
  qty: 1,
  nps: 6,
  cls: 150,
  flangeType: 'WN',
  schedule: '40',
  blind: false,
  davit: false,
  ...over,
});
const support = (partId: string, over: Partial<SupportItem['part']> = {}): SupportItem => ({
  id: `s-${partId}`,
  part: { partId, partVersion: '1.0.0', qty: 1, ...over },
});
const vertical = bodyLayout({ orientation: 'vertical', elements: [shell] });
const horizontal = bodyLayout({ orientation: 'horizontal', elements: [shell] });
const fit = (layout: ReturnType<typeof bodyLayout>, nozzles: NozzleRow[], supports: SupportItem[] = []) =>
  sketchFittings(layout, { nozzles, supports, projectionTable: table });

describe('radiusAt', () => {
  it('interpolates the outside outline and is undefined outside the body', () => {
    expect(radiusAt(vertical, 1000)).toBe(510);
    expect(radiusAt(vertical, 2500)).toBeUndefined();
    const cone = bodyLayout({
      orientation: 'vertical',
      elements: [{ ...shell, type: 'cone', diameter2: 500, length: 1000 }],
    });
    // ID 1000 → 500 over 1000: outside radius 510 → 260; halfway 385.
    expect(radiusAt(cone, 500)).toBeCloseTo(385, 6);
  });
});

describe('nozzle marks', () => {
  it('a vertical nozzle at the given elevation ticks out to the right by the table projection', () => {
    // Elevation 1000, 90° → right: from (510, −1000) out 200 to (710, −1000); the cap is NPS 6 × 25.4 × 0.75 = 114.3 each way.
    const [m] = fit(vertical, [nozzle({ elevation: 1000, orientationDeg: 90 })]).nozzles;
    expect(m!.d).toBe('M510 -1000 L710 -1000 M710 -1114.3 L710 -885.7');
    expect(m!.dir).toEqual({ x: 1, y: 0 });
    expect(m!.label).toMatchObject({ text: 'N1', anchor: 'start' });
  });
  it('270° goes left, and the row projection beats the table', () => {
    const [m] = fit(vertical, [nozzle({ elevation: 500, orientationDeg: 270, projection: 300 })]).nozzles;
    expect(m!.d.startsWith('M-510 -500 L-810 -500')).toBe(true);
    expect(m!.label.anchor).toBe('end');
  });
  it('without elevation it sits mid-element; without orientation the sides alternate', () => {
    const { nozzles } = fit(vertical, [nozzle(), nozzle({ id: 'n2', mark: 'N2' })]);
    expect(nozzles[0]!.d.startsWith('M510 -1000')).toBe(true);
    expect(nozzles[1]!.d.startsWith('M-510 -1000')).toBe(true);
  });
  it('a horizontal nozzle ticks up (0°) or down (180°)', () => {
    const [up, down] = fit(horizontal, [
      nozzle({ elevation: 800, orientationDeg: 0 }),
      nozzle({ id: 'n2', mark: 'N2', elevation: 800, orientationDeg: 180 }),
    ]).nozzles;
    expect(up!.d.startsWith('M800 -510 L800 -710')).toBe(true);
    expect(down!.d.startsWith('M800 510 L800 710')).toBe(true);
    expect(up!.label.anchor).toBe('middle');
  });
  it('a nozzle on the apex of a head points along the axis', () => {
    const head: Element = { id: 'h', type: 'head-hemi', diameterBasis: 'ID', diameter: 1000, thickness: 10 };
    const layout = bodyLayout({ orientation: 'vertical', elements: [shell, head] });
    const [m] = fit(layout, [nozzle({ elevation: layout.max })]).nozzles;
    expect(m!.dir).toEqual({ x: 0, y: -1 });
    expect(m!.d.startsWith(`M0 ${-layout.max} L0 ${-layout.max - 200}`)).toBe(true);
  });
  it('rows outside the body or on an unknown element are left out', () => {
    expect(fit(vertical, [nozzle({ elevation: 5000 })]).nozzles).toEqual([]);
    expect(fit(bodyLayout({ orientation: 'vertical', elements: [] }), [nozzle()]).nozzles).toEqual([]);
  });
  it('the bounds hold the tick and the cap (balloons are placed by draft.ts)', () => {
    const f = fit(vertical, [nozzle({ elevation: 1000, orientationDeg: 90 })]);
    expect(f.bounds!.maxX).toBe(710);
    expect(f.bounds!.minY).toBeCloseTo(-1000 - 114.3 - 0, 0);
    expect(fit(vertical, []).bounds).toBeUndefined();
  });
  it('a mark carries the end of its tick and the box of tick and cap, for the balloon', () => {
    const [m] = fit(vertical, [nozzle({ elevation: 1000, orientationDeg: 90 })]).nozzles;
    expect(m!.tip).toEqual({ x: 710, y: -1000 });
    expect(m!.box).toEqual({ minX: 510, minY: -1114.3, maxX: 710, maxY: -885.7 });
  });
});

describe('support marks', () => {
  it('saddles on a horizontal vessel: two at 20 % and 80 % of the tangent-to-tangent span', () => {
    // No head TLs here, so the span is the body: 0…2000 → saddles at 400 and 1600. Each: top width 0.4 R at
    // 0.97 × 510 = 494.7 (z ± 102), foot 0.6 R wide (± 153) at 510 + 0.35 R = 688.5.
    const [s] = fit(horizontal, [], [support('builtin.saddle-set')]).supports;
    expect(s!.d).toBe(
      'M298 494.7 L502 494.7 L553 688.5 L247 688.5 Z M1498 494.7 L1702 494.7 L1753 688.5 L1447 688.5 Z',
    );
  });
  it('legs, base ring, chairs and lugs draw on vertical vessels only; unknown parts draw nothing', () => {
    const all = fit(
      vertical,
      [],
      [
        support('builtin.leg-set'),
        support('builtin.base-ring'),
        support('builtin.anchor-chairs'),
        support('builtin.skirt-base'),
        support('builtin.support-lugs'),
        support('builtin.clip'),
      ],
    ).supports;
    expect(all.map((s) => s.partId)).toEqual([
      'builtin.leg-set',
      'builtin.base-ring',
      'builtin.anchor-chairs',
      'builtin.skirt-base',
      'builtin.support-lugs',
    ]);
    expect(fit(horizontal, [], [support('builtin.leg-set'), support('builtin.base-ring')]).supports).toEqual(
      [],
    );
    expect(fit(vertical, [], [support('builtin.saddle-set')]).supports).toEqual([]);
  });
  it('legs use their L_leg input and extend the view below the vessel', () => {
    const f = fit(vertical, [], [support('builtin.leg-set', { inputValues: { L_leg: 3000 } })]);
    // Legs at ±0.9 × 510 = ±459 from z 0 down to −3000: y = 0 … 3000.
    expect(f.supports[0]!.d).toContain('M-459 0 L-459 3000');
    expect(f.bounds!.maxY).toBeGreaterThanOrEqual(3000);
  });
});

describe('ring girder mark (ADR-0107)', () => {
  it('a box b wide and h + 2·t_r deep on both sides of the shell at its elevation, vertical vessels only', () => {
    // Defaults b 250, h 300, t_r 20 → depth 340; radius 510 at z 1000: x ±510 … ±760, y −1000 … −1340.
    const [s] = fit(vertical, [], [support('builtin.ring-girder', { elevation: 1000 })]).supports;
    expect(s!.partId).toBe('builtin.ring-girder');
    expect(s!.d).toBe(
      'M-510 -1000 L-760 -1000 L-760 -1340 L-510 -1340 Z M510 -1000 L760 -1000 L760 -1340 L510 -1340 Z',
    );
    expect(fit(horizontal, [], [support('builtin.ring-girder')]).supports).toEqual([]);
  });
  it('without an elevation it sits 15 % up the tangent-to-tangent span and uses entered sizes', () => {
    // Span 0 … 2000 → z 300; b 400, h 500, t_r 25 → depth 550: x 510 … 910, y −300 … −850.
    const [s] = fit(
      vertical,
      [],
      [support('builtin.ring-girder', { inputValues: { b: 400, h: 500, t_r: 25 } })],
    ).supports;
    expect(s!.d).toContain('M510 -300 L910 -300 L910 -850 L510 -850 Z');
  });
});

describe('the view grows to hold the marks', () => {
  it('adds the extra bounds with a margin and never shrinks the body view', () => {
    const plain = sketchGeometry(vertical);
    const grown = sketchGeometry(vertical, { minX: 0, minY: 0, maxX: 2000, maxY: 100 });
    const [px, , pw] = plain.viewBox.split(' ').map(Number);
    const [gx, , gw] = grown.viewBox.split(' ').map(Number);
    expect(gx).toBe(px);
    expect(gx! + gw!).toBeGreaterThan(px! + pw!);
    expect(sketchGeometry(vertical, { minX: 0, minY: -100, maxX: 1, maxY: -99 }).viewBox).toBe(plain.viewBox);
  });
});
