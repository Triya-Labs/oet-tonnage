// The size sheet of the Internals and Attachments tabs (ADR-0135): finds the item the user is on and writes its changes
// into the project as single undo steps. Also the note about items saved with sizes that are no longer in use.
import type { Equipment, EquipmentResult, Part, PartInstance, ProjectDoc } from '@oet/tonnage-core';
import { ATTACHMENT_DETAILS, TABLE_SIZED_ATTACHMENTS } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import table from '../builders/ElementsTab.module.css';
import { tf } from '../components/table/text';
import { withSeparateCopy, withUse, type Spot } from '../customparts/project';
import { useCustomPartStore } from '../customparts/store';
import { useLibraryStore } from '../store/library';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { ItemSheet } from './ItemSheet';
import { asOwnPart, isOutdated, onVersion } from './sheet';

export interface ItemRow {
  id: string;
  instance: PartInstance;
  siteFitted: boolean;
}
type Tab = 'internals' | 'attachments';

/** The part a row points to: its own version, else the newest of that id. */
const partFor = (p: PartInstance, parts: readonly Part[]): Part | undefined => {
  const same = parts.filter((x) => x.id === p.partId);
  return same.find((x) => x.version === p.partVersion) ?? same.at(-1);
};

export function ItemPanel({
  doc,
  equipment,
  result,
  section,
  rows,
  chosen,
  parts,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
  section: Tab;
  /** The rows of the table that hold an item, in table order. */
  rows: readonly ItemRow[];
  /** The row the user is on; the first item until there is one. */
  chosen: string | undefined;
  parts: readonly Part[];
}) {
  const edit = useProjectStore((s) => s.edit);
  const kept = useLibraryStore((s) => s.parts);
  const openDataBook = useUiStore((s) => s.openDataBook);
  const at = chosen === undefined ? 0 : rows.findIndex((r) => r.id === chosen);
  const row = rows[at];
  const part = row && partFor(row.instance, parts);
  if (!row || !part) return null;
  const spot: Spot = { equipmentId: equipment.id, section, rowId: row.id };
  const dataset =
    part.scope === 'builtin'
      ? (TABLE_SIZED_ATTACHMENTS[part.id] ?? (ATTACHMENT_DETAILS[part.id] ? 'attach.detail-std' : undefined))
      : undefined;
  const lineId = `${row.id}:part`;
  const own = [...doc.scoped.parts, ...kept].some((p) => p.id === part.id && p.version === part.version);
  return (
    <ItemSheet
      key={`${row.id}:${part.id}`}
      doc={doc}
      equipment={equipment}
      result={result}
      part={part}
      instance={row.instance}
      siteFitted={row.siteFitted}
      lineId={lineId}
      lines={(result?.lines ?? []).filter((l) => l.id === lineId)}
      place={rows.length > 1 ? { n: at + 1, total: rows.length } : undefined}
      onInstance={(change, key) =>
        edit((d) => withUse(d, spot, { instance: change }), key && `${section}:${row.id}:${key}`)
      }
      onSiteFitted={(siteFitted) => edit((d) => withUse(d, spot, { siteFitted }))}
      onOpenTable={dataset === undefined ? undefined : () => openDataBook(dataset)}
      onPieces={(use) => {
        const { show } = useCustomPartStore.getState();
        if (own) return show(part, equipment.id, spot);
        const made = withSeparateCopy(doc, spot, asOwnPart(part, use), newId());
        edit(() => made.doc);
        show(made.part, equipment.id, spot);
      }}
    />
  );
}

export function OutdatedItems({
  equipment,
  section,
  rows,
  parts,
}: {
  equipment: Equipment;
  section: Tab;
  rows: readonly ItemRow[];
  parts: readonly Part[];
}) {
  const edit = useProjectStore((s) => s.edit);
  const outdated = rows.flatMap((row) => {
    const part = partFor(row.instance, parts);
    return isOutdated(row.instance, part) ? [{ row, part }] : [];
  });
  return (
    <div role="status" className={table.followed} hidden={outdated.length === 0} data-testid="outdated-items">
      {outdated.length > 0 && (
        <>
          <span>
            {tf('item.outdated', { list: [...new Set(outdated.map((o) => o.part.name))].join(', ') })}
          </span>
          <button
            type="button"
            className={table.followedUndo}
            onClick={() =>
              edit((doc) =>
                outdated.reduce(
                  (d, { row, part }) =>
                    withUse(
                      d,
                      { equipmentId: equipment.id, section, rowId: row.id },
                      { instance: (p) => onVersion(p, part) },
                    ),
                  doc,
                ),
              )
            }
          >
            {t('item.outdatedKeep')}
          </button>
        </>
      )}
    </div>
  );
}
