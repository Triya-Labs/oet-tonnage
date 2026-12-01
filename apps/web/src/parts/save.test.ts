// Saving an authored part (ADR-0050): to the open project (ProjectDoc.scoped.parts, one undo step) or to the
// user library through the sink the library store registers.
import type { Part } from '@oet/tonnage-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { newPart } from './authoring';
import { libraryPartSink, registerLibraryPartSink, replacesUsedVersion, savePart } from './save';

const s = () => useProjectStore.getState();

beforeEach(() => {
  let n = 0;
  configureProjectStore({
    now: () => Date.parse('2026-12-01T10:00:00Z'),
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  s().close();
});
afterEach(() => registerLibraryPartSink(undefined));

const part = (): Part => newPart([]);

describe('savePart: project', () => {
  it('adds the part to scoped.parts with scope project, as one undo step', async () => {
    s().newProject('P');
    const out = await savePart({ ...part(), scope: 'library' }, 'project');
    expect(out).toEqual({ ok: true, diagnostics: [] });
    const doc = selectDoc(s())!;
    expect(doc.scoped.parts).toHaveLength(1);
    expect(doc.scoped.parts[0]).toMatchObject({ id: 'custom.new-part', scope: 'project' });
    s().undo();
    expect(selectDoc(s())!.scoped.parts).toEqual([]);
  });

  it('replaces the same id and version, keeps other versions', async () => {
    s().newProject('P');
    await savePart(part(), 'project');
    await savePart({ ...part(), version: '1.0.1' }, 'project');
    await savePart({ ...part(), name: 'Renamed' }, 'project');
    const parts = selectDoc(s())!.scoped.parts;
    expect(parts.map((p) => [p.version, p.name])).toEqual([
      ['1.0.0', 'Renamed'],
      ['1.0.1', 'New part'],
    ]);
  });

  it('refuses a part with errors and changes nothing', async () => {
    s().newProject('P');
    const bad: Part = { ...part(), primitives: [{ id: 'a', kind: 'fixed', params: { kg: 'nope' }, qty: 1 }] };
    const out = await savePart(bad, 'project');
    expect(out.ok).toBe(false);
    expect(out.diagnostics[0]).toMatchObject({ severity: 'error', code: 'expr.unknown-identifier' });
    expect(selectDoc(s())!.scoped.parts).toEqual([]);
  });

  it('with no project open, project scope is refused', async () => {
    const out = await savePart(part(), 'project');
    expect(out).toMatchObject({ ok: false });
  });
});

describe('savePart: library', () => {
  it('is refused until a sink is registered', async () => {
    expect(libraryPartSink()).toBeUndefined();
    expect((await savePart(part(), 'library')).ok).toBe(false);
  });

  it('hands a library-scoped copy to the sink', async () => {
    const save = vi.fn(async () => {});
    registerLibraryPartSink({ save, versions: () => [] });
    const out = await savePart(part(), 'library');
    expect(out.ok).toBe(true);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: 'custom.new-part', scope: 'library' }));
  });

  it('reports a sink failure', async () => {
    registerLibraryPartSink({
      save: async () => {
        throw new Error('quota');
      },
      versions: () => [],
    });
    const out = await savePart(part(), 'library');
    expect(out).toMatchObject({ ok: false, error: 'quota' });
  });
});

describe('replacesUsedVersion', () => {
  it('counts the rows of the open project pinned to this id and version', () => {
    s().newProject('P');
    const id = s().addEquipment();
    const p = part();
    s().updateEquipment(
      id,
      {
        attachments: [
          {
            id: '0190a1b2-0000-7000-8000-00000000aaaa',
            part: { partId: p.id, partVersion: '1.0.0', qty: 1 },
          },
          {
            id: '0190a1b2-0000-7000-8000-00000000bbbb',
            part: { partId: p.id, partVersion: '0.9.0', qty: 1 },
          },
        ],
      },
      'x',
    );
    expect(replacesUsedVersion(selectDoc(s()), p)).toBe(1);
    expect(replacesUsedVersion(selectDoc(s()), { ...p, version: '2.0.0' })).toBe(0);
    expect(replacesUsedVersion(null, p)).toBe(0);
  });
});
