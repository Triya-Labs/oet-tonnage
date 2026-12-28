// Supports tab (PRD §8.5, ADR-0033, ADR-0122): one row per support (skirt base, saddles, legs, brackets …) in the shared
// EditableTable, and under it the size sheet of the row the user is on. Sizes follow the vessel and the load; the sheet
// types over single ones. The kernel expands the parts and supplies the weights.
import type { Element, Equipment, EquipmentResult, Part, ProjectDoc, SupportItem } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './ElementsTab.module.css';
import sheetStyles from '../supports/SupportSheet.module.css';
import { SupportSheet } from '../supports/SupportSheet';
import { PartsBar } from '../customparts/PartsBar';
import {
  asSkirtBase,
  defaultSupportPart,
  newSupport,
  outdatedSupports,
  partOf,
  supportColumns,
  supportDiagnostics,
  supportLines,
  withCurrentVersion,
} from './supports';
import { partChoices, specChoices, tablesInUse } from '../library/available';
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
  const openDataBook = useUiStore((s) => s.openDataBook);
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
    () => specChoices(env, doc.scoped).filter((s) => s.form === 'plate'),
    [env, doc.scoped],
  );
  const plateId = effectivePlate(equipment, doc.settings.formDefaults);
  const formDefaultName = plateSpecs.find((s) => s.id === plateId)?.name ?? plateId;
  const materialSpecId = supportSpecOf(equipment, plateSpecs, doc.settings.formDefaults);
  const chosen = useUiStore((s) => s.chosenRowId);
  const setChosen = useUiStore((s) => s.setChosenRowId);
  const inUse = useMemo(() => new Set(rows.map((r) => r.part.partId)), [rows]);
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
        inUse,
      }),
    [
      doc.unitSystem,
      doc.settings.rounding,
      parts,
      elements,
      plateSpecs,
      formDefaultName,
      lines,
      kernel,
      inUse,
    ],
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
      onRowFocus={setChosen}
    />
  );
  // The size sheet shows the row the user is on, the first one until then.
  const at = Math.max(
    0,
    rows.findIndex((r) => r.id === chosen),
  );
  const item = rows[at];
  const part = item && partOf(item, parts);
  const skirtBase = parts.filter((p) => p.id === 'builtin.skirt-base').at(-1);
  const replace = (next: SupportItem, key: string) =>
    edit(
      equipment.id,
      (e) => ({ ...e, supports: e.supports.map((s) => (s.id === next.id ? next : s)) }),
      `supports:${next.id}:${key}`,
    );
  const sheet = item && part && (
    <SupportSheet
      key={`${item.id}:${part.id}`}
      part={part}
      instance={item.part}
      use={result?.parts?.find((p) => p.lineId === `${item.id}:part`)}
      lines={lines.get(item.id) ?? []}
      units={doc.unitSystem}
      rounding={doc.settings.rounding}
      datasets={tablesInUse(env, doc.scoped.datasetOverrides)}
      place={rows.length > 1 ? { n: at + 1, total: rows.length } : undefined}
      onChange={(next, key) => replace({ ...item, part: next }, `size:${key}`)}
      onOpenTable={openDataBook}
      onReplace={skirtBase && (() => replace(asSkirtBase(item, skirtBase), 'part'))}
    />
  );
  const bar = <PartsBar doc={doc} equipment={equipment} section="supports" />;
  // With a sheet under it the table takes only the height of its rows.
  const list = sheet ? <div className={sheetStyles.tableBox}>{table}</div> : table;
  // A storage sphere's columns and bracing are body fields (ADR-0083), edited above the support parts.
  if (!hasSpherePanel(equipment))
    return (
      <>
        {bar}
        {notice}
        {list}
        {sheet}
      </>
    );
  return (
    <>
      <SphereSupportsPanel doc={doc} equipment={equipment} result={result} />
      {bar}
      {notice}
      {list}
      {sheet}
    </>
  );
}
