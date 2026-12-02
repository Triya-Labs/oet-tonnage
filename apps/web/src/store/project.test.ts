import { ProjectDocSchema } from '@oet/tonnage-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { createEquipment } from './defaults';
import { configureProjectStore, selectDoc, selectEquipment, useProjectStore } from './project';

let clock: number;
function setup() {
  clock = Date.parse('2026-12-01T10:00:00Z');
  let n = 0;
  configureProjectStore({
    now: () => clock,
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  useProjectStore.getState().close();
}
const s = () => useProjectStore.getState();

describe('project store', () => {
  beforeEach(setup);

  it('starts with no project open', () => {
    expect(selectDoc(s())).toBeNull();
    expect(s().canUndo).toBe(false);
  });

  it('creates a valid project and opens it with an empty history', () => {
    const doc = s().newProject('Refinery revamp');
    expect(ProjectDocSchema.safeParse(doc).success).toBe(true);
    expect(selectDoc(s())).toBe(doc);
    expect(s().canUndo).toBe(false);
  });

  it('adds equipment to the first sub-category, selects it and numbers tags', () => {
    const doc = s().newProject('P');
    const id1 = s().addEquipment();
    const id2 = s().addEquipment();
    const now = selectDoc(s())!;
    expect(now.equipment.map((e) => e.tag)).toEqual(['EQ-1', 'EQ-2']);
    expect(now.equipment[0]!.subCategoryId).toBe(doc.subCategories[0]!.id);
    expect(s().selectedEquipmentId).toBe(id2);
    expect(selectEquipment(s())!.id).toBe(id2);
    expect(id1).not.toBe(id2);
  });

  it('adds equipment to the sub-category asked for', () => {
    const doc = s().newProject('P');
    const sub = doc.subCategories[2]!.id;
    s().addEquipment(sub);
    expect(selectDoc(s())!.equipment[0]!.subCategoryId).toBe(sub);
  });

  it('inserts a quick-start equipment, selects it and opens its Elements tab', () => {
    const doc = s().newProject('P');
    s().setActiveTab('nozzles');
    const eq = {
      ...createEquipment({
        newId: () => '0190a1b2-0000-7000-8000-00000000e001',
        subCategoryId: doc.subCategories[1]!.id,
        tag: 'V-1',
      }),
      type: 'vessel-vertical' as const,
      body: { kind: 'vessel' as const, orientation: 'vertical' as const, elements: [] },
    };
    s().insertEquipment(eq);
    expect(selectDoc(s())!.equipment).toEqual([eq]);
    expect(s().selectedEquipmentId).toBe(eq.id);
    expect(s().activeTab).toBe('elements');
    s().undo();
    expect(selectDoc(s())!.equipment).toEqual([]);
  });

  it('replaces a vessel element stack as one undo step; other bodies are left alone', () => {
    const doc = s().newProject('P');
    const vessel = {
      ...createEquipment({
        newId: () => '0190a1b2-0000-7000-8000-00000000e002',
        subCategoryId: doc.subCategories[0]!.id,
        tag: 'V-1',
      }),
      type: 'vessel-vertical' as const,
      body: { kind: 'vessel' as const, orientation: 'vertical' as const, elements: [] },
    };
    s().insertEquipment(vessel);
    const shell = {
      id: '0190a1b2-0000-7000-8000-00000000e003',
      type: 'shell' as const,
      diameterBasis: 'ID' as const,
      diameter: 1000,
      thickness: 8,
      length: 2000,
    };
    s().setElements(vessel.id, [shell]);
    const eq = selectEquipment(s())!;
    expect(eq.body.kind === 'vessel' && eq.body.elements).toEqual([shell]);
    expect(ProjectDocSchema.safeParse(selectDoc(s())).success).toBe(true);
    s().undo();
    expect(selectEquipment(s())!.body).toEqual(vessel.body);

    const blank = s().addEquipment();
    const before = selectDoc(s());
    s().setElements(blank, [shell]);
    expect(selectDoc(s())).toBe(before);
  });

  it('replaces one list section as one undo step; unknown equipment and identical rows change nothing', () => {
    s().newProject('P');
    const id = s().addEquipment();
    const row = {
      id: '0190a1b2-0000-7000-8000-00000000f001',
      kind: 'run' as const,
      location: 'internal' as const,
      shopFitted: true,
      nps: 2,
      schedule: '40',
      length: 1000,
    };
    s().setSectionRows(id, 'piping', [row], 'r:length');
    expect(selectEquipment(s())!.piping).toEqual([row]);
    expect(ProjectDocSchema.safeParse(selectDoc(s())).success).toBe(true);
    const rows = selectEquipment(s())!.piping;
    const before = selectDoc(s());
    s().setSectionRows(id, 'piping', rows);
    s().setSectionRows('nope', 'piping', [row]);
    expect(selectDoc(s())).toBe(before);
    s().undo();
    expect(selectEquipment(s())!.piping).toEqual([]);
  });

  it('stamps updatedAt on every edit with the injected clock', () => {
    s().newProject('P');
    clock += 60_000;
    s().addEquipment();
    expect(selectDoc(s())!.updatedAt).toBe('2026-12-01T10:01:00.000Z');
  });

  it('undoes and redoes edits; an edit leaves untouched branches shared (structural sharing)', () => {
    const doc = s().newProject('P');
    const id = s().addEquipment();
    const afterAdd = selectDoc(s())!;
    clock += 5000;
    s().updateEquipment(id, { qty: 3 });
    const afterQty = selectDoc(s())!;
    expect(afterQty.settings).toBe(doc.settings);
    expect(afterQty.equipment[0]!.qty).toBe(3);

    s().undo();
    expect(selectDoc(s())).toBe(afterAdd);
    expect(s().canRedo).toBe(true);
    s().undo();
    expect(selectDoc(s())).toBe(doc);
    expect(s().canUndo).toBe(false);
    s().redo();
    s().redo();
    expect(selectDoc(s())).toBe(afterQty);
  });

  it('typing in one field within a second is one undo step', () => {
    s().newProject('P');
    const id = s().addEquipment();
    const before = selectDoc(s())!;
    clock += 5000;
    for (const tag of ['V', 'V-', 'V-1', 'V-10', 'V-101']) {
      s().updateEquipment(id, { tag }, 'tag');
      clock += 200;
    }
    expect(selectEquipment(s())!.tag).toBe('V-101');
    s().undo();
    expect(selectDoc(s())).toBe(before);
  });

  it('an edit that changes nothing adds no undo step', () => {
    s().newProject('P');
    const id = s().addEquipment();
    clock += 5000;
    const before = selectDoc(s());
    s().updateEquipment(id, { tag: 'EQ-1' });
    expect(selectDoc(s())).toBe(before);
  });

  it('removes equipment and moves the selection to a neighbour; undo brings it back', () => {
    s().newProject('P');
    const a = s().addEquipment();
    const b = s().addEquipment();
    s().removeEquipment(b);
    expect(selectDoc(s())!.equipment.map((e) => e.id)).toEqual([a]);
    expect(s().selectedEquipmentId).toBe(a);
    s().undo();
    expect(selectDoc(s())!.equipment.map((e) => e.id)).toEqual([a, b]);
  });

  it('a selected equipment that undo removed is no longer selected', () => {
    s().newProject('P');
    s().addEquipment();
    s().undo();
    expect(selectEquipment(s())).toBeNull();
  });

  it('opening a project resets history and selects its first equipment', () => {
    const first = s().newProject('P');
    s().addEquipment();
    const withEq = selectDoc(s())!;
    s().open(first);
    expect(s().canUndo).toBe(false);
    expect(s().selectedEquipmentId).toBeNull();
    s().open(withEq);
    expect(s().selectedEquipmentId).toBe(withEq.equipment[0]!.id);
  });

  it('renames the project', () => {
    s().newProject('P');
    s().renameProject('Q');
    expect(selectDoc(s())!.name).toBe('Q');
    s().renameProject('  ');
    expect(selectDoc(s())!.name).toBe('Q'); // names are labels: never empty
  });

  it('switches display units as one undo step and leaves stored values alone', () => {
    s().newProject('P');
    s().addEquipment();
    const before = selectDoc(s())!.equipment;
    s().setUnitSystem('imperial');
    expect(selectDoc(s())!.unitSystem).toBe('imperial');
    expect(selectDoc(s())!.equipment).toBe(before);
    s().setUnitSystem('imperial'); // same value: no history entry
    s().undo();
    expect(selectDoc(s())!.unitSystem).toBe('metric');
  });

  it('keeps the active editor tab per session', () => {
    expect(s().activeTab).toBe('elements');
    s().setActiveTab('nozzles');
    expect(s().activeTab).toBe('nozzles');
  });
  it('checkpoint replaces the document, clears undo and keeps the selected equipment', () => {
    const doc = s().newProject('P');
    s().addEquipment();
    const id2 = s().addEquipment();
    expect(s().canUndo).toBe(true);
    const present = selectDoc(s())!;
    const next = { ...present, name: 'Issued' };
    s().checkpoint(next);
    expect(selectDoc(s())).toBe(next);
    expect(s().canUndo).toBe(false);
    expect(s().canRedo).toBe(false);
    expect(s().selectedEquipmentId).toBe(id2);
    // Another project's document is ignored.
    s().checkpoint({ ...next, id: '0190a1b2-0000-7000-8000-00000000ffff', name: 'Other' });
    expect(selectDoc(s())!.name).toBe('Issued');
    expect(doc.id).toBe(next.id);
  });
});

describe('internals edits (ADR-0034)', () => {
  beforeEach(setup);

  it('replace the list as one undo step; the same array is no edit', () => {
    const doc = s().newProject('P');
    const id = s().addEquipment();
    const eq = selectEquipment(s())!;
    expect(eq.id).toBe(id);
    const before = selectDoc(s());
    s().setSectionRows(id, 'internals', eq.internals);
    expect(selectDoc(s())).toBe(before);

    const tray = {
      id: '0190a1b2-0000-7000-8000-00000000a002',
      kind: 'trays' as const,
      trayType: 'sieve' as const,
      bottomElevation: 0,
      topElevation: 0,
      spacing: 600,
    };
    s().setSectionRows(id, 'internals', [tray]);
    expect(selectEquipment(s())!.internals).toEqual([tray]);
    const parsed = ProjectDocSchema.safeParse(selectDoc(s()));
    expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
    s().undo();
    expect(selectEquipment(s())!.internals).toEqual([]);
    expect(doc.equipment).toHaveLength(0);
  });

  it('sets, edits and removes the rate card as undo steps (ADR-0091)', () => {
    s().newProject('P');
    expect(selectDoc(s())!.settings.rateCard).toBeUndefined();
    const card = { currency: 'XC', material: [], fabrication: [], extras: [] };
    s().setRateCard(card);
    expect(selectDoc(s())!.settings.rateCard).toEqual(card);
    const same = selectDoc(s());
    s().setRateCard(card);
    expect(selectDoc(s())).toBe(same);
    s().setRateCard({ ...card, currency: 'XD' }, 'currency');
    s().setRateCard({ ...card, currency: 'XDX' }, 'currency');
    s().setRateCard(undefined);
    expect('rateCard' in selectDoc(s())!.settings).toBe(false);
    expect(ProjectDocSchema.safeParse(selectDoc(s())).success).toBe(true);
    s().undo();
    expect(selectDoc(s())!.settings.rateCard?.currency).toBe('XDX');
    s().undo(); // the two currency edits are one coalesced step
    expect(selectDoc(s())!.settings.rateCard?.currency).toBe('XC');
  });
});
