// Nozzles tab (PRD §8.4, ADR-0033): one row per nozzle mark in the shared EditableTable. Every table action is
// one store edit (one undo step); weights are the kernel's nozzle lines; hovering a row highlights the nozzle in
// the sketch and the other way round. Excel paste and duplicate-row come from the table.
import {
  display,
  unitLabel,
  type Element,
  type Equipment,
  type EquipmentResult,
  type NozzleRow,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { finishNozzle, prepareNozzlePaste, projectionQuestion } from './nozzlePaste';
import { newNozzle, nextMark, nozzleColumns, nozzleDiagnostics, nozzleLines } from './nozzles';
import { specChoices } from '../library/available';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `nozzles:${c.rowId}:${c.columnId}` : undefined;

const NO_ELEMENTS: readonly Element[] = [];

export function NozzlesTab({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const edit = useProjectStore((s) => s.editEquipment);
  const env = useEvaluationStore((s) => s.env);
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : NO_ELEMENTS;
  const vertical = !(body.kind === 'vessel' || body.kind === 'exchanger') || body.orientation === 'vertical';
  const rows = equipment.nozzles;
  const tank = body.kind === 'tank' ? body : undefined;

  const specs = useMemo(() => {
    return specChoices(env, doc.scoped);
  }, [env, doc.scoped]);
  const projectionTable = equipment.settingsOverride?.projectionTable ?? doc.settings.projectionTable;
  const lines = useMemo(() => nozzleLines(result?.lines ?? []), [result]);
  const kernel = useMemo(() => nozzleDiagnostics(result?.diagnostics ?? [], rows), [result, rows]);
  const columns = useMemo(
    () =>
      nozzleColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        elements,
        vertical,
        projectionTable,
        specs,
        lines,
        kernel,
        tank,
      }),
    [doc.unitSystem, doc.settings.rounding, elements, vertical, projectionTable, specs, lines, kernel, tank],
  );

  const length = (mm: number) =>
    `${display(mm, 'length', doc.unitSystem, { rounding: doc.settings.rounding }).text} ${unitLabel('length', doc.unitSystem)}`;

  return (
    <EditableTable<NozzleRow>
      label={t('nozzles.label')}
      columns={columns}
      rows={rows}
      getRowId={(r) => r.id}
      onChange={(next, change) => edit(equipment.id, (e) => ({ ...e, nozzles: next }), changeKey(change))}
      createRow={() => newNozzle(newId(), rows)}
      duplicateRow={(r) => ({ ...r, id: newId(), mark: nextMark(rows) })}
      emptyHint={t('nozzles.empty')}
      highlightRowId={hovered}
      onRowHover={setHovered}
      pasteBox={{ title: t('nozzles.paste.title'), reads: t('nozzles.paste.reads') }}
      preparePaste={prepareNozzlePaste}
      pasteQuestion={projectionQuestion(body, doc.unitSystem)}
      finishPasted={finishNozzle(body, length)}
    />
  );
}
