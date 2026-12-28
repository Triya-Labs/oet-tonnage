// Adding a catalogue item (ADR-0137): where each of the 81 items goes, with real built-in parts.
import {
  CATALOGUE,
  usualItems,
  type CatalogueKind,
  type Equipment,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { t } from '../app/i18n';
import { attachmentParts } from '../builders/attachments';
import { internalParts } from '../builders/internals';
import { loadBaseEnvironment } from '../datasets/environment';
import { rowOf, tabOf, withItemAdded, withMark } from './project';

const base = {
  id: 'e',
  tag: 'V-1',
  subCategoryId: 's',
  qty: 1,
  nozzles: [],
  supports: [],
  internals: [],
  piping: [],
  platforms: [],
  insulation: [],
  lining: [],
  attachments: [],
  liquids: [],
};
const equipment = (kind: CatalogueKind): Equipment =>
  ({
    ...base,
    body: kind === 'tank' ? { kind: 'tank' } : { kind: 'vessel', orientation: 'vertical', elements: [] },
  }) as unknown as Equipment;
const docOf = (e: Equipment) => ({ equipment: [e] }) as unknown as ProjectDoc;

let parts: Awaited<ReturnType<typeof loadBaseEnvironment>>['env']['parts'];
beforeAll(async () => {
  parts = (await loadBaseEnvironment()).env.parts;
});
const presets = { trays: ['sieve'], packing: ['P'], demister: ['D'] };

describe('the catalogue on screen', () => {
  it('every item can be added where it belongs, and its table offers it', () => {
    const builtin = parts!.builtin!;
    for (const item of CATALOGUE) {
      expect(t(`catalogue.item.${item.key}`)).toBeTruthy();
      for (const kind of item.kinds) {
        for (const entry of item.entries) {
          const e = equipment(kind);
          const r = withItemAdded(docOf(e), 'e', item, entry, { rowId: 'r', parts: builtin, presets });
          const where = `${item.key} on ${kind}`;
          expect(r, where).toBeDefined();
          expect(r!.placed.tab, where).toBe(tabOf(e, entry));
          const after = r!.doc.equipment[0]!;
          if (entry.to === 'tab') {
            expect(after, where).toBe(e);
            continue;
          }
          const tab = r!.placed.tab as 'supports' | 'internals' | 'attachments';
          expect(
            after[tab].map((x) => x.id),
            where,
          ).toEqual(['r']);
          if (entry.to !== 'part') continue;
          expect(rowOf(after, item), where).toEqual({ tab, rowId: 'r' });
          const id = `builtin.${entry.part}`;
          if (tab === 'attachments')
            expect(
              attachmentParts(builtin, kind === 'tank').some((p) => p.id === id),
              where,
            ).toBe(true);
          if (tab === 'internals')
            expect(
              internalParts(builtin).some((p) => p.id === id),
              where,
            ).toBe(true);
        }
      }
    }
  });

  it('a mark settles an item, adding the item clears the mark, and undoing it leaves nothing behind', () => {
    const item = CATALOGUE.find((i) => i.key === 'liftingLugs')!;
    const doc = docOf(equipment('vessel'));
    const state = (d: ProjectDoc) => usualItems(d.equipment[0]!).find((u) => u.item.key === item.key)?.state;
    expect(state(doc)).toBe('open');
    const marked = withMark(doc, 'e', item.key, 'not-needed');
    expect(state(marked)).toBe('not-needed');
    expect(withMark(marked, 'e', item.key, undefined)).toEqual(doc);
    const added = withItemAdded(marked, 'e', item, item.entries[0]!, {
      rowId: 'r',
      parts: parts!.builtin!,
      presets,
    })!.doc;
    expect(state(added)).toBe('included');
    expect(added.equipment[0]!.itemMarks).toBeUndefined();
  });
});
