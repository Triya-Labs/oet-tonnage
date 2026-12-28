// Adding a catalogue item to an equipment, and what the user says about a usual one (M9 step 5, ADR-0137).
import type {
  CatalogueEntry,
  CatalogueItem,
  CatalogueKey,
  Equipment,
  Part,
  PartInstance,
  ProjectDoc,
} from '@oet/tonnage-core';
import { newLoose } from '../builders/attachments';
import { newInternal, withKind, type PresetLists } from '../builders/internals';
import { t } from '../app/i18n';
import type { EditorTab } from '../store/project';

export interface Placed {
  tab: EditorTab;
  /** The row to show; absent for an item that has a table of its own. */
  rowId?: string;
}

const update = (doc: ProjectDoc, id: string, f: (e: Equipment) => Equipment): ProjectDoc => ({
  ...doc,
  equipment: doc.equipment.map((e) => (e.id === id ? f(e) : e)),
});

const withoutMark = (e: Equipment, key: CatalogueKey): Equipment => {
  const { itemMarks, ...rest } = e;
  if (!itemMarks) return e;
  const { [key]: _drop, ...marks } = itemMarks;
  return Object.keys(marks).length > 0 ? { ...rest, itemMarks: marks } : rest;
};

/** What the user says about a usual item; `undefined` asks again. */
export const withMark = (
  doc: ProjectDoc,
  equipmentId: string,
  key: CatalogueKey,
  mark: 'not-needed' | 'included' | undefined,
): ProjectDoc =>
  update(doc, equipmentId, (e) =>
    mark ? { ...e, itemMarks: { ...e.itemMarks, [key]: mark } } : withoutMark(e, key),
  );

/** The table a part goes to. A tank's internals are on Attachments. */
export const sectionFor = (e: Equipment, entry: Extract<CatalogueEntry, { to: 'part' }>) =>
  entry.section === 'internals' && e.body.kind === 'tank' ? 'attachments' : entry.section;

/** Where an entry leads without adding anything. */
export const tabOf = (e: Equipment, entry: CatalogueEntry): EditorTab =>
  entry.to === 'tab'
    ? entry.tab
    : entry.to === 'part'
      ? sectionFor(e, entry)
      : entry.to === 'loose'
        ? 'attachments'
        : 'internals';

/** The project with the item on the equipment, as a new last row of its table. */
export function withItemAdded(
  doc: ProjectDoc,
  equipmentId: string,
  item: CatalogueItem,
  entry: CatalogueEntry,
  o: { rowId: string; parts: readonly Part[]; presets: PresetLists; supportSpecId?: string | undefined },
): { doc: ProjectDoc; placed: Placed } | undefined {
  const equipment = doc.equipment.find((e) => e.id === equipmentId);
  if (!equipment) return undefined;
  const id = o.rowId;
  const placed: Placed = { tab: tabOf(equipment, entry), rowId: id };
  const add = (f: (e: Equipment) => Equipment) => ({
    // A mark made before is settled by the item itself.
    doc: update(doc, equipmentId, (e) => withoutMark(f(e), item.key)),
    placed,
  });
  if (entry.to === 'tab') return { doc, placed: { tab: entry.tab } };
  if (entry.to === 'loose')
    return add((e) => {
      const row = newLoose(id);
      const loose = { ...row.loose!, description: t('catalogue.agitator') };
      return { ...e, attachments: [...e.attachments, { ...row, loose }] };
    });
  if (entry.to === 'internal')
    return add((e) => ({
      ...e,
      internals: [...e.internals, withKind(newInternal(id), entry.kind, o.presets, undefined)],
    }));
  const part = o.parts.filter((p) => p.id === `builtin.${entry.part}`).at(-1);
  if (!part) return undefined;
  const use: PartInstance = {
    partId: part.id,
    partVersion: part.version,
    qty: 1,
    ...(entry.inputs ? { inputValues: { ...entry.inputs } } : {}),
  };
  const section = sectionFor(equipment, entry);
  // A support of a stainless vessel stays carbon steel (ADR-0117), as from the Supports tab.
  const newSupportOf = (p: PartInstance) => ({
    id,
    part: o.supportSpecId === undefined ? p : { ...p, materialSpecId: o.supportSpecId },
  });
  return add((e) =>
    section === 'internals'
      ? { ...e, internals: [...e.internals, { id, kind: 'part', part: use }] }
      : section === 'supports'
        ? { ...e, supports: [...e.supports, newSupportOf(use)] }
        : { ...e, attachments: [...e.attachments, { id, part: use }] },
  );
}

/** The last row of the equipment that holds the item, to open its sizes. */
export function rowOf(e: Equipment, item: CatalogueItem): Placed | undefined {
  for (const entry of [...item.entries].reverse()) {
    if (entry.to === 'internal') {
      const row = e.internals.filter((i) => i.kind === entry.kind).at(-1);
      if (row) return { tab: 'internals', rowId: row.id };
    }
    if (entry.to !== 'part') continue;
    for (const section of ['supports', 'internals', 'attachments'] as const) {
      const row = e[section].filter((r) => 'part' in r && r.part?.partId === `builtin.${entry.part}`).at(-1);
      if (row) return { tab: section, rowId: row.id };
    }
  }
  return undefined;
}
