// Where custom parts live: built in the project, copied from the user's library on the first change, saved for all
// projects under a new version when another project may use the earlier one.
import type { Part, ProjectDoc } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { createEquipment, createProject } from '../store/defaults';
import {
  findPart,
  isUntouched,
  newOwnPart,
  newerInner,
  savedForAll,
  spotsOn,
  rowAt,
  countUses,
  usedOn,
  versionForAll,
  withPartChanged,
  withRow,
  withSeparateCopy,
  withUse,
  withVersion,
  withoutPart,
  type Spot,
} from './project';
import { addPart, addPiece, startPiece } from './sheet';

let n = 0;
const newId = () => `00000000-0000-7000-8000-${String(++n).padStart(12, '0')}`;
function project(): { doc: ProjectDoc; spot: Spot; other: string } {
  const base = createProject({ newId, now: '2026-12-28T00:00:00.000Z', name: 'P' });
  const sub = base.subCategories[0]!.id;
  const a = createEquipment({ newId, tag: 'V-1', subCategoryId: sub });
  const b = createEquipment({ newId, tag: 'V-2', subCategoryId: sub });
  const doc = { ...base, equipment: [a, b] };
  return { doc, spot: { equipmentId: a.id, section: 'internals', rowId: newId() }, other: b.id };
}
const withPlate = (part: Part): Part => addPiece(part, startPiece(part, 'plate', {}, ''), {});

describe('custom parts in a project', () => {
  it('makes the part and its row together, and takes both away when nothing was entered', () => {
    const { doc, spot } = project();
    const made = newOwnPart(doc, spot, newId());
    expect(made.part).toMatchObject({ name: 'New part', category: 'welded-internal', scope: 'project' });
    expect(rowAt(made.doc, spot)).toEqual({
      instance: { partId: made.part.id, partVersion: '1.0.0', qty: 1 },
      siteFitted: false,
    });
    expect(isUntouched(made.part)).toBe(true);
    expect(isUntouched(withPlate(made.part))).toBe(false);
    expect(withoutPart(made.doc, made.part)).toEqual(doc);
    expect(newOwnPart(made.doc, { ...spot, rowId: newId() }, newId()).part.name).toBe('New part 2');
  });

  it('sets how many, the level and whether the row is fitted at site', () => {
    const { doc, spot } = project();
    const made = newOwnPart(doc, spot, newId());
    const next = withUse(made.doc, spot, {
      instance: (p) => ({ ...p, qty: 3, elevation: 1500 }),
      siteFitted: true,
    });
    expect(rowAt(next, spot)).toMatchObject({ instance: { qty: 3, elevation: 1500 }, siteFitted: true });
    expect(rowAt(withUse(next, spot, { siteFitted: false }), spot)?.siteFitted).toBe(false);
  });

  it('knows where a part is used and gives one row a separate copy', () => {
    const { doc, spot, other } = project();
    const made = newOwnPart(doc, spot, newId());
    const both = withRow(made.doc, { equipmentId: other, section: 'attachments', rowId: newId() }, made.part);
    expect(usedOn(both, made.part).map((e) => e.tag)).toEqual(['V-1', 'V-2']);
    expect(countUses(both, made.part)).toBe(2);
    expect(spotsOn(both.equipment[0]!, both.scoped.parts)).toEqual([{ spot, part: made.part }]);
    const copy = withSeparateCopy(both, spot, made.part, newId());
    expect(copy.part.name).toBe('New part (copy)');
    expect(usedOn(copy.doc, made.part).map((e) => e.tag)).toEqual(['V-2']);
    expect(usedOn(copy.doc, copy.part).map((e) => e.tag)).toEqual(['V-1']);
  });

  it('changes a part kept for all projects only in this project', () => {
    const { doc, spot } = project();
    const kept: Part = { ...withPlate(newOwnPart(doc, spot, newId()).part), scope: 'library' };
    const used = withRow(doc, spot, kept);
    expect(findPart(used, [kept], kept)).toBe(kept);
    expect(savedForAll(kept, [kept])).toBe('yes');
    const next = withPartChanged(used, kept, withPlate(kept));
    const mine = findPart(next, [kept], kept)!;
    expect(mine).toMatchObject({ id: kept.id, version: kept.version, scope: 'project' });
    expect(mine.primitives).toHaveLength(2);
    expect(savedForAll(mine, [kept])).toBe('earlier');
    expect(savedForAll(mine, [])).toBe('no');
  });

  it('saves a changed part for all projects as a new version and moves this project to it', () => {
    const { doc, spot } = project();
    const made = newOwnPart(doc, spot, newId());
    const kept: Part = { ...made.part, scope: 'library' };
    expect(versionForAll(made.doc, made.part, [])).toBe('1.0.0');
    expect(versionForAll(made.doc, made.part, [kept])).toBe('1.0.0');
    const changed = withPlate(made.part);
    const edited = withPartChanged(made.doc, made.part, changed);
    expect(versionForAll(edited, changed, [kept])).toBe('1.0.1');
    const moved = withVersion(edited, changed, '1.0.1');
    expect(rowAt(moved, spot)?.instance.partVersion).toBe('1.0.1');
    expect(moved.scoped.parts.map((p) => p.version)).toEqual(['1.0.1']);
  });

  it('offers the newer sizes of a part used inside another', () => {
    const { doc, spot } = project();
    const made = newOwnPart(doc, spot, newId());
    const inner = made.part;
    const outer = addPart({ ...inner, id: 'own.outer' }, inner);
    const piece = outer.parts![0]!.part;
    expect(newerInner(piece, made.doc, [])).toBeUndefined();
    const changed = withPartChanged(made.doc, inner, withPlate(inner));
    expect(newerInner(piece, changed, [])?.primitives).toHaveLength(1);
  });
});
