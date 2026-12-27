// Supports tab (PRD §8.5, ADR-0033): one row per support part instance (base ring, anchor chairs, saddles,
// legs, lugs …) in the shared EditableTable. Part dimensions come from the vessel through the part's bindings;
// the Inputs cell overrides single inputs. The kernel expands the parts and supplies the weights.
import type { Element, Equipment, EquipmentResult, Part, ProjectDoc, SupportItem } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './ElementsTab.module.css';
import {
  defaultSupportPart,
  newSupport,
  outdatedSupports,
  supportColumns,
  supportDiagnostics,
  supportLines,
  withCurrentVersion,
} from './supports';
import { partChoices, specChoices } from '../library/available';
import { effectivePlate, supportSpecOf } from './mainMaterial';
import { hasSpherePanel } from './sphere';
import { SphereSupportsPanel } from './SphereSupportsPanel';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `supports:${c.rowId}:${c.columnId}` : undefined;

const NO_ELEMENTS: readonly Element[] = [];

export function SupportsTab({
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
  const orientation = body.kind === 'vessel' || body.kind === 'exchanger' ? body.orientation : undefined;
  const rows = equipment.supports;

  const parts = useMemo<readonly Part[]>(
    () => partChoices(env, doc.scoped.parts, doc.scoped.packs),
    [env, doc.scoped.parts, doc.scoped.packs],
  );
  const lines = useMemo(() => supportLines(result?.lines ?? []), [result]);
  const kernel = useMemo(() => supportDiagnostics(result?.diagnostics ?? [], rows), [result, rows]);
  const plateSpecs = useMemo(
    () => specChoices(env, doc.scoped.specs).filter((s) => s.form === 'plate'),
    [env, doc.scoped.specs],
  );
  const plateId = effectivePlate(equipment, doc.settings.formDefaults);
  const formDefaultName = plateSpecs.find((s) => s.id === plateId)?.name ?? plateId;
  const materialSpecId = supportSpecOf(equipment, plateSpecs, doc.settings.formDefaults);
  const columns = useMemo(
    () =>
      supportColumns({
        unitSystem: doc.unitSystem,
        rounding: doc.settings.rounding,
        parts,
        elements,
        plateSpecs,
        formDefaultName,
        lines,
        kernel,
      }),
    [doc.unitSystem, doc.settings.rounding, parts, elements, plateSpecs, formDefaultName, lines, kernel],
  );

  const outdated = useMemo(() => outdatedSupports(rows, parts), [rows, parts]);
  const notice = (
    <div
      role="status"
      className={styles.followed}
      hidden={outdated.length === 0}
      data-testid="outdated-supports"
    >
      {outdated.length > 0 && (
        <>
          <span>
            {tf('supports.outdated', { list: [...new Set(outdated.map((o) => o.part.name))].join(', ') })}
          </span>
          <button
            type="button"
            className={styles.followedUndo}
            onClick={() => {
              const current = new Map(outdated.map((o) => [o.item.id, withCurrentVersion(o.item, o.part)]));
              edit(equipment.id, (e) => ({ ...e, supports: e.supports.map((s) => current.get(s.id) ?? s) }));
            }}
          >
            {t('supports.outdatedKeep')}
          </button>
        </>
      )}
    </div>
  );
  const table = (
    <EditableTable<SupportItem>
      label={t('supports.label')}
      columns={columns}
      rows={rows}
      getRowId={(r) => r.id}
      onChange={(next, change) => edit(equipment.id, (e) => ({ ...e, supports: next }), changeKey(change))}
      // Without the built-in parts (still loading) a new row would carry no part; the table waits for them.
      {...(parts.length > 0 && {
        createRow: () =>
          newSupport(newId(), defaultSupportPart(parts, orientation), undefined, materialSpecId),
      })}
      duplicateRow={(r) => ({ ...r, id: newId() })}
      emptyHint={t('supports.empty')}
      highlightRowId={hovered}
      onRowHover={setHovered}
    />
  );
  // A storage sphere's columns and bracing are body fields (ADR-0083), edited above the support parts.
  if (!hasSpherePanel(equipment))
    return (
      <>
        {notice}
        {table}
      </>
    );
  return (
    <>
      <SphereSupportsPanel doc={doc} equipment={equipment} result={result} />
      {notice}
      {table}
    </>
  );
}
