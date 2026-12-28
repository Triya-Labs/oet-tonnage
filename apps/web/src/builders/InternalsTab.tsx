// Internals tab (PRD §8.5, ADR-0034, ADR-0054): trays, packing, demisters and part instances (an internal dome,
// a vortex breaker), one row per internal in the shared EditableTable. Every table action is one store edit (one undo step); presets and weights are the kernel's.
import {
  type Equipment,
  type EquipmentResult,
  type InternalItem,
  type Part,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './ElementsTab.module.css';
import { internalColumns, internalDiagnostics, newInternal, presetKeys, type PresetLists } from './internals';
import { linesBySource } from './itemDiagnostics';
import { partChoices, specChoices, tablesInUse } from '../library/available';
import { PartsBar } from '../customparts/PartsBar';
import { ItemPanel, OutdatedItems, type ItemRow } from '../items/ItemPanel';
import sheetStyles from '../supports/SupportSheet.module.css';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `${c.rowId}:${c.columnId}` : undefined;

export function InternalsTab({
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
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : null;
  const items = equipment.internals;
  const chosen = useUiStore((s) => s.chosenRowId);
  const setChosen = useUiStore((s) => s.setChosenRowId);

  const presets = useMemo<PresetLists>(
    () => ({
      trays: presetKeys(tables, 'preset.trays'),
      packing: presetKeys(tables, 'preset.packing'),
      demister: presetKeys(tables, 'preset.demister'),
    }),
    [tables],
  );
  const plateSpecs = useMemo(() => {
    return specChoices(env, doc.scoped).filter((s) => s.form === 'plate');
  }, [env, doc.scoped]);
  const parts = useMemo<readonly Part[]>(
    () => partChoices(env, doc.scoped.parts, doc.scoped.packs),
    [env, doc.scoped.parts, doc.scoped.packs],
  );
  const lines = useMemo(
    () =>
      linesBySource(
        (result?.lines ?? []).filter((l) => l.source === 'internals'),
        doc.unitSystem,
        doc.settings.rounding,
      ),
    [result, doc.unitSystem, doc.settings.rounding],
  );
  const kernel = useMemo(() => internalDiagnostics(result?.diagnostics ?? [], items), [result, items]);
  const columns = useMemo(
    () =>
      internalColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        elements: elements ?? [],
        presets,
        plateSpecs,
        parts,
        lines,
        kernel,
      }),
    [doc.unitSystem, doc.settings.rounding, elements, presets, plateSpecs, parts, lines, kernel],
  );

  if (!elements) return <p className={styles.hint}>{t('internals.notVessel')}</p>;
  const rows = items.flatMap((i): ItemRow[] =>
    i.kind === 'part' ? [{ id: i.id, instance: i.part, siteFitted: i.shopFitted === false }] : [],
  );
  // A tray, packing or demister row has all its sizes in the table.
  const on = items.some((i) => i.id === chosen) ? chosen : undefined;
  const sheet = rows.length > 0 && (on === undefined || rows.some((r) => r.id === on));
  return (
    <>
      <PartsBar doc={doc} equipment={equipment} section="internals" />
      <OutdatedItems equipment={equipment} section="internals" rows={rows} parts={parts} />
      <div className={sheet ? sheetStyles.tableBox : sheetStyles.tableAlone}>
        <EditableTable<InternalItem>
          label={t('internals.label')}
          columns={columns}
          rows={items}
          getRowId={(r) => r.id}
          onChange={(rows, change) => setSectionRows(equipment.id, 'internals', rows, changeKey(change))}
          createRow={() => newInternal(newId())}
          duplicateRow={(r) => ({ ...r, id: newId() })}
          emptyHint={t('internals.empty')}
          highlightRowId={hovered}
          onRowHover={setHovered}
          onRowFocus={setChosen}
        />
      </div>
      {sheet && (
        <ItemPanel
          doc={doc}
          equipment={equipment}
          result={result}
          section="internals"
          rows={rows}
          chosen={on}
          parts={parts}
        />
      )}
    </>
  );
}
