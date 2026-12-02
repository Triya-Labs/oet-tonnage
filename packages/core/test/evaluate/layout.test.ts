// Body layout (docs/KERNEL.md §16.8, ADR-0032): element positions along the axis from the first tangent line
// and the outside outline the sketch draws. Expected values are derived by hand in the comments (mm).
import { describe, expect, it } from 'vitest';
import { OUTLINE_ARC_POINTS, bodyLayout, headGeometry, type Element } from '../../src/index';
import { uid } from '../fixtures/evaluate';

function close(actual: number | undefined, expected: number, abs = 1e-6): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected)).toBeLessThan(abs);
}

const el = (id: string, e: Omit<Element, 'id'>): Element => ({ id: uid(id), ...e });
const ellip = (id: string, D: number, t: number, sf: number): Element =>
  el(id, { type: 'head-ellip', diameterBasis: 'ID', diameter: D, thickness: t, straightFlange: sf });
const shell = (id: string, D: number, t: number, L: number): Element =>
  el(id, { type: 'shell', diameterBasis: 'ID', diameter: D, thickness: t, length: L });

describe('bodyLayout — column with skirt (column-trays-ss stack)', () => {
  // Skirt OD 1820 t 10 L 3000; 2:1 heads ID 1800 t 10 sf 50; shell ID 1800 t 10 L 23900.
  const elements = [
    el('a1', { type: 'skirt', diameterBasis: 'OD', diameter: 1820, thickness: 10, length: 3000 }),
    ellip('a2', 1800, 10, 50),
    shell('a3', 1800, 10, 23900),
    ellip('a4', 1800, 10, 50),
  ];
  const layout = bodyLayout({ orientation: 'vertical', elements });
  const [skirt, bottom, sh, top] = layout.elements;

  it('hangs the skirt below the bottom tangent line', () => {
    // Skirt ends at the datum (bottom TL): −3000 … 0; outside radius 1820 / 2 = 910.
    expect(skirt).toMatchObject({ start: -3000, end: 0, valid: true, index: 0 });
    expect(skirt!.outline).toEqual([
      { z: -3000, r: 910 },
      { z: 0, r: 910 },
    ]);
  });

  it('puts the bottom dish below the datum and its straight flange above', () => {
    // 2:1 depth = D/4 = 1800/4 = 450; outside depth = 450 + 10 = 460 → start −460; sf 50 → end 50.
    close(bottom!.start, -460);
    close(bottom!.end, 50);
    // Apex on the axis; last point at the top of the straight flange, r = 900 + 10 = 910.
    expect(bottom!.outline[0]).toEqual({ z: -460, r: 0 });
    expect(bottom!.outline.at(-1)).toEqual({ z: 50, r: 910 });
    // The tangent-line point: r = 910 at z = 0.
    expect(bottom!.outline).toContainEqual({ z: 0, r: 910 });
  });

  it('stacks the shell and the top head additively', () => {
    // Shell 50 … 50 + 23900 = 23950. Top head: sf 23950 … 24000 (TL), dish to 24000 + 460 = 24460.
    expect(sh).toMatchObject({ start: 50, end: 23950 });
    close(top!.start, 23950);
    close(top!.end, 24460);
    expect(top!.outline.at(-1)).toEqual({ z: 24460, r: 0 });
    // TL–TL = 24000 = 23900 + 2 × 50.
    expect(layout.tangentLines).toEqual([0, 24000]);
    expect(layout.min).toBe(-3000);
    close(layout.max, 24460);
    expect(layout.maxRadius).toBe(910);
  });

  it('keeps outline points ascending in z', () => {
    for (const l of layout.elements) {
      for (let i = 1; i < l.outline.length; i++) {
        expect(l.outline[i]!.z).toBeGreaterThanOrEqual(l.outline[i - 1]!.z - 1e-9);
      }
    }
  });
});

describe('bodyLayout — head outlines', () => {
  it('hemispherical head: a circle of R + t about the tangent line', () => {
    // ID 1000, t 10 → outside radius 510. Point 8 of 16 is at 45°: r = 510 sin 45° = 360.6245, z = −360.6245.
    const l = bodyLayout({
      orientation: 'vertical',
      elements: [el('b1', { type: 'head-hemi', diameterBasis: 'ID', diameter: 1000, thickness: 10 })],
    }).elements[0]!;
    expect(l.outline).toHaveLength(OUTLINE_ARC_POINTS + 2);
    close(l.outline[8]!.r, 360.6245, 1e-4);
    close(l.outline[8]!.z, -360.6245, 1e-4);
    close(l.start, -510);
    expect(l.end).toBe(0);
  });

  it('torispherical head: crown and knuckle arcs meet at the knuckle angle and match the kernel depth', () => {
    // ID 2000 (R 1000), t 10, Rc = D = 2000, rk = 0.06·D = 120 (KERNEL §2 defaults).
    // hc = √((2000 − 120)² − (1000 − 120)²) = √(3 534 400 − 774 400) = √2 760 000 = 1661.3248
    // depth = Rc − hc = 338.6752; apex z = hc − (Rc + t) = 1661.3248 − 2010 = −348.6752.
    // sin α = 880 / 1880 → junction r = (Rc + t)·sin α = 2010 × 0.4680851 = 940.8511,
    //   z = −(rk + t)·cos α = −130 × (1661.3248 / 1880) = −114.8789.
    const e = el('c1', { type: 'head-tori', diameterBasis: 'ID', diameter: 2000, thickness: 10 });
    const l = bodyLayout({ orientation: 'vertical', elements: [e] }).elements[0]!;
    const g = headGeometry({ type: 'head-tori', diameter: 2000, thickness: 10 });
    close(g.depthMm, 338.6752, 1e-4);
    close(l.outline[0]!.z, -348.6752, 1e-4);
    close(l.start, -g.outsideDepthMm, 1e-9);
    close(l.outline[OUTLINE_ARC_POINTS]!.r, 940.8511, 1e-4);
    close(l.outline[OUTLINE_ARC_POINTS]!.z, -114.8789, 1e-4);
    // Knuckle ends vertical at the tangent line: r = R + t = 1010, z = 0.
    expect(l.outline.at(-1)).toEqual({ z: 0, r: 1010 });
  });

  it('flat head + cone: a plate below the datum, then a taper', () => {
    // Flat ID 1000 t 30: −30 … 0, outline (−30, 0), (−30, 530), (0, 530).
    // Cone ID 1000 → 600, t 10, L 400: r1 = 500 + 10 = 510, r2 = 300 + 10 = 310, 0 … 400.
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [
        el('d1', { type: 'head-flat', diameterBasis: 'ID', diameter: 1000, thickness: 30 }),
        el('d2', {
          type: 'cone',
          diameterBasis: 'ID',
          diameter: 1000,
          diameter2: 600,
          thickness: 10,
          length: 400,
        }),
      ],
    });
    expect(layout.elements[0]!.outline).toEqual([
      { z: -30, r: 0 },
      { z: -30, r: 530 },
      { z: 0, r: 530 },
      { z: 0, r: 530 },
    ]);
    expect(layout.elements[1]!.outline).toEqual([
      { z: 0, r: 510 },
      { z: 400, r: 310 },
    ]);
  });
});

describe('bodyLayout — other stacks', () => {
  it('horizontal drum: datum at the left tangent line', () => {
    // 2:1 heads ID 2000 t 12 sf 40, shell L 5920 → TL–TL = 5920 + 80 = 6000.
    // Outside depth 2000/4 + 12 = 512 → −512 … 6512.
    const layout = bodyLayout({
      orientation: 'horizontal',
      elements: [ellip('e1', 2000, 12, 40), shell('e2', 2000, 12, 5920), ellip('e3', 2000, 12, 40)],
    });
    expect(layout.orientation).toBe('horizontal');
    expect(layout.tangentLines).toEqual([0, 6000]);
    close(layout.min, -512);
    close(layout.max, 6512);
    expect(layout.maxRadius).toBe(1012);
  });

  it('no head first: datum at the start of the first element; OD basis radius', () => {
    // Shell OD 1016 t 10 L 2000 → r = 508, 0 … 2000; sphere-shell after it is not typical but stacks.
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [
        el('f1', { type: 'shell', diameterBasis: 'OD', diameter: 1016, thickness: 10, length: 2000 }),
      ],
    });
    expect(layout.elements[0]).toMatchObject({
      start: 0,
      end: 2000,
      outline: [
        { z: 0, r: 508 },
        { z: 2000, r: 508 },
      ],
    });
    expect(layout.tangentLines).toEqual([]);
  });

  it('sphere shell: a circle of its OD', () => {
    // ID 3000 t 20 → OD 3040, r 1520: 0 … 3040, widest point (1520, 1520).
    const l = bodyLayout({
      orientation: 'vertical',
      elements: [el('g1', { type: 'sphere-shell', diameterBasis: 'ID', diameter: 3000, thickness: 20 })],
    }).elements[0]!;
    expect(l).toMatchObject({ start: 0, end: 3040, valid: true });
    close(l.outline[OUTLINE_ARC_POINTS]!.z, 1520);
    close(l.outline[OUTLINE_ARC_POINTS]!.r, 1520);
  });

  it('two leading skirts stack downward, the nearest one ending at the datum', () => {
    // Skirt A L 1000 (listed first), skirt B L 2000, shell L 5000: B −2000 … 0, A −3000 … −2000.
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [
        el('h1', { type: 'skirt', diameterBasis: 'OD', diameter: 1000, thickness: 8, length: 1000 }),
        el('h2', { type: 'skirt', diameterBasis: 'OD', diameter: 1000, thickness: 8, length: 2000 }),
        shell('h3', 984, 8, 5000),
      ],
    });
    expect(layout.elements.map((l) => [l.start, l.end])).toEqual([
      [-3000, -2000],
      [-2000, 0],
      [0, 5000],
    ]);
  });

  it('silo: a skirt before a hopper cone ends at the cone-to-shell junction and surrounds the hopper (ADR-0084)', () => {
    // Skirt OD 4016 × 8, L 4500; cone ID 400 → 4000 over 3117.69 (60° hopper); shell L 8000. The datum stays the
    // outlet (start of the cone); the skirt's top is the cone top, 3117.69, so it runs 3117.69 − 4500 = −1382.31 …
    // 3117.69 (1382.31 mm of clear height under the outlet).
    const h = 1800 * Math.sqrt(3);
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [
        el('s1', { type: 'skirt', diameterBasis: 'OD', diameter: 4016, thickness: 8, length: 4500 }),
        el('s2', {
          type: 'cone',
          diameterBasis: 'ID',
          diameter: 400,
          diameter2: 4000,
          thickness: 10,
          length: h,
        }),
        shell('s3', 4000, 8, 8000),
      ],
    });
    const [skirt, cone, sh] = layout.elements;
    close(skirt!.start, h - 4500);
    close(skirt!.end, h);
    expect(cone).toMatchObject({ start: 0, valid: true });
    close(cone!.end, h);
    close(sh!.start, h);
    close(sh!.end, h + 8000);
    close(layout.min, h - 4500);
  });

  it('a skirt before a cone that narrows upwards still ends at the datum', () => {
    // Cone 2000 → 1000 (narrowing): no hopper, so the skirt keeps the ADR-0032 rule: −3000 … 0.
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [
        el('n1', { type: 'skirt', diameterBasis: 'OD', diameter: 2020, thickness: 10, length: 3000 }),
        el('n2', {
          type: 'cone',
          diameterBasis: 'ID',
          diameter: 2000,
          diameter2: 1000,
          thickness: 10,
          length: 800,
        }),
      ],
    });
    expect(layout.elements.map((l) => [l.start, l.end])).toEqual([
      [-3000, 0],
      [0, 800],
    ]);
  });

  it('an element with a missing length is laid out with zero length and flagged invalid', () => {
    const { length: _drop, ...noLength } = shell('i2', 1000, 10, 1);
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [shell('i1', 1000, 10, 1000), noLength, shell('i3', 1000, 10, 500)],
    });
    expect(layout.elements[1]).toMatchObject({ start: 1000, end: 1000, valid: false });
    expect(layout.elements[2]).toMatchObject({ start: 1000, end: 1500, valid: true });
  });

  it('an invalid head is a zero-depth stub at its tangent line', () => {
    // Thickness 0 → headGeometry refuses it; the straight flange still counts.
    const layout = bodyLayout({
      orientation: 'vertical',
      elements: [ellip('j1', 1000, 0, 25), shell('j2', 1000, 10, 100)],
    });
    expect(layout.elements[0]).toMatchObject({ start: 0, end: 25, valid: false });
    expect(layout.elements[1]).toMatchObject({ start: 25, end: 125 });
  });

  it('an empty stack is an empty layout', () => {
    expect(bodyLayout({ orientation: 'vertical', elements: [] })).toEqual({
      orientation: 'vertical',
      elements: [],
      tangentLines: [],
      min: 0,
      max: 0,
      maxRadius: 0,
    });
  });
});
