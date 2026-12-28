// Attachments and internals size sheet (M9 step 5, ADR-0135), on the vendored parts and tables.
import {
  createEvaluationContext,
  evaluateEquipment,
  type Part,
  type PartInstance,
  type PartUseResult,
} from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { attachmentParts } from '../builders/attachments';
import { internalParts } from '../builders/internals';
import { loadBaseEnvironment } from '../datasets/environment';
import { createEquipment, createProject } from '../store/defaults';
import { lettersFor, piecesOf } from './pieces';
import { piecesPlaced, repeatOf, withLevel, withRepeat } from './placement';
import {
  asOwnPart,
  choiceOf,
  isOutdated,
  itemSizes,
  onVersion,
  problemWith,
  sizesTyped,
  unitsFor,
  withItem,
  withSize,
  withoutSizes,
} from './sheet';

const { env } = await loadBaseEnvironment();
const all = env.parts!.builtin!;
const part = (name: string): Part => all.find((p) => p.id === `builtin.${name}`)!;
const row = (name: string, over: Partial<PartInstance> = {}): PartInstance => ({
  partId: `builtin.${name}`,
  partVersion: part(name).version,
  qty: 1,
  ...over,
});
let n = 0;
const newId = () => `00000000-0000-7000-8000-${String(++n).padStart(12, '0')}`;

/** The item on an empty project's new vessel, as the kernel reads it. */
function used(instance: PartInstance): PartUseResult {
  const project = createProject({ newId, now: '2026-12-28T00:00:00.000Z', name: 'P' });
  const id = newId();
  const eq = {
    ...createEquipment({ newId, tag: 'V-1', subCategoryId: project.subCategories[0]!.id }),
    attachments: [{ id, part: instance }],
  };
  const { result } = evaluateEquipment(createEvaluationContext({ ...project, equipment: [eq] }, env), eq);
  return result.parts!.find((p) => p.lineId === `${id}:part`)!;
}
function shown(name: string, instance = row(name)) {
  const use = used(instance);
  const pieces = piecesOf(part(name), use, 'metric');
  const counts = new Map(pieces.map((p) => [p.id, Math.abs(p.qty)]));
  return { use, pieces, sizes: itemSizes(part(name), instance, use, counts) };
}

const ITEMS = [...new Set([...attachmentParts(all), ...internalParts(all)].map((p) => p.id.slice(8)))];

describe('every item of the list', () => {
  it.each(ITEMS)('%s has at least one piece, plain names and an arrangement that exists', (name) => {
    const { pieces, sizes } = shown(name);
    // Tray beams wait for the first tray.
    expect(pieces.some((p) => p.qty > 0)).toBe(name !== 'tray-beams');
    // No name is a bare variable: each has a space, a capital, or is a word of its own.
    expect(sizes.map((s) => s.name).filter((s) => /_|^[a-z]/.test(s))).toEqual([]);
    const choice = choiceOf(part(name).id);
    if (choice) expect(part(name).inputs.map((i) => i.name)).toContain(choice.input);
  });
});

describe('sizes shown', () => {
  it('leaves out what the chosen arrangement does not use', () => {
    const names = (type: number) =>
      shown('vortex-breaker', row('vortex-breaker', { inputValues: { type } })).sizes.map(
        (s) => s.input.name,
      );
    expect(names(1)).toEqual(
      expect.arrayContaining(['Number_of_blades', 'Blade_length', 'Blade_height', 't']),
    );
    expect(names(1)).not.toContain('Box_width');
    expect(names(2)).toEqual(expect.arrayContaining(['Box_width', 'Box_height', 'Grating_weight_per_m2']));
    expect(names(2)).not.toContain('Blade_length');
    // The arrangement itself is a button, not a box.
    expect(names(1)).not.toContain('type');
  });

  it('a number that came to 0 can still be typed over', () => {
    // A vessel of 1500 or less needs no stiffeners on a baffle; tray beams have no trays yet.
    const small = row('baffle-plate', { inputValues: { Shell_ID: 1200 } });
    const names = (r: ReturnType<typeof shown>) => r.sizes.map((s) => s.input.name);
    expect(names(shown('baffle-plate', small))).toContain('Stiffeners_on_a_plate');
    expect(names(shown('tray-beams')).length).toBeGreaterThan(3);
  });

  it('a size typed for another arrangement stays in sight, so it can be taken back', () => {
    const typed = row('vortex-breaker', { inputValues: { type: 1, Box_width: 500 } });
    expect(shown('vortex-breaker', typed).sizes.find((s) => s.input.name === 'Box_width')).toMatchObject({
      typed: 500,
    });
  });

  it('keeps the automatic value beside a typed one, and puts vessel sizes under More', () => {
    const { sizes } = shown('lifting-lug', row('lifting-lug', { inputValues: { d_hole: 50 } }));
    const hole = sizes.find((s) => s.input.name === 'd_hole')!;
    expect(hole.value).toBe(50);
    expect(hole.typed).toBe(50);
    expect(hole.auto).toBeGreaterThanOrEqual(30);
    expect(hole.auto).not.toBe(50);
    // Lug width is 4 x the hole: 4 x 50 = 200.
    expect(sizes.find((s) => s.input.name === 'w')).toMatchObject({ value: 200, typed: undefined });
    expect(sizes.find((s) => s.input.name === 'Shell_thickness')!.more).toBe(true);
    expect(sizes.find((s) => s.input.name === 'P')).toMatchObject({
      name: 'Load on one lug',
      unitText: 'kN',
    });
  });
});

describe('typing', () => {
  const lug = row('lifting-lug');
  it('a number, a formula and back to automatic', () => {
    const a = withSize(lug, 'w', 200, 'metric');
    expect(a).toEqual({ ...lug, inputValues: { w: 200 } });
    const b = withSize(a, 'w', '=Hole dia*5', 'metric');
    expect(b).toEqual({ ...lug, inputFormulas: { w: '=Hole dia*5' } });
    expect(sizesTyped(b)).toBe(1);
    expect(withSize(b, 'w', undefined, 'metric')).toEqual(lug);
    expect(withoutSizes(withSize(b, 'h', 9, 'metric'))).toEqual(lug);
  });

  it('formulas of an inch project say so, and keep their unit when the project changes', () => {
    const a = withSize(lug, 'w', '=Hole dia*5', 'imperial');
    expect(a.inputFormulaUnit).toBe('in');
    expect(unitsFor(a, 'metric')).toBe('imperial');
    expect(withSize(a, 'w', undefined, 'imperial')).toEqual(lug);
    expect(unitsFor(lug, 'imperial')).toBe('imperial');
  });

  it('another item drops the sizes of the old one and keeps its place', () => {
    const typed = { ...withSize(lug, 'w', 200, 'metric'), elevation: 900 };
    expect(withItem(typed, part('clip'))).toEqual({ ...row('clip'), elevation: 900 });
    expect(withItem(typed, part('lifting-lug'))).toBe(typed);
  });

  it('a problem is shown on its own size', () => {
    const d = [
      { severity: 'error', code: 'x', message: 'bad', sourceId: 'r:part', path: 'inputs.w' },
    ] as const;
    expect(problemWith(d, 'r:part', 'w')).toBe('bad');
    expect(problemWith(d, 'r:part', 'h')).toBeUndefined();
    expect(problemWith(d, 'q:part', 'w')).toBeUndefined();
  });
});

describe('versions and copies', () => {
  it('only another first version number is worth a notice; taking it keeps the sizes it still has', () => {
    const old = row('lifting-lug', { partVersion: '1.0.0', inputValues: { w: 200, gone: 3 } });
    expect(isOutdated(old, part('lifting-lug'))).toBe(true);
    expect(isOutdated(row('lifting-lug'), part('lifting-lug'))).toBe(false);
    expect(isOutdated(old, { ...part('lifting-lug'), scope: 'project' })).toBe(false);
    expect(onVersion(old, part('lifting-lug'))).toEqual(row('lifting-lug', { inputValues: { w: 200 } }));
  });

  it('a copy of a table-sized item starts with the sizes of the table', () => {
    const use = used(row('pipe-support'));
    const kg = use.inputs.find((i) => i.name === 'kg_each')!;
    expect(kg.source).toBe('selected');
    const copy = asOwnPart(part('pipe-support'), use);
    expect(copy.inputs.find((i) => i.name === 'kg_each')!.default).toBe(kg.value);
  });
});

describe('pictures', () => {
  it('gives each size on a drawing one letter, in the order of the table', () => {
    const { pieces, sizes } = shown('lifting-lug');
    const letters = lettersFor(
      sizes.map((s) => s.input.name),
      pieces,
    );
    expect([...letters.keys()].slice(0, 3)).toEqual(['d_hole', 'w', 't']);
    expect([...letters.values()].slice(0, 3)).toEqual(['A', 'B', 'C']);
    expect(pieces.find((p) => p.id === 'hole')).toMatchObject({ qty: -2, name: 'Shackle hole' });
  });
});

describe('where it goes', () => {
  const clip = row('clip', { elevation: 1000 });
  it('repeats up and around the shell', () => {
    // From 1000 to 7000 every 3000 is three levels; four around makes twelve.
    const p = withRepeat(withRepeat(clip, { to: 7000 }), { around: 4 });
    expect(p.repeat).toEqual({ to: 7000, every: 3000, around: 4 });
    expect(repeatOf(p).levels).toBe(3);
    expect(piecesPlaced(p)).toBe(12);
    expect(withRepeat(withRepeat(p, { to: undefined }), { around: 1 })).toEqual(clip);
  });
  it('an item at one level stays at one when its level changes', () => {
    const p = withLevel(withRepeat(clip, { around: 4 }), 5000);
    expect(p).toMatchObject({ elevation: 5000, repeat: { to: 5000, around: 4 } });
    expect(piecesPlaced(p)).toBe(4);
  });
});
