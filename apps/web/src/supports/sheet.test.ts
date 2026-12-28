// Support size sheet, leg sections and reasons (M9 step 2, ADR-0122), on the vendored parts and section tables.
import type { Part, PartInstance, PartUseResult, SupportCheck } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { legNow, likeForLike, pipeChoices, sectionChoices, withLeg } from './legs';
import { inputStates, sheetOf, sizeRows, typedCount, withInput, withoutTyped } from './sheet';
import { whySentences } from './why';

const { env } = await loadBaseEnvironment();
const part = (name: string): Part => env.parts!.builtin!.find((p) => p.id === `builtin.${name}`)!;
const index = env.datasets;
const instance = (over: Partial<PartInstance> = {}): PartInstance => ({
  partId: 'x',
  partVersion: '1',
  qty: 1,
  ...over,
});
const use = (inputs: PartUseResult['inputs'], sections?: PartUseResult['sections']): PartUseResult => ({
  lineId: 'l',
  partId: 'x',
  partVersion: '1',
  layer: 'builtin',
  inputs,
  basis: [],
  ...(sections && { sections }),
});

describe('size sheets', () => {
  // Factors read from the diameter or the number of legs, not sizes; the leg pipe is in the section list.
  const factors = new Set(['k_chord', 'k_mean', 'k_horn', 'k_bay', 'NPS_leg']);
  it.each(['saddle-set', 'skirt-base', 'support-lugs', 'leg-set', 'ring-girder'])(
    'every input of %s has a row or a choice, and every row an input',
    (name) => {
      const p = part(name);
      const sheet = sheetOf(p.id)!;
      const known = new Set([sheet.choice?.input, ...sheet.sizes.map((s) => s.input)]);
      expect(p.inputs.map((i) => i.name).filter((n) => !known.has(n) && !factors.has(n))).toEqual([]);
      const names = new Set(p.inputs.map((i) => i.name));
      expect(sheet.sizes.filter((s) => !s.of && !names.has(s.input))).toEqual([]);
    },
  );

  it('letters the drawn sizes in order; a hidden size takes no letter', () => {
    const p = part('skirt-base');
    const rows = (type: number) =>
      sizeRows(sheetOf(p.id)!, inputStates(p, instance({ inputValues: { type } }), undefined))
        .filter((r) => r.letter)
        .map((r) => `${r.letter} ${r.def.input}`);
    expect(rows(1)).toEqual(['A w_ring', 'B p_out', 'C t_ring', 'D d_bolt']);
    expect(rows(3)).toEqual([
      'A w_ring',
      'B p_out',
      'C t_ring',
      'D h_g',
      'E t_g',
      'F l_top',
      'G t_top',
      'H d_bolt',
    ]);
  });

  it('gussets without a top plate are as high as the chair: 120.65 + 19.05 = 139.7 mm', () => {
    const p = part('skirt-base');
    const row = sizeRows(
      sheetOf(p.id)!,
      inputStates(p, instance({ inputValues: { type: 2 } }), undefined),
    ).find((r) => r.def.input === 'h_g')!;
    expect(row.value).toBeCloseTo(139.7, 6);
    expect(row.less).toBeCloseTo(19.05, 6);
  });

  it('a typed size keeps the automatic one beside it; taking it back removes it from the project', () => {
    const p = part('saddle-set');
    const typed = withInput(instance(), 't_p', 20);
    const kernel = use([{ name: 't_p', value: 20, unit: 'mm', source: 'entered', auto: 15.875 }]);
    expect(inputStates(p, typed, kernel)['t_p']).toEqual({ value: 20, auto: 15.875, typed: true });
    // Before the kernel has run again the automatic value is already back.
    expect(inputStates(p, withInput(typed, 't_p', undefined), kernel)['t_p']).toEqual({
      value: 15.875,
      auto: 15.875,
      typed: false,
    });
    expect(withInput(typed, 't_p', undefined)).toEqual(instance());
    const both = { ...typed, sections: { section: 'ISMC 150' } };
    expect(typedCount(both)).toBe(2);
    expect(withoutTyped(both)).toEqual(instance());
  });
});

describe('leg sections', () => {
  const sections = sectionChoices(index);
  const pipes = pipeChoices(index);
  const now = (i: PartInstance, u?: PartUseResult) => legNow(i, u, sections, pipes, 'L3X3X1/4');

  it('sorts the three section tables into angles, channels and I-beams', () => {
    const kind = (name: string) => sections.find((s) => s.name === name)?.kind;
    expect([kind('ISA 70X70X10'), kind('L3X3X1/4'), kind('ISMC 225'), kind('UPN 200')]).toEqual([
      'angle',
      'angle',
      'channel',
      'channel',
    ]);
    expect([kind('W8X35'), kind('ISMB 225'), kind('HEB 340'), kind('C8X13.75')]).toEqual([
      'beam',
      'beam',
      'beam',
      'channel',
    ]);
  });

  it('reads the automatic leg from the kernel, a pipe or a section', () => {
    const nps = (value: number) => [{ name: 'NPS_leg', value, unit: 'none', source: 'selected' }] as const;
    expect(now(instance(), use([...nps(8)]))).toMatchObject({ kind: 'pipe', nps: 8, typed: false });
    expect(
      now(instance(), use([...nps(0)], [{ name: 'section', value: 'W8X35', source: 'table' }])),
    ).toMatchObject({ kind: 'beam', section: 'W8X35', typed: false });
    // A picked section replaces the automatic pipe.
    expect(now(instance({ sections: { section: 'ISMC 150' } }), use([...nps(8)]))).toMatchObject({
      kind: 'channel',
      typed: true,
    });
    expect(now(instance({ inputValues: { kg_m: 40 } }))).toMatchObject({ kind: 'own', kgPerM: 40 });
  });

  it('changing the kind picks the lightest one that is no lighter per metre', () => {
    const w8 = now(instance({ sections: { section: 'W8X24' } })); // 24 lb/ft = 35.72 kg/m
    const picked = likeForLike('channel', w8, sections, pipes, 'is') as { section: string };
    const row = sections.find((s) => s.name === picked.section)!;
    expect(row).toMatchObject({ region: 'is', kind: 'channel' });
    const lighter = sections.filter(
      (s) => s.region === 'is' && s.kind === 'channel' && s.kgPerM >= 35.72 && s.kgPerM < row.kgPerM,
    );
    expect(row.kgPerM).toBeGreaterThanOrEqual(35.7);
    expect(lighter).toEqual([]);
    // NPS 6 Sch 40 is 28.3 kg/m, NPS 8 42.5.
    expect(likeForLike('pipe', w8, sections, pipes, 'is')).toEqual({ nps: 8 });
    // No Indian channel is as heavy as W8X35 (52.09 kg/m): the heaviest one, ISMC 400 at 50.1 kg/m.
    const w35 = now(instance({ sections: { section: 'W8X35' } }));
    const heaviest = likeForLike('channel', w35, sections, pipes, 'is') as { section: string };
    expect(sections.find((s) => s.name === heaviest.section)?.kgPerM).toBe(50.1);
    const angle = likeForLike('angle', now(instance()), sections, pipes, 'is') as { section: string };
    expect(angle.section).toMatch(/^ISA (\d+)X\1X/);
  });

  it('offers hollow sections, square ones first', () => {
    expect(sections.find((s) => s.name === 'SHS 100X100X5')).toMatchObject({ region: 'is', kind: 'hollow' });
    const w8 = now(instance({ sections: { section: 'W8X24' } })); // 35.72 kg/m
    const kg = (region: 'is' | 'us') => {
      const s = likeForLike('hollow', w8, sections, pipes, region) as { section: string };
      expect(s.section).toMatch(/^SHS /);
      return sections.find((x) => x.name === s.section)!.kgPerM;
    };
    expect(kg('is')).toBeGreaterThanOrEqual(35.7);
    // No American hollow sections in the tables: the same one.
    expect(kg('us')).toBe(kg('is'));
  });

  it('a pick replaces the earlier one, and Undo leaves nothing behind', () => {
    const start = instance({ inputValues: { L_leg: 1800, NPS_leg: 6, kg_m: 12 } });
    const channel = withLeg(start, { section: 'ISMC 150' });
    expect(channel).toEqual(instance({ inputValues: { L_leg: 1800 }, sections: { section: 'ISMC 150' } }));
    expect(withLeg(channel, { nps: 6 })).toEqual(instance({ inputValues: { L_leg: 1800, NPS_leg: 6 } }));
    expect(withLeg(channel, undefined)).toEqual(instance({ inputValues: { L_leg: 1800 } }));
  });
});

describe('why this size', () => {
  const check: SupportCheck = {
    rule: 'heavier',
    count: 2,
    loadKn: 987.6,
    totalKg: 201345,
    loadCase: 'shopHydro',
    standardKn: 630,
    standardToMm: 3352.8,
    ratingKn: 1200,
  };
  it('says the load, what the standard size carries and what is used', () => {
    expect(whySentences(check, 'supportSheet.what.saddle', 'metric')).toEqual([
      'The vessel weighs 201,000 kg full of water in the shop test, so each of the 2 saddles carries about 988 kN.',
      'The standard size for this diameter carries only about 630 kN, so a heavier size for 1,200 kN is used.',
      'These are estimates for a realistic weight, not a strength calculation.',
    ]);
  });
  it('in imperial units gives lb and lbf: 987.6 kN × 224.809 = 222 021 lbf', () => {
    expect(whySentences(check, 'supportSheet.what.saddle', 'imperial')[0]).toContain('444,000 lb full');
    expect(whySentences(check, 'supportSheet.what.saddle', 'imperial')[0]).toContain('222,000 lbf');
  });
  it('a company table and a picked section promise no strength', () => {
    const say = (rule: SupportCheck['rule']) =>
      whySentences({ ...check, rule }, 'supportSheet.what.leg', 'metric').join(' ');
    expect(say('company')).toMatch(/company table and are not changed/);
    expect(say('typed')).toMatch(/check that it carries this load/);
    expect(say('beyond')).toMatch(/type the sizes of your own design/);
  });
  it('a skirt base gives the wind moment, the uplift and the bolts', () => {
    const skirt: SupportCheck = {
      rule: 'standard',
      count: 1,
      loadKn: 1500,
      totalKg: 114000,
      loadCase: 'siteHydro',
      momentKnM: 620,
      upliftKn: 827,
      bolts: { count: 16, diaMm: 42 },
    };
    const text = whySentences(skirt, undefined, 'metric').join(' ');
    expect(text).toContain('wind of 1.0 kN/m²');
    expect(text).toContain('620 kN·m');
    expect(text).toContain('16 anchor bolts of 42 mm');
  });
});
