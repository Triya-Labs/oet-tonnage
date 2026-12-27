// Joints of an element stack (docs/KERNEL.md §16.15, PRD Q32, ADR-0116): which elements follow an edited diameter,
// and which joints are reported. Expected diameters are derived by hand in the comments (mm).
import { describe, expect, it } from 'vitest';
import { bodyLayout, followDiameters, jointDiagnostics, type Element } from '../../src/index';
import { uid } from '../fixtures/evaluate';

const el = (id: string, e: Omit<Element, 'id'>): Element => ({ id: uid(id), ...e });
const head = (id: string, D: number, t: number): Element =>
  el(id, { type: 'head-ellip', diameterBasis: 'ID', diameter: D, thickness: t, straightFlange: 50 });
const shell = (id: string, D: number, t: number): Element =>
  el(id, { type: 'shell', diameterBasis: 'ID', diameter: D, thickness: t, length: 3000 });
const skirt = (id: string, OD: number, t: number): Element =>
  el(id, { type: 'skirt', diameterBasis: 'OD', diameter: OD, thickness: t, length: 2000 });
const cone = (id: string, d1: number, d2: number, t: number): Element =>
  el(id, { type: 'cone', diameterBasis: 'ID', diameter: d1, diameter2: d2, thickness: t, length: 800 });

const edit = (stack: readonly Element[], id: string, patch: Partial<Element>): Element[] =>
  stack.map((e) => (e.id === uid(id) ? { ...e, ...patch } : e));
const sizes = (stack: readonly Element[]) =>
  stack.map((e) => (e.diameter2 === undefined ? e.diameter : [e.diameter, e.diameter2]));

// Skirt OD 2424 (= 2400 + 2 × 12), heads and shell ID 2400, t 12.
const column = [skirt('a1', 2424, 12), head('a2', 2400, 12), shell('a3', 2400, 12), head('a4', 2400, 12)];

describe('followDiameters', () => {
  it('moves both heads and the skirt with the shell', () => {
    // Shell ID 2400 → 3000: heads ID 3000; skirt OD 2424 + 600 = 3024.
    const after = edit(column, 'a3', { diameter: 3000 });
    const r = followDiameters(column, after);
    expect(sizes(r.elements)).toEqual([3024, 3000, 3000, 3000]);
    expect(r.moved.map((m) => [m.index, m.from, m.to])).toEqual([
      [0, 2424, 3024],
      [1, 2400, 3000],
      [3, 2400, 3000],
    ]);
    expect(jointDiagnostics(r.elements)).toEqual([]);
  });

  it('a thicker shell on an ID basis moves nothing', () => {
    // ID stays 2400; the heads are given by ID, so their own size does not change.
    const after = edit(column, 'a3', { thickness: 16 });
    const r = followDiameters(column, after);
    expect(r.moved).toEqual([]);
    expect(r.elements).toBe(after);
  });

  it('a thicker shell on an OD basis moves heads given by ID', () => {
    // OD 610, t 10 → ID 590; t 14 → ID 582. The head ID follows: 590 − 8 = 582.
    const stack = [
      head('a1', 590, 10),
      el('a2', { type: 'shell', diameterBasis: 'OD', diameter: 610, thickness: 10, length: 1000 }),
    ];
    const r = followDiameters(stack, edit(stack, 'a2', { thickness: 14 }));
    expect(sizes(r.elements)).toEqual([582, 610]);
  });

  it('stops at a cone: only the near end follows', () => {
    // Lower shell 2000, cone 2000 → 1500, upper shell 1500. Lower shell → 2200: head 2200, cone 2200 → 1500.
    const stack = [
      head('a1', 2000, 12),
      shell('a2', 2000, 12),
      cone('a3', 2000, 1500, 12),
      shell('a4', 1500, 12),
      head('a5', 1500, 12),
    ];
    const lower = followDiameters(stack, edit(stack, 'a2', { diameter: 2200 }));
    expect(sizes(lower.elements)).toEqual([2200, 2200, [2200, 1500], 1500, 1500]);
    const upper = followDiameters(stack, edit(stack, 'a4', { diameter: 1600 }));
    expect(sizes(upper.elements)).toEqual([2000, 2000, [2000, 1600], 1600, 1600]);
    expect(upper.moved.map((m) => m.field)).toEqual(['diameter2', 'diameter']);
  });

  it('leaves an element that did not fit before, and one edited in the same change', () => {
    const odd = edit(column, 'a4', { diameter: 1000 });
    const r = followDiameters(odd, edit(odd, 'a3', { diameter: 3000 }));
    expect(sizes(r.elements)).toEqual([3024, 3000, 3000, 1000]);
    // Shell and top head pasted together: the pasted 2990 stays.
    const both = edit(edit(column, 'a3', { diameter: 3000 }), 'a4', { diameter: 2990 });
    expect(sizes(followDiameters(column, both).elements)).toEqual([3024, 3000, 3000, 2990]);
  });

  it('a skirt round a hopper follows the top of the cone', () => {
    // Hopper cone 300 → 3000, shell 3000, skirt OD 3020 (t 10). Shell → 3400: cone top 3400, skirt OD 3420.
    const stack = [skirt('a1', 3020, 10), cone('a2', 300, 3000, 10), shell('a3', 3000, 10)];
    expect(jointDiagnostics(stack)).toEqual([]);
    const r = followDiameters(stack, edit(stack, 'a3', { diameter: 3400 }));
    expect(sizes(r.elements)).toEqual([3420, [300, 3400], 3400]);
  });

  it('ignores edits that change no diameter, and a size still missing', () => {
    expect(followDiameters(column, edit(column, 'a3', { length: 9000 })).moved).toEqual([]);
    expect(followDiameters(column, edit(column, 'a3', { diameter: 0 })).moved).toEqual([]);
  });
});

describe('jointDiagnostics', () => {
  it('reports heads and skirt left at the old diameter', () => {
    // Shell ID 3000 against heads ID 2400: both joints. The skirt still fits its head.
    const d = jointDiagnostics(edit(column, 'a3', { diameter: 3000 }));
    expect(d.map((x) => [x.code, x.severity, x.sourceId, x.path])).toEqual([
      ['element.diameter-mismatch', 'warning', uid('a2'), 'body.elements.1.diameter'],
      ['element.diameter-mismatch', 'warning', uid('a4'), 'body.elements.3.diameter'],
    ]);
    expect(d[0]!.message).toContain('ID 2400, OD 2424 mm against ID 3000, OD 3024 mm');
  });

  it('accepts walls of different thickness on a common ID, OD or mean', () => {
    // Shell ID 2000 t 12 (OD 2024). Head ID 2000 t 20; OD 2024 t 20 (ID 1984); mean 2012 t 20 (ID 1992, OD 2032).
    for (const h of [
      head('a1', 2000, 20),
      { ...head('a1', 2024, 20), diameterBasis: 'OD' as const },
      head('a1', 1992, 20),
    ])
      expect(jointDiagnostics([h, shell('a2', 2000, 12)])).toEqual([]);
  });

  it('accepts a larger flat cover and a dividing head inside the shell, not a head too small', () => {
    const flat = el('a3', { type: 'head-flat', diameterBasis: 'ID', diameter: 1200, thickness: 40 });
    expect(jointDiagnostics([shell('a1', 1000, 10), flat])).toEqual([]);
    // Dividing head OD 1000 (ID 980, t 10) inside shells of ID 1000.
    const divided = [shell('a1', 1000, 10), head('a2', 980, 10), shell('a3', 1000, 10)];
    expect(jointDiagnostics(divided)).toEqual([]);
    expect(jointDiagnostics([shell('a1', 1000, 10), head('a2', 900, 10)])).toHaveLength(1);
  });

  it('two shells of different diameter need a cone between them', () => {
    expect(jointDiagnostics([shell('a1', 1000, 10), shell('a2', 1400, 10)])).toHaveLength(1);
    expect(
      jointDiagnostics([shell('a1', 1000, 10), cone('a3', 1000, 1400, 10), shell('a2', 1400, 10)]),
    ).toEqual([]);
  });

  it('does not judge girth flanges, spheres or missing sizes', () => {
    const flange = el('a2', { type: 'girth-flange', diameterBasis: 'ID', diameter: 500, thickness: 50 });
    expect(jointDiagnostics([shell('a1', 1000, 10), flange, shell('a3', 1000, 10)])).toEqual([]);
    expect(jointDiagnostics([shell('a1', 0, 10), shell('a3', 1000, 10)])).toEqual([]);
  });

  it('judges the same stack the layout draws', () => {
    expect(bodyLayout({ orientation: 'vertical', elements: column }).maxRadius).toBe(1212);
    expect(jointDiagnostics(column)).toEqual([]);
  });
});
