// Every shape of the custom part sheet: its boxes make a kernel piece that weighs what the hand formula says, and a
// stored piece reads back into the same boxes. Weights are the kernel's (`evaluatePart`).
import { createEvaluationContext, evaluatePart, type Part, type PartPrimitive } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { t, type StringKey } from '../app/i18n';
import { loadBaseEnvironment } from '../datasets/environment';
import { createProject } from '../store/defaults';
import { SHAPES, buildOutline, readOutline, shapeByKey, shapeOf, type Values } from './shapes';
import { emptyPart, startPiece } from './sheet';

const { env } = await loadBaseEnvironment();
const doc = createProject({ newId: () => crypto.randomUUID(), now: '2026-12-28T00:00:00.000Z', name: 'P' });
const ctx = createEvaluationContext(doc, env);
const part = (primitives: PartPrimitive[]): Part => ({ ...emptyPart('own.t', 'metric'), primitives });
const kgOf = (key: string, values: Values): number => {
  const s = shapeByKey(key)!;
  const e = evaluatePart(ctx, part([{ id: 'a', ...s.build(values), qty: 1 }]), { qty: 1 }, {});
  expect(e.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return e.finishedKg;
};

/** kg of a volume in mm³ of carbon steel, 7850 kg/m³. */
const steel = (mm3: number) => mm3 * 7850e-9;
const PI = Math.PI;

describe('shapes', () => {
  // Hand volumes, mm³.
  const cases: [string, Values, number][] = [
    ['plate', { h: 1000, w: 500, t: 10 }, steel(1000 * 500 * 10)], // 39.25 kg
    ['disc', { d: 300, t: 10 }, steel((PI / 4) * 300 ** 2 * 10)],
    ['ring', { od: 2400, id: 2250, t: 12 }, steel((PI / 4) * (2400 ** 2 - 2250 ** 2) * 12)], // 51.6 kg
    [
      'part-ring',
      { od: 2400, id: 2250, sweepDeg: 90, t: 12 },
      steel((PI / 16) * (2400 ** 2 - 2250 ** 2) * 12),
    ],
    // Half the disc when the cut is the radius.
    ['cut-disc', { d: 1000, cut: 500, t: 10 }, steel((PI / 8) * 1000 ** 2 * 10)],
    ['triangle', { H: 200, B: 150, t: 10 }, steel((200 * 150 * 10) / 2)],
    // 250 × 200 less the corner triangle (200 − 25) × (250 − 25) / 2.
    ['gusset', { H: 250, B: 200, e: 25, t: 10 }, steel((250 * 200 - (175 * 225) / 2) * 10)],
    ['taper', { B: 400, b: 200, H: 300, t: 10 }, steel(((400 + 200) / 2) * 300 * 10)],
    ['cylinder', { basis: 'OD', d: 212, t: 6, L: 350 }, steel(PI * 206 * 6 * 350)], // 10.67 kg
    ['cylinder', { basis: 'ID', d: 200, t: 6, L: 350 }, steel(PI * 206 * 6 * 350)],
    ['half-pipe', { basis: 'OD', d: 219.1, t: 8, L: 1000 }, steel((PI / 2) * 211.1 * 8 * 1000)],
    [
      'curved-plate',
      { basis: 'ID', r: 1000, sweepDeg: 60, t: 10, L: 1000 },
      steel((PI / 3) * 1005 * 10 * 1000),
    ],
    ['bend', { od: 168.3, wall: 7.11, bendR: 229, angleDeg: 90 }, steel(PI * 161.19 * 7.11 * (PI / 2) * 229)],
    ['round-bar', { d: 16, L: 1000 }, steel((PI / 4) * 256 * 1000)], // 1.58 kg
    ['flat-bar', { w: 50, t: 6, L: 1000 }, steel(50 * 6 * 1000)],
    ['square-bar', { w: 20, L: 1000 }, steel(400 * 1000)],
    ['bar-ring', { d: 20, Dm: 1000 }, steel((PI / 4) * 400 * PI * 1000)],
    ['flat-ring', { w: 50, t: 6, Dm: 1000 }, steel(50 * 6 * PI * 1000)],
    ['tee', { w: 100, h: 100, t: 8, L: 1000 }, steel((100 * 8 + 92 * 8) * 1000)],
    ['box', { w: 100, h: 100, t: 6, L: 1000 }, steel((100 ** 2 - 88 ** 2) * 1000)],
    ['known', { kg: 25 }, 25],
    ['per-length', { kgPerM: 5, L: 2000 }, 10],
    ['per-area', { kgPerM2: 30, areaM2: 2 }, 60],
    ['filling', { kgPerM3: 800, volumeM3: 1.5 }, 1200],
  ];
  it.each(cases)('%s weighs its hand volume', (key, values, kg) => {
    expect(kgOf(key, values)).toBeCloseTo(kg, 6);
  });

  it('weighs the internal dome of the plan: radius 8000 in a 4000 shell with a 2000 hole, 12 mm', () => {
    // Zone height √(8² − 2²) … √(8² − 1²) = 0.19128 m; 2π·8·0.19128 = 9.6149 m²; × 0.012 × 7850 = 905.7 kg on the
    // inside radius (906 kg in the plan); half a thickness further out adds under 0.2 %.
    const kg = kgOf('dome', { R: 8000, d_bot: 4000, d_top: 2000, t: 12 });
    expect(Math.abs(kg / 905.7 - 1)).toBeLessThan(0.002);
  });

  it('gives every shape a name, a drawing and starting sizes that weigh something and read back', () => {
    expect(SHAPES).toHaveLength(31);
    for (const s of SHAPES) {
      expect(t(`customPart.shape.${s.key}` as StringKey)).not.toBe('');
      expect(s.icon).toMatch(/^M/);
      const bindings = { 'shell.ID': 2400 };
      const base = emptyPart('own.t', 'metric');
      const piece = startPiece(base, s.key, bindings, 'ISMC 200');
      const read = shapeOf(piece)!;
      expect(read.shape.key).toBe(s.key);
      expect(s.build(read.values)).toEqual({ kind: piece.kind, params: piece.params });
      const e = evaluatePart(
        ctx,
        {
          ...base,
          inputs: [{ name: 'Shell_ID', unit: 'mm', default: 2400, binding: 'shell.ID' }],
          primitives: [piece],
        },
        { qty: 1 },
        { bindings },
      );
      expect(e.diagnostics.map((d) => d.message)).toEqual([]);
      expect(e.finishedKg).toBeGreaterThan(0);
    }
  });

  it('shows an untagged stored piece as the first shape that describes it, and leaves others alone', () => {
    const p = (kind: PartPrimitive['kind'], params: PartPrimitive['params']): PartPrimitive => ({
      id: 'a',
      kind,
      params,
      qty: 1,
    });
    expect(shapeOf(p('cylinder', { d: 100, t: 5, L: 10 }))?.values).toMatchObject({ basis: 'ID', d: 100 });
    expect(shapeOf(p('cylinder', { basis: 'OD', d: 100, t: 5, L: 10, sweepDeg: 180 }))?.shape.key).toBe(
      'half-pipe',
    );
    expect(shapeOf(p('tube', { od: 25, wall: 2, L: 10 }))).toBeUndefined();
  });

  it('makes an own outline into a plate, a length or a turned body, and reads it back', () => {
    const points = [
      [0, 0],
      [100, 0],
      [100, 50],
      [0, 50],
    ] as const;
    const kg = (use: 'plate' | 'bar' | 'turned', size?: number) => {
      const built = buildOutline({ use, points, ...(size === undefined ? {} : { size }) });
      expect(readOutline(built)).toEqual({ use, points, ...(size === undefined ? {} : { size }) });
      return evaluatePart(ctx, part([{ id: 'a', ...built, qty: 1 }]), { qty: 1 }, {}).finishedKg;
    };
    expect(kg('plate', 10)).toBeCloseTo(steel(100 * 50 * 10), 6);
    expect(kg('bar', 1000)).toBeCloseTo(steel(100 * 50 * 1000), 6);
    // A solid disc of radius 100, 50 high.
    expect(kg('turned')).toBeCloseTo(steel(PI * 100 ** 2 * 50), 6);
  });
});
