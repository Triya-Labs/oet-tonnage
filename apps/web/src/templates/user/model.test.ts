// User equipment templates (ADR-0095): what a template keeps, how it reads back, and that equipment made from it
// weighs exactly what the source weighed.
import type { Equipment, EquipmentResult } from '@oet/tonnage-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testPart, testSpec } from '../../library/fixtures';
import { equipmentResult, startEvaluation, useEvaluationStore } from '../../store/evaluation';
import { configureProjectStore, useProjectStore } from '../../store/project';
import { useLibraryStore } from '../../store/library';
import {
  checkUserTemplate,
  instantiateTemplate,
  makeUserTemplate,
  scopedItemsUsed,
  templateNameError,
  templateNamed,
} from './model';

const p = () => useProjectStore.getState();
const e = () => useEvaluationStore.getState();
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let stop: (() => void) | undefined;
let n = 0;
const newId = () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;

beforeEach(() => {
  n = 0x100;
  configureProjectStore({ now: () => Date.parse('2026-12-02T10:00:00Z'), newId });
  p().close();
  useLibraryStore.setState({ parts: [], specs: [], overrides: [] });
});
afterEach(() => {
  stop?.();
  stop = undefined;
});

const SAVED = '2026-12-02T10:00:00.000Z';

/** A custom equipment with a 1200 kg fabrication lump, two project-scoped lugs (50 kg each) and identifying fields. */
function sourceEquipment(): Equipment {
  const id = p().addEquipment();
  p().updateEquipment(id, {
    body: { kind: 'custom', lump: { fabrication: 1200 } },
    service: 'Feed drum',
    unitArea: 'U100',
    pdsRef: 'PDS-1',
    pidRef: 'PID-1',
    docNumber: 'P-D-1-WT-A',
    designCode: 'ASME VIII-1',
    notes: 'Vendor B',
    qty: 2,
    maturity: 'preliminary',
    workingRev: '3',
    attachments: [
      { id: newId(), part: { partId: 'acme.lug', partVersion: '1.0.0', qty: 2 } },
      { id: newId(), loose: { description: 'Davit', kg: 80, bucket: 'empty' } },
    ],
  });
  return p().history!.present.equipment.find((x) => x.id === id)!;
}

describe('user template model', () => {
  it('keeps the model and drops what identifies one installed item', () => {
    p().newProject('P');
    const src = sourceEquipment();
    const tpl = makeUserTemplate({
      id: newId(),
      name: '  Feed drum  ',
      description: ' 2 m drum ',
      savedAt: SAVED,
      equipment: src,
      parts: [],
      specs: [],
    });
    expect(tpl.name).toBe('Feed drum');
    expect(tpl.description).toBe('2 m drum');
    for (const gone of ['service', 'unitArea', 'pdsRef', 'pidRef', 'docNumber'])
      expect(tpl.equipment).not.toHaveProperty(gone);
    expect(tpl.equipment).toMatchObject({
      workingRev: 'A',
      designCode: 'ASME VIII-1',
      notes: 'Vendor B',
      qty: 2,
      maturity: 'preliminary',
      body: { kind: 'custom', lump: { fabrication: 1200 } },
    });
    expect(tpl.equipment.attachments).toHaveLength(2);
  });

  it('round-trips through the validator and rejects a broken record', () => {
    p().newProject('P');
    const tpl = makeUserTemplate({
      id: newId(),
      name: 'T',
      savedAt: SAVED,
      equipment: sourceEquipment(),
      parts: [testPart()],
      specs: [testSpec()],
    });
    expect(checkUserTemplate(JSON.parse(JSON.stringify(tpl)))).toEqual({ ok: true, item: tpl });
    expect(checkUserTemplate(null).ok).toBe(false);
    expect(checkUserTemplate({ ...tpl, name: ' ' })).toEqual({ ok: false, message: 'name: missing' });
    const bad = checkUserTemplate({ ...tpl, equipment: { ...tpl.equipment, type: 'nope' } });
    expect(bad.ok).toBe(false);
    expect(checkUserTemplate({ ...tpl, parts: [{ id: 'x' }] }).ok).toBe(false);
    expect(checkUserTemplate({ ...tpl, specs: [{ id: 'x' }] }).ok).toBe(false);
  });

  it('names: required, and a same-named template (ignoring case) is the one a save replaces', () => {
    expect(templateNameError(' ')).toBe('required');
    expect(templateNameError('Drum')).toBeUndefined();
    const tpl = { id: 'a', name: 'Feed Drum' } as Parameters<typeof templateNamed>[1][number];
    expect(templateNamed(' feed drum ', [tpl])).toBe(tpl);
    expect(templateNamed('', [tpl])).toBeUndefined();
    expect(templateNamed('other', [tpl])).toBeUndefined();
  });

  it('makes equipment that weighs what the source weighed, with fresh ids, in another project', async () => {
    stop = startEvaluation({ delayMs: 0, load: async () => ({ env: {}, diagnostics: [] }) });
    p().newProject('Source');
    p().edit((doc) => ({ ...doc, scoped: { ...doc.scoped, parts: [testPart()], specs: [testSpec()] } }));
    const src = sourceEquipment();
    await tick(5);
    const srcResult = equipmentResult(e().result, src.id)!;
    // 1200 lump + 2 lugs × 50 kg: the lugs are the project-scoped part.
    expect(srcResult.weights.fabrication!.modelled).toBe(1300);
    const used = scopedItemsUsed(p().history!.present.scoped, src, srcResult);
    expect(used.parts.map((x) => x.id)).toEqual(['acme.lug']);
    expect(used.specs).toEqual([]);

    const tpl = makeUserTemplate({
      id: newId(),
      name: 'Drum',
      savedAt: SAVED,
      equipment: src,
      parts: used.parts,
      specs: used.specs,
    });

    p().newProject('Target');
    const group = p().history!.present.subCategories[0]!.id;
    const made = instantiateTemplate(tpl, {
      newId,
      subCategoryId: group,
      tag: 'V-201',
      scoped: p().history!.present.scoped,
    });
    expect(made.kept).toEqual([]);
    expect(made.parts.map((x) => [x.id, x.scope])).toEqual([['acme.lug', 'project']]);
    expect(made.equipment).toMatchObject({ tag: 'V-201', subCategoryId: group, workingRev: 'A', qty: 2 });
    expect(made.equipment.id).not.toBe(src.id);
    expect(made.equipment.attachments.map((a) => a.id)).not.toEqual(src.attachments.map((a) => a.id));

    p().insertEquipment(made.equipment, { parts: made.parts, specs: made.specs });
    await tick(5);
    expect(p().history!.present.scoped.parts.map((x) => x.id)).toEqual(['acme.lug']);
    expect(p().selectedEquipmentId).toBe(made.equipment.id);
    expect(equipmentResult(e().result, made.equipment.id)!.weights.fabrication!.modelled).toBe(1300);
    expect(e().result!.equipment[0]!.result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

    // A second copy adds nothing to the scope; the insert is one undo step.
    const again = instantiateTemplate(tpl, {
      newId,
      subCategoryId: group,
      tag: 'V-202',
      scoped: p().history!.present.scoped,
    });
    expect(again.parts).toEqual([]);
    expect(again.kept).toEqual([]);
    p().insertEquipment(again.equipment, { parts: again.parts, specs: again.specs });
    expect(p().history!.present.equipment).toHaveLength(2);
    p().undo();
    expect(p().history!.present.equipment).toHaveLength(1);
    p().undo();
    expect(p().history!.present.equipment).toHaveLength(0);
    expect(p().history!.present.scoped.parts).toEqual([]);
  });

  it('keeps the project’s copy of a part or spec it holds with other content, and says so', () => {
    p().newProject('P');
    const tpl = makeUserTemplate({
      id: newId(),
      name: 'T',
      savedAt: SAVED,
      equipment: sourceEquipment(),
      parts: [testPart(), testPart({ id: 'acme.same' })],
      specs: [testSpec(), testSpec({ id: 'acme.same-spec' })],
    });
    const made = instantiateTemplate(tpl, {
      newId,
      subCategoryId: p().history!.present.subCategories[0]!.id,
      tag: 'X',
      scoped: {
        parts: [testPart({ name: 'Different' }), testPart({ id: 'acme.same' })],
        specs: [testSpec({ density: 8000 }), testSpec({ id: 'acme.same-spec' })],
      },
    });
    expect(made.kept).toEqual(['acme.lug@1.0.0', 'acme.cs-plate']);
    expect(made.parts).toEqual([]);
    expect(made.specs).toEqual([]);
  });

  it('copies library and built-in parts by reference only', () => {
    p().newProject('P');
    const src = sourceEquipment();
    const used = scopedItemsUsed(
      { parts: [testPart()], specs: [testSpec()] },
      { ...src, formDefaultsOverride: { plate: 'acme.cs-plate' } },
      {
        equipmentId: src.id,
        lines: [],
        weights: {} as EquipmentResult['weights'],
        diagnostics: [],
        parts: [
          { lineId: 'l', partId: 'acme.lug', partVersion: '1.0.0', layer: 'library', inputs: [], basis: [] },
        ],
      },
    );
    expect(used.parts).toEqual([]);
    expect(used.specs.map((s) => s.id)).toEqual(['acme.cs-plate']);
  });
});
