// The catalogue of attachments and internals and the missed-item check (KERNEL §21, ADR-0137).
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CATALOGUE,
  CATALOGUE_GROUPS,
  EquipmentSchema,
  catalogueKind,
  usualItems,
  type Equipment,
  type InternalItem,
} from '../../src/index';
import { drumBody, equipment, uid } from '../fixtures/evaluate';

const DIR = fileURLToPath(new URL('../../../../datasets/parts/', import.meta.url));
const PARTS = new Map(
  readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(DIR + f, 'utf8')) as { id: string; inputs: { name: string }[] })
    .map((p) => [p.id, p]),
);
const drum = drumBody();
const column = (patch: Partial<Equipment> = {}): Equipment =>
  equipment({
    id: uid('c1'),
    type: 'vessel-vertical',
    body: { ...drum, orientation: 'vertical' },
    ...patch,
  } as Partial<Equipment> & { id: string });
const TRAYS: InternalItem = {
  id: uid('d1'),
  kind: 'trays',
  trayType: 'sieve',
  bottomElevation: 0,
  topElevation: 3000,
  spacing: 600,
};
const states = (e: Equipment) => Object.fromEntries(usualItems(e).map((u) => [u.item.key, u.state]));
const part = (id: string) => ({ partId: `builtin.${id}`, partVersion: '1.0.0', qty: 1 });

describe('the catalogue', () => {
  it('has the 81 items of the plan, every group used', () => {
    expect(CATALOGUE).toHaveLength(81);
    expect(new Set(CATALOGUE.map((i) => i.key)).size).toBe(81);
    expect([...new Set(CATALOGUE.map((i) => i.group))].sort()).toEqual([...CATALOGUE_GROUPS].sort());
  });

  it('points only to built-in parts that exist, with inputs they have', () => {
    for (const { key, entries } of CATALOGUE)
      for (const x of entries) {
        if (x.to !== 'part') continue;
        const p = PARTS.get(`builtin.${x.part}`);
        expect(p, `${key}: ${x.part}`).toBeDefined();
        for (const name of Object.keys(x.inputs ?? {}))
          expect(
            p!.inputs.map((i) => i.name),
            key,
          ).toContain(name);
      }
  });

  it('offers every built-in part somewhere; older ones and those of other tables aside', () => {
    const offered = new Set(
      CATALOGUE.flatMap((i) => i.entries.flatMap((x) => (x.to === 'part' ? [`builtin.${x.part}`] : []))),
    );
    // On the Exchanger tab, in the nozzle table, or replaced by the skirt base.
    const elsewhere = [
      'floating-head-cover',
      'backing-ring',
      'expansion-joint',
      'davit',
      'base-ring',
      'anchor-chairs',
    ];
    const missing = [...PARTS.keys()].filter((id) => !offered.has(id)).map((id) => id.slice(8));
    expect(missing.sort()).toEqual(elsewhere.sort());
  });
});

describe('the kind of equipment', () => {
  it('is read from what is on it', () => {
    const id = uid('e1');
    expect(catalogueKind(equipment({ id, type: 'vessel-horizontal', body: drum }))).toBe('vessel');
    expect(catalogueKind(column())).toBe('vessel');
    expect(catalogueKind(column({ internals: [TRAYS] }))).toBe('column');
    // Shell ID 2000 x 12000 is six diameters long.
    if (drum.kind !== 'vessel') throw new Error('the drum is a vessel');
    const elements = drum.elements.map((x) => (x.type === 'shell' ? { ...x, length: 12000 } : x));
    const tall = { ...drum, orientation: 'vertical' as const, elements };
    expect(catalogueKind(column({ body: tall }))).toBe('column');
    expect(
      catalogueKind(equipment({ id, type: 'custom', body: { kind: 'custom', lump: {} } })),
    ).toBeUndefined();
  });
});

describe('the missed-item check', () => {
  it('lists usual items as open until they are on the equipment', () => {
    const e = column({ internals: [TRAYS] });
    expect(states(e)).toMatchObject({
      liftingLugs: 'open',
      downcomerBars: 'open',
      vortexBreaker: 'open',
      trayRings: 'included',
      trays: 'included',
    });
    // Trays of 2000 carry themselves; without packing there is no grid to ask for.
    expect(states(e)).not.toHaveProperty('trayBeams');
    expect(states(e)).not.toHaveProperty('packingGrids');
    const lifted = column({ internals: [TRAYS], attachments: [{ id: uid('a1'), part: part('trunnion') }] });
    expect(states(lifted)['liftingLugs']).toBe('included');
  });

  it('asks for what goes with something else', () => {
    const plain = column();
    expect(states(plain)).not.toHaveProperty('insulationRings');
    expect(states(plain)).not.toHaveProperty('manholeDavit');
    const insulated = column({
      insulation: [
        {
          id: uid('f1'),
          elementIds: [],
          kind: 'hot',
          thickness: 50,
          density: 100,
          claddingKgPerM2: 5,
          extraPct: 0,
        },
      ],
      nozzles: [
        {
          id: uid('b1'),
          mark: 'M1',
          qty: 1,
          nps: 24,
          cls: 150,
          flangeType: 'WN',
          schedule: 'STD',
          blind: true,
          davit: false,
        },
      ],
    });
    expect(states(insulated)).toMatchObject({
      insulationRings: 'open',
      manholeDavit: 'open',
      ladderRungs: 'open',
    });
    insulated.nozzles[0]!.davit = true;
    expect(states(insulated)['manholeDavit']).toBe('included');
  });

  it('keeps what the user said, unless the item is there', () => {
    const e = column({
      itemMarks: { topDavit: 'not-needed', liftingLugs: 'not-needed', vortexBreaker: 'included' },
    });
    expect(states(e)).toMatchObject({ liftingLugs: 'not-needed', vortexBreaker: 'included' });
    expect(usualItems(e).find((u) => u.item.key === 'vortexBreaker')!.marked).toBe(true);
    const lifted = { ...e, attachments: [{ id: uid('a1'), part: part('lifting-lug') }] };
    expect(states(lifted)['liftingLugs']).toBe('included');
    expect(EquipmentSchema.parse(e).itemMarks).toEqual(e.itemMarks);
    expect(EquipmentSchema.safeParse({ ...e, itemMarks: { topDavit: 'maybe' } }).success).toBe(false);
  });

  it('has nothing to ask about a packaged item', () => {
    expect(
      usualItems(equipment({ id: uid('e2'), type: 'custom', body: { kind: 'custom', lump: {} } })),
    ).toEqual([]);
  });
});
