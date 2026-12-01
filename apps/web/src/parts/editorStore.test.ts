// Part editor session (ADR-0050): the draft with its own undo history, the test-harness values and the view.
import type { Part } from '@oet/tonnage-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { configurePartEditor, isDirty, usePartEditorStore } from './editorStore';

const s = () => usePartEditorStore.getState();
let clock = 0;

beforeEach(() => {
  clock = 0;
  configurePartEditor({ now: () => clock });
  s().close();
});

const BUILTIN: Part = {
  id: 'builtin.lug',
  name: 'Lug',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [{ name: 'D', unit: 'mm', default: 1000, binding: 'shell.OD' }],
  primitives: [{ id: 'p', kind: 'fixed', params: { kg: 5 }, qty: 1 }],
  category: 'welded-external',
  tags: [],
};

describe('part editor store', () => {
  it('opens a new part with harness values from the open equipment', () => {
    s().open({ takenIds: ['custom.new-part'], bindings: { 'shell.OD': 3000 } });
    const ses = s().session!;
    expect(ses.history.present.id).toBe('custom.new-part-2');
    expect(ses.origin).toEqual({ layer: 'new' });
    expect(ses.harness).toEqual({ qty: 1, bindings: { 'shell.OD': 3000 } });
    expect(ses.view).toBe('elevation');
    expect(isDirty(ses)).toBe(false);
  });

  it('opens an existing part as an editable copy and remembers where it came from', () => {
    s().open({ part: BUILTIN, layer: 'builtin' });
    const ses = s().session!;
    expect(ses.history.present).toEqual(BUILTIN);
    expect(ses.origin).toEqual({ layer: 'builtin', id: 'builtin.lug', version: '1.0.0' });
  });

  it('edits are undoable; typing in one field within a second is one step', () => {
    s().open({ part: BUILTIN, layer: 'builtin' });
    s().edit({ ...BUILTIN, name: 'L' }, 'name');
    clock = 500;
    s().edit({ ...BUILTIN, name: 'Lu' }, 'name');
    clock = 5000;
    s().edit({ ...BUILTIN, name: 'Lug 2' }, 'name');
    expect(isDirty(s().session!)).toBe(true);
    s().undo();
    expect(s().session!.history.present.name).toBe('Lu');
    s().undo();
    expect(s().session!.history.present.name).toBe('Lug');
    expect(isDirty(s().session!)).toBe(false);
    s().redo();
    expect(s().session!.history.present.name).toBe('Lu');
  });

  it('harness, selection and view are not undo steps', () => {
    s().open({ part: BUILTIN, layer: 'builtin' });
    s().setHarness({ qty: 3 });
    s().setBinding('shell.OD', 2400);
    s().setBinding('shell.ID', undefined);
    s().select('p');
    s().setView('plan');
    const ses = s().session!;
    expect(ses.harness).toEqual({ qty: 3, bindings: { 'shell.OD': 2400 } });
    expect(ses.selectedId).toBe('p');
    expect(ses.view).toBe('plan');
    expect(ses.history.past).toEqual([]);
    s().setBinding('shell.OD', undefined);
    expect(s().session!.harness.bindings).toEqual({});
  });

  it('markSaved makes the draft clean and records the saved place', () => {
    s().open();
    s().edit({ ...s().session!.history.present, name: 'Clip' });
    s().markSaved('project');
    const ses = s().session!;
    expect(isDirty(ses)).toBe(false);
    expect(ses.origin).toEqual({ layer: 'project', id: 'custom.new-part', version: '1.0.0' });
  });
});
