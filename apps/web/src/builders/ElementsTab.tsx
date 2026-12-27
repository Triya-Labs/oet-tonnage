// Elements tab (PRD §8.2, ADR-0032): the vessel's element stack in the shared EditableTable, one row per
// element, bottom→top (vertical) or left→right (horizontal). Every table action is one store edit (one undo
// step); positions and weights are the kernel's (bodyLayout, EquipmentResult). Hovering a row highlights the
// element in the sketch and the other way round.
import {
  bodyLayout,
  display,
  followDiameters,
  type Element,
  type ElementType,
  type EquipmentResult,
  type EvaluatedLine,
  type Equipment,
  type FollowedDiameter,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useMemo, useState } from 'react';
import { t, type StringKey } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { ADDABLE_ELEMENT_TYPES, addElement, elementColumns, elementDiagnostics, newShell } from './elements';
import styles from './ElementsTab.module.css';
import { specChoices } from '../library/available';
import { supportSpecOf } from './mainMaterial';
import { settleHelperFlags } from './thicknessHelper';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `${c.rowId}:${c.columnId}` : undefined;

/** What followed the last diameter edit, and the stack as it would be without it. */
interface Followed {
  /** The stack the edit wrote; the notice goes away once the stack is anything else. */
  written: readonly Element[];
  moved: readonly FollowedDiameter[];
  alone: Element[];
}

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
  const [followed, setFollowed] = useState<Followed | null>(null);
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : null;
  const orientation = body.kind === 'vessel' || body.kind === 'exchanger' ? body.orientation : 'vertical';

  const plateSpecs = useMemo(() => {
    return specChoices(env, doc.scoped.specs).filter((s) => s.form === 'plate');
  }, [env, doc.scoped.specs]);
  const skirtSpecId = supportSpecOf(equipment, plateSpecs, doc.settings.formDefaults);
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
  const onChange = (rows: Element[], change: TableChange) => {
    const alone = settleHelperFlags(elements, rows);
    // Joined heads, cones and skirts follow an edited diameter in the same undo step (PRD Q32, ADR-0116).
    const follow =
      change.type === 'edit' || change.type === 'paste'
        ? followDiameters(elements, rows)
        : { elements: rows, moved: [] };
    const written = follow.moved.length > 0 ? settleHelperFlags(elements, follow.elements) : alone;
    setFollowed(follow.moved.length > 0 ? { written, moved: follow.moved, alone } : null);
    setElements(equipment.id, written, changeKey(change));
  };
  const showLength = (v: number) =>
    display(v, 'length', doc.unitSystem, { rounding: doc.settings.rounding }).text;
  const notice = followed && followed.written === elements ? followed : null;

  return (
    <div className={styles.tab}>
      <div className={styles.toolbar}>
        <label className={styles.addLabel}>
          <span>{t('elements.addElement')}</span>
          <select
            className={styles.addSelect}
            value=""
            title={t('elements.addElementHint')}
            aria-label={t('elements.addElement')}
            onChange={(e) => {
              const type = e.target.value as ElementType;
              if (!type) return;
              setElements(equipment.id, addElement(elements, type, newId(), skirtSpecId).elements);
            }}
          >
            <option value="">{t('elements.addElementChoose')}</option>
            {ADDABLE_ELEMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`element.${type}` as StringKey)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div role="status" className={styles.followed} hidden={!notice} data-testid="followed-diameters">
        {notice && (
          <>
            <span>
              {tf('elements.followed', {
                list: notice.moved
                  .map((m) =>
                    tf('elements.followedItem', {
                      type: t(`element.${elements[m.index]!.type}` as StringKey),
                      n: m.index + 1,
                      from: showLength(m.from),
                      to: showLength(m.to),
                    }),
                  )
                  .join('; '),
              })}
            </span>
            <button
              type="button"
              className={styles.followedUndo}
              onClick={() => {
                setFollowed(null);
                setElements(equipment.id, notice.alone);
              }}
            >
              {t('elements.followedUndo')}
            </button>
          </>
        )}
      </div>
      <div className={styles.table}>
        <EditableTable<Element>
          label={t('elements.label')}
          columns={columns}
          rows={elements}
          getRowId={(r) => r.id}
          onChange={onChange}
          createRow={() => newShell(newId(), elements)}
          duplicateRow={(r) => ({ ...r, id: newId() })}
          emptyHint={t('elements.empty')}
          highlightRowId={hovered}
          onRowHover={setHovered}
        />
      </div>
    </div>
  );
}
