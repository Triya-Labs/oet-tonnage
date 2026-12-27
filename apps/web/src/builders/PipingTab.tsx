// Piping/coils tab (PRD §8.7, ADR-0040): helical coils, limpet coils and pipe runs with B16.9 fittings in the
// shared EditableTable, one row per item. Every table action is one store edit (one undo step); developed
// length and weights are the kernel's.
import { type Equipment, type EquipmentResult, type PipingItem, type ProjectDoc } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import styles from './ElementsTab.module.css';
import { newPipingRow, pipingColumns, pipingDiagnostics, pipingResults, scheduleOptions } from './piping';
import { specChoices, tablesInUse } from '../library/available';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `${c.rowId}:${c.columnId}` : undefined;

export function PipingTab({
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
  const tables = tablesInUse(env, doc.scoped.datasetOverrides);
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : null;
  const rows = equipment.piping;

  const pipeSpecs = useMemo(() => {
    return specChoices(env, doc.scoped).filter((s) => s.form === 'pipe');
  }, [env, doc.scoped]);
  const formDefaultId = equipment.formDefaultsOverride?.pipe ?? doc.settings.formDefaults.pipe;
  const formDefaultName = pipeSpecs.find((s) => s.id === formDefaultId)?.name ?? formDefaultId;
  const schedules = useMemo(() => scheduleOptions(tables), [tables]);
  const results = useMemo(() => pipingResults(result), [result]);
  const kernel = useMemo(() => pipingDiagnostics(result?.diagnostics ?? [], rows), [result, rows]);
  const columns = useMemo(
    () =>
      pipingColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        scheduleOptions: schedules,
        pipeSpecs,
        formDefaultName,
        elements: elements ?? [],
        results,
        kernel,
        rows,
      }),
    [
      doc.unitSystem,
      doc.settings.rounding,
      schedules,
      pipeSpecs,
      formDefaultName,
      elements,
      results,
      kernel,
      rows,
    ],
  );

  if (!elements) return <p className={styles.hint}>{t('piping.notVessel')}</p>;
  return (
    <EditableTable<PipingItem>
      label={t('piping.label')}
      columns={columns}
      rows={rows}
      getRowId={(r) => r.id}
      onChange={(next, change) => setRows(equipment.id, 'piping', next, changeKey(change))}
      createRow={() => newPipingRow(newId(), rows, elements)}
      duplicateRow={(r) => ({ ...r, id: newId() })}
      emptyHint={t('piping.empty')}
    />
  );
}
