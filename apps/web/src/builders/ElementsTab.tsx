// Elements tab (PRD §8.2, ADR-0032): the vessel's element stack in the shared EditableTable, one row per
// element, bottom→top (vertical) or left→right (horizontal). Every table action is one store edit (one undo
// step); positions and weights are the kernel's (bodyLayout, EquipmentResult). Hovering a row highlights the
// element in the sketch and the other way round.
import {
  bodyLayout,
  type Element,
  type EquipmentResult,
  type EvaluatedLine,
  type Equipment,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { elementColumns, elementDiagnostics, newShell } from './elements';
import styles from './ElementsTab.module.css';
import { specChoices } from '../library/available';
import { settleHelperFlags } from './thicknessHelper';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `${c.rowId}:${c.columnId}` : undefined;

export function ElementsTab({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const setElements = useProjectStore((s) => s.setElements);
  const env = useEvaluationStore((s) => s.env);
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const openHelper = useUiStore((s) => s.openThicknessHelper);
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : null;
  const orientation = body.kind === 'vessel' || body.kind === 'exchanger' ? body.orientation : 'vertical';

  const plateSpecs = useMemo(() => {
    return specChoices(env, doc.scoped.specs).filter((s) => s.form === 'plate');
  }, [env, doc.scoped.specs]);
  const formDefaultId = equipment.formDefaultsOverride?.plate ?? doc.settings.formDefaults.plate;
  const formDefaultName = plateSpecs.find((s) => s.id === formDefaultId)?.name ?? formDefaultId;
  const layout = useMemo(
    () => (elements ? bodyLayout({ orientation, elements }, doc.settings) : null),
    [elements, orientation, doc.settings],
  );
  const lines = useMemo(() => {
    const m = new Map<string, EvaluatedLine>();
    for (const l of result?.lines ?? []) if (l.source === 'elements' && l.sourceId) m.set(l.sourceId, l);
    return m;
  }, [result]);
  const kernel = useMemo(
    () => elementDiagnostics(result?.diagnostics ?? [], elements ?? []),
    [result, elements],
  );
  const columns = useMemo(
    () =>
      elementColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        orientation,
        plateSpecs,
        formDefaultName,
        layout,
        lines,
        kernel,
        onCalculate: (row) => openHelper(equipment.id, row.id),
      }),
    [
      doc.unitSystem,
      doc.settings.rounding,
      orientation,
      plateSpecs,
      formDefaultName,
      layout,
      lines,
      kernel,
      openHelper,
      equipment.id,
    ],
  );

  if (!elements) {
    return <p className={styles.hint}>{t('elements.notVessel')}</p>;
  }
  return (
    <EditableTable<Element>
      label={t('elements.label')}
      columns={columns}
      rows={elements}
      getRowId={(r) => r.id}
      onChange={(rows, change) =>
        setElements(equipment.id, settleHelperFlags(elements, rows), changeKey(change))
      }
      createRow={() => newShell(newId(), elements)}
      duplicateRow={(r) => ({ ...r, id: newId() })}
      emptyHint={t('elements.empty')}
      highlightRowId={hovered}
      onRowHover={setHovered}
    />
  );
}
