// Insulation/lining tab (PRD §8.9, ADR-0041): insulation layers and lining layers, two EditableTables one under
// the other. Every table action is one store edit (one undo step); area and weights are the kernel's. Hovering
// an insulation row highlights the layer in the sketch.
import {
  type Equipment,
  type EquipmentResult,
  type InsulationLayer,
  type LiningLayer,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import {
  insulationColumns,
  insulationDiagnostics,
  insulationResults,
  liningColumns,
  liningDiagnostics,
  liningResults,
  newInsulationLayer,
  newLayerRates,
  newLiningLayer,
  presetChoices,
} from './insulation';
import styles from './InsulationTab.module.css';
import { specChoices, tablesInUse } from '../library/available';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `${c.rowId}:${c.columnId}` : undefined;

export function InsulationTab({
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
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const body = equipment.body;
  const elements = useMemo(
    () => (body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : []),
    [body],
  );
  const isTank = body.kind === 'tank';
  const insulation = equipment.insulation;
  const lining = equipment.lining;

  const insulationPresets = useMemo(() => presetChoices(tables, 'insulation', 'kgPerM3'), [tables]);
  const claddingPresets = useMemo(() => presetChoices(tables, 'cladding', 'kgPerM2'), [tables]);
  const plateSpecs = useMemo(() => {
    return specChoices(env, doc.scoped).filter((s) => s.form === 'plate');
  }, [env, doc.scoped]);
  const diagnostics = useMemo(() => result?.diagnostics ?? [], [result]);
  const insResults = useMemo(() => insulationResults(result), [result]);
  const linResults = useMemo(() => liningResults(result), [result]);
  const insKernel = useMemo(() => insulationDiagnostics(diagnostics, insulation), [diagnostics, insulation]);
  const linKernel = useMemo(() => liningDiagnostics(diagnostics, lining), [diagnostics, lining]);

  const insColumns = useMemo(
    () =>
      insulationColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        elements,
        results: insResults,
        kernel: insKernel,
        insulationPresets,
        claddingPresets,
        tank: isTank,
      }),
    [
      isTank,
      doc.unitSystem,
      doc.settings.rounding,
      elements,
      insResults,
      insKernel,
      insulationPresets,
      claddingPresets,
    ],
  );
  const linColumns = useMemo(
    () =>
      liningColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        elements,
        results: linResults,
        kernel: linKernel,
        plateSpecs,
      }),
    [doc.unitSystem, doc.settings.rounding, elements, linResults, linKernel, plateSpecs],
  );

  return (
    <div className={styles.tab}>
      <section className={styles.section} data-testid="insulation-table">
        <h2 className={styles.heading}>{t('insulation.label')}</h2>
        <EditableTable<InsulationLayer>
          label={t('insulation.label')}
          columns={insColumns}
          rows={insulation}
          getRowId={(r) => r.id}
          onChange={(next, change) => setRows(equipment.id, 'insulation', next, changeKey(change))}
          createRow={() =>
            newInsulationLayer(newId(), insulation, newLayerRates(insulationPresets, claddingPresets))
          }
          duplicateRow={(r) => ({ ...r, id: newId() })}
          emptyHint={t(isTank ? 'insulation.emptyTank' : 'insulation.empty')}
          highlightRowId={hovered}
          onRowHover={setHovered}
        />
      </section>
      {isTank ? (
        <p className={styles.note} data-testid="lining-tank-note">
          {t('lining.tank')}
        </p>
      ) : (
        <section className={styles.section} data-testid="lining-table">
          <h2 className={styles.heading}>{t('lining.label')}</h2>
          <EditableTable<LiningLayer>
            label={t('lining.label')}
            columns={linColumns}
            rows={lining}
            getRowId={(r) => r.id}
            onChange={(next, change) => setRows(equipment.id, 'lining', next, changeKey(change))}
            createRow={() => newLiningLayer(newId())}
            duplicateRow={(r) => ({ ...r, id: newId() })}
            emptyHint={t('lining.empty')}
          />
        </section>
      )}
    </div>
  );
}
