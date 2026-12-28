// Attachments tab (PRD §8.10, ADR-0042): lifting lugs, trunnions, clips, custom parts and loose weights, one row
// each in the shared EditableTable. Weights are the kernel's `<id>:part` / `<id>:loose` lines.
import type { Element, Equipment, EquipmentResult, Part, ProjectDoc } from '@oet/tonnage-core';
import type { AttachmentItem } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { PartsBar } from '../customparts/PartsBar';
import { ItemPanel, OutdatedItems, type ItemRow } from '../items/ItemPanel';
import sheetStyles from '../supports/SupportSheet.module.css';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import {
  attachmentColumns,
  attachmentDiagnostics,
  attachmentLines,
  defaultAttachmentPart,
  newAttachmentPart,
  newLoose,
} from './attachments';
import { partChoices } from '../library/available';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `attachments:${c.rowId}:${c.columnId}` : undefined;

const NO_ELEMENTS: readonly Element[] = [];

export function AttachmentsTab({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const setRows = useProjectStore((s) => s.setSectionRows);
  const env = useEvaluationStore((s) => s.env);
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : NO_ELEMENTS;
  const rows = equipment.attachments;
  const chosen = useUiStore((s) => s.chosenRowId);
  const setChosen = useUiStore((s) => s.setChosenRowId);

  const parts = useMemo<readonly Part[]>(
    () => partChoices(env, doc.scoped.parts, doc.scoped.packs),
    [env, doc.scoped.parts, doc.scoped.packs],
  );
  const lines = useMemo(() => attachmentLines(result?.lines ?? []), [result]);
  const kernel = useMemo(() => attachmentDiagnostics(result?.diagnostics ?? [], rows), [result, rows]);
  const tank = equipment.body.kind === 'tank';
  const columns = useMemo(
    () =>
      attachmentColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        parts,
        tank,
        elements,
        lines,
        kernel,
      }),
    [doc.unitSystem, doc.settings.rounding, parts, tank, elements, lines, kernel],
  );

  const items = rows.flatMap((r): ItemRow[] =>
    r.part ? [{ id: r.id, instance: r.part, siteFitted: r.shopFitted === false }] : [],
  );
  const on = rows.some((r) => r.id === chosen) ? chosen : undefined;
  const sheet = items.length > 0 && (on === undefined || items.some((r) => r.id === on));
  return (
    <>
      <PartsBar doc={doc} equipment={equipment} section="attachments" />
      <OutdatedItems equipment={equipment} section="attachments" rows={items} parts={parts} />
      <div className={sheet ? sheetStyles.tableBox : sheetStyles.tableAlone}>
        <EditableTable<AttachmentItem>
          label={t('attachments.label')}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          onChange={(next, change) => setRows(equipment.id, 'attachments', next, changeKey(change))}
          createRow={() => {
            const part = defaultAttachmentPart(parts);
            return part ? newAttachmentPart(newId(), part) : newLoose(newId());
          }}
          duplicateRow={(r) => ({ ...r, id: newId() })}
          emptyHint={t('attachments.empty')}
          onRowFocus={setChosen}
        />
      </div>
      {sheet && (
        <ItemPanel
          doc={doc}
          equipment={equipment}
          result={result}
          section="attachments"
          rows={items}
          chosen={on}
          parts={parts}
        />
      )}
    </>
  );
}
