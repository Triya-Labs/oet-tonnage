// Attachments tab (PRD §8.10, ADR-0042): lifting lugs, trunnions, clips, custom parts and loose weights, one row
// each in the shared EditableTable. Weights are the kernel's `<id>:part` / `<id>:loose` lines.
import type { Element, Equipment, EquipmentResult, Part, ProjectDoc } from '@oet/tonnage-core';
import type { AttachmentItem } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { PartsToolbar } from '../parts/PartsToolbar';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import {
  attachmentColumns,
  attachmentDiagnostics,
  attachmentLines,
  defaultAttachmentPart,
  newAttachmentPart,
  newLoose,
} from './attachments';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `attachments:${c.rowId}:${c.columnId}` : undefined;

const NO_PARTS: readonly Part[] = [];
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

  const parts = useMemo<readonly Part[]>(
    () => [
      ...(env?.parts?.builtin ?? NO_PARTS),
      ...(env?.parts?.library ?? NO_PARTS),
      ...(doc.scoped.parts ?? NO_PARTS),
    ],
    [env, doc.scoped.parts],
  );
  const lines = useMemo(() => attachmentLines(result?.lines ?? []), [result]);
  const kernel = useMemo(() => attachmentDiagnostics(result?.diagnostics ?? [], rows), [result, rows]);
  const columns = useMemo(
    () =>
      attachmentColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        parts,
        elements,
        lines,
        kernel,
      }),
    [doc.unitSystem, doc.settings.rounding, parts, elements, lines, kernel],
  );

  return (
    <>
      <PartsToolbar equipment={equipment} projectParts={doc.scoped.parts ?? NO_PARTS} />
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
      />
    </>
  );
}
