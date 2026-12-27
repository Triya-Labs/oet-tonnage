// Platforms tab (PRD §8.8, ADR-0034): one row per platform in the shared EditableTable, with ladder, cage and
// handrail rates. Every table action is one store edit (one undo step); weights are the kernel's.
import { type Equipment, type EquipmentResult, type PlatformItem, type ProjectDoc } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tablesInUse } from '../library/available';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './ElementsTab.module.css';
import { linesBySource } from './itemDiagnostics';
import { newPlatform, platformColumns, platformDiagnostics } from './platforms';
import { presetKeys } from './internals';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `${c.rowId}:${c.columnId}` : undefined;

export function PlatformsTab({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const setSectionRows = useProjectStore((s) => s.setSectionRows);
  const env = useEvaluationStore((s) => s.env);
  const tables = tablesInUse(env, doc.scoped.datasetOverrides);
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const body = equipment.body;
  const hasShell = body.kind === 'vessel' || body.kind === 'exchanger';
  const items = equipment.platforms;

  const gratings = useMemo(() => presetKeys(tables, 'preset.platform'), [tables]);
  const lines = useMemo(
    () =>
      linesBySource(
        (result?.lines ?? []).filter((l) => l.source === 'platforms'),
        doc.unitSystem,
        doc.settings.rounding,
      ),
    [result, doc.unitSystem, doc.settings.rounding],
  );
  const kernel = useMemo(() => platformDiagnostics(result?.diagnostics ?? [], items), [result, items]);
  const columns = useMemo(
    () =>
      platformColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        gratings,
        lines,
        kernel,
      }),
    [doc.unitSystem, doc.settings.rounding, gratings, lines, kernel],
  );

  if (!hasShell) return <p className={styles.hint}>{t('platforms.notVessel')}</p>;
  return (
    <EditableTable<PlatformItem>
      label={t('platforms.label')}
      columns={columns}
      rows={items}
      getRowId={(r) => r.id}
      onChange={(rows, change) => setSectionRows(equipment.id, 'platforms', rows, changeKey(change))}
      createRow={() => newPlatform(newId(), items, gratings)}
      duplicateRow={(r) => ({ ...r, id: newId() })}
      emptyHint={t('platforms.empty')}
      highlightRowId={hovered}
      onRowHover={setHovered}
    />
  );
}
