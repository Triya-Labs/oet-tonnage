// The equipment list (M9 step 6, ADR-0140): the first page of a project. Every item with its size, conditions,
// thickness, weights and what is still to check, filled by typing or by pasting a list from Excel. The rows are the
// shared EditableTable; every action is one edit of the project. Weights and thicknesses are the kernel's.
import type { Equipment } from '@oet/tonnage-core';
import { ClipboardPaste, Plus } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { t, type StringKey } from '../app/i18n';
import { quickStartDefaultsFromEnv } from '../builders/quickstart';
import { EditableTable, type TableChange } from '../components/table';
import { dataLines, type PasteMapping, type PasteProblem } from '../components/table/paste';
import { tf } from '../components/table/text';
import { specChoices } from '../library/available';
import { Dialog } from '../package/Dialog';
import dialogStyles from '../package/Dialog.module.css';
import { useChecksStore } from '../store/checks';
import { nextTag } from '../store/defaults';
import { equipmentResult, useEvaluationStore } from '../store/evaluation';
import { contextFor } from '../store/preliminary';
import { newId, selectDoc, tabsFor, useProjectStore } from '../store/project';
import { useUiStore, type PressureUnit } from '../store/ui';
import { formatSummaryMass } from '../workbench/format';
import { WEIGHT_KINDS } from '../workbench/weights';
import { listChecks } from './checks';
import { listColumns, type ListView } from './columns';
import styles from './EquipmentList.module.css';
import { applyRow, copyEquipment, isUnsized, type ListContext, type ListRow } from './model';
import { joinUnitRow, PRESSURE_UNITS, pressureUnitIn } from './read';

const VIEWS: readonly { id: ListView; label: StringKey }[] = [
  { id: 'sizes', label: 'list.view.sizes' },
  { id: 'weights', label: 'list.view.weights' },
];

/** The row of an equipment; the same object while the equipment stays, so unchanged rows are not drawn again. */
const rowsByEquipment = new WeakMap<Equipment, ListRow>();
function rowOf(e: Equipment): ListRow {
  const known = rowsByEquipment.get(e);
  if (known) return known;
  const row = { id: e.id, equipment: e, edits: {} };
  rowsByEquipment.set(e, row);
  return row;
}

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `list:${c.rowId}:${c.columnId}` : undefined;

const TABLE = 'equipment-list';

export default function EquipmentList({ className }: { className?: string | undefined }) {
  const doc = useProjectStore(selectDoc);
  const env = useEvaluationStore((s) => s.env);
  const result = useEvaluationStore((s) => (s.evaluated === doc ? s.result : null));
  const edit = useProjectStore((s) => s.edit);
  const select = useProjectStore((s) => s.selectEquipment);
  const setActiveTab = useProjectStore((s) => s.setActiveTab);
  const openQuickStart = useUiStore((s) => s.openQuickStart);
  const setListOpen = useUiStore((s) => s.setListOpen);
  const chosenUnit = useUiStore((s) => s.pressureUnit);
  const setPressureUnit = useUiStore((s) => s.setPressureUnit);
  const tables = useChecksStore((s) => s.tables);
  const reportPaste = useChecksStore((s) => s.reportPaste);
  const settle = useChecksStore((s) => s.settle);
  const [view, setView] = useState<ListView>('sizes');
  const [pasting, setPasting] = useState(false);
  const pasteRef = useRef<((text: string) => void) | null>(null);
  /** The first row of the block being pasted, for the unit in its headings. */
  const headings = useRef<readonly string[]>([]);
  const titleId = useId();
  const pressureUnit = chosenUnit ?? (doc?.unitSystem === 'imperial' ? 'psi' : 'bar');

  const ctx = useMemo<ListContext | null>(() => {
    if (!doc || !env) return null;
    const defaults = quickStartDefaultsFromEnv(env, doc.scoped);
    return {
      doc,
      evaluation: contextFor(doc, env),
      specs: specChoices(env, doc.scoped),
      newId,
      partVersion: defaults.partVersion,
    };
  }, [doc, env]);

  const columns = useMemo(() => {
    if (!ctx) return null;
    const known = new Map<string, readonly string[]>();
    const all = Object.values(tables);
    return listColumns({
      ...ctx,
      pressureUnit,
      resultOf: (e) => equipmentResult(result, e.id),
      checksOf: (e) => {
        const seen = known.get(e.id);
        if (seen) return seen;
        const next = listChecks(e, equipmentResult(result, e.id), all);
        known.set(e.id, next);
        return next;
      },
      open: (row) => {
        select(row.id);
        if (row.equipment) setActiveTab(tabsFor(row.equipment)[0]!);
        setListOpen(false);
      },
    });
  }, [ctx, pressureUnit, result, tables, select, setActiveTab, setListOpen]);

  const rows = useMemo(() => doc?.equipment.map(rowOf) ?? [], [doc?.equipment]);

  if (!doc || !ctx || !columns)
    return <main className={`${styles.page} ${className ?? ''}`} aria-label={t('list.title')} />;

  const onChange = (next: ListRow[], change: TableChange) => {
    if (change.type === 'edit') settle(change.rowId, change.rowId, change.columnId);
    edit((d) => {
      const context = { ...ctx, doc: d };
      const tags = next.map((r) => r.edits.tag ?? r.equipment?.tag ?? '');
      return {
        ...d,
        equipment: next.map((row, i) => {
          if (tags[i] !== '') return applyRow(row, context);
          tags[i] = nextTag(tags);
          return applyRow({ ...row, edits: { ...row.edits, tag: tags[i] } }, context);
        }),
      };
    }, changeKey(change));
    // The tree and the item pages stand on an item that exists.
    const { selectedEquipmentId } = useProjectStore.getState();
    if (!next.some((r) => r.id === selectedEquipmentId)) select(next[0]?.id ?? null);
  };

  /** What was not understood stands in the list of checks of its item until the cell is typed. */
  const onPasted = (rowIds: readonly string[], mapping: PasteMapping, problems: readonly PasteProblem[]) => {
    const now = selectDoc(useProjectStore.getState());
    // The list then shows pressures in the unit they came in, so the two can be compared at a glance.
    const pressureAt = mapping.targets.indexOf('pressure');
    const unit = pressureAt >= 0 ? pressureUnitIn(headings.current[pressureAt])?.unit : undefined;
    if (unit && unit !== 'kpa') setPressureUnit(unit);
    const written = mapping.targets.filter((id): id is string => id !== null);
    for (const rowId of rowIds) {
      const equipment = now?.equipment.find((e) => e.id === rowId);
      if (!equipment) continue;
      reportPaste(
        { equipment, tab: tabsFor(equipment)[0]! },
        TABLE,
        written.map((columnId) => ({ rowId, columnId })),
        problems
          .filter((p) => p.rowId === rowId)
          .map((p) => ({
            rowId,
            columnId: p.columnId,
            column: columns.paste.find((c) => c.id === p.columnId)?.header ?? p.columnId,
            text: p.text,
          })),
      );
    }
  };

  const total = formatSummaryMass(result?.totals.fabrication.total, doc.unitSystem, doc.settings.rounding);
  const items = doc.equipment.reduce((n, e) => n + e.qty, 0);
  const mass = `${total.text} ${total.unit}`;
  const missing = doc.equipment.filter(
    (e) => result && (isUnsized(e) || !equipmentResult(result, e.id)?.weights.fabrication?.total),
  ).length;

  return (
    <main className={`${styles.page} ${className ?? ''}`} aria-labelledby={titleId}>
      <header className={styles.header}>
        <div className={styles.titles}>
          <h1 id={titleId} className={styles.title}>
            {t('list.title')}
          </h1>
          <p className={styles.project}>{doc.name}</p>
        </div>
        {doc.equipment.length > 0 && (
          <p className={styles.total} title={t('list.totalNote')} data-testid="list-total">
            <strong className="num">
              {items === 1 ? tf('list.total.one', { mass }) : tf('list.total.other', { mass, n: items })}
            </strong>
            <span>
              {missing === 0
                ? t('list.totalNote')
                : missing === 1
                  ? t('list.totalShort.one')
                  : tf('list.totalShort.other', { n: missing })}
            </span>
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => setPasting(true)}>
            <ClipboardPaste aria-hidden="true" />
            {t('list.paste')}
          </button>
          <button type="button" className={styles.primary} onClick={() => openQuickStart()}>
            <Plus aria-hidden="true" />
            {t('list.add')}
          </button>
        </div>
      </header>

      <div className={styles.bar}>
        <div className={styles.views} role="group" aria-label={t('list.view')}>
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {t(v.label)}
            </button>
          ))}
        </div>
        <label className={styles.unit}>
          {t('list.pressureIn')}
          <select value={pressureUnit} onChange={(e) => setPressureUnit(e.target.value as PressureUnit)}>
            {PRESSURE_UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`list.pressure.${u}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={styles.table}>
        <EditableTable<ListRow>
          label={t('list.table')}
          columns={columns[view]}
          pasteColumns={columns.paste}
          preparePaste={(grid) => {
            const joined = joinUnitRow(grid);
            headings.current = joined[0] ?? [];
            return joined;
          }}
          registerPaste={(paste) => {
            pasteRef.current = paste;
          }}
          onPasted={onPasted}
          rows={rows}
          getRowId={(r) => r.id}
          onChange={onChange}
          createRow={() => ({ id: newId(), equipment: undefined, edits: {} })}
          duplicateRow={(r) => {
            const e = r.equipment!;
            return rowOf(
              copyEquipment(
                e,
                doc.equipment.map((x) => x.tag),
                newId,
              ),
            );
          }}
          keepOrder
          emptyHint={t('list.empty')}
        />
      </div>
      {view === 'sizes' && doc.equipment.length > 0 && <p className={styles.legend}>{t('list.legend')}</p>}

      {view === 'weights' && result && doc.equipment.length > 0 && (
        <section className={styles.totals} aria-label={t('list.totals')}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t('list.totals')}</th>
                <th scope="col" data-num="">
                  {t('list.totals.items')}
                </th>
                {WEIGHT_KINDS.map((w) => (
                  <th key={w.id} scope="col" data-num="">
                    {t(w.label)} <span>{total.unit}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.subCategories.map((g) => (
                <tr key={g.subCategoryId}>
                  <th scope="row">{doc.subCategories.find((s) => s.id === g.subCategoryId)?.name ?? '—'}</th>
                  <td>
                    {doc.equipment
                      .filter((e) => e.subCategoryId === g.subCategoryId)
                      .reduce((n, e) => n + e.qty, 0)}
                  </td>
                  {WEIGHT_KINDS.map((w) => (
                    <td key={w.id}>
                      {formatSummaryMass(g.weights[w.id].total, doc.unitSystem, doc.settings.rounding).text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{t('list.totals.project')}</th>
                <td>{items}</td>
                {WEIGHT_KINDS.map((w) => (
                  <td key={w.id}>
                    {formatSummaryMass(result.totals[w.id].total, doc.unitSystem, doc.settings.rounding).text}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      {pasting && (
        <PasteBox
          onClose={() => setPasting(false)}
          onNext={(text) => {
            setPasting(false);
            // After the window has closed: the next one takes the focus from the page, not from this one.
            setTimeout(() => pasteRef.current?.(text));
          }}
        />
      )}
    </main>
  );
}

/** Where a list copied in Excel is put when the user does not paste into the table itself. */
function PasteBox({ onClose, onNext }: { onClose: () => void; onNext: (text: string) => void }) {
  const [text, setText] = useState('');
  const lines = dataLines(
    text.split(/\r?\n/).map((l) => [l]),
    false,
  ).length;
  return (
    <Dialog
      title={t('list.pasteTitle')}
      onClose={onClose}
      size="wide"
      footer={
        <>
          <button type="button" className={styles.secondary} onClick={onClose}>
            {t('list.pasteCancel')}
          </button>
          <button
            type="button"
            className={styles.primary}
            disabled={lines === 0}
            onClick={() => onNext(text)}
          >
            {t('list.pasteNext')}
          </button>
        </>
      }
    >
      <p>{t('list.pasteHelp')}</p>
      <label className={dialogStyles.field}>
        <span>{t('list.pasteBox')}</span>
        <textarea
          className={styles.pasteBox}
          value={text}
          rows={12}
          wrap="off"
          spellCheck={false}
          autoFocus
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p className={dialogStyles.hint}>{t('list.pasteColumns')}</p>
    </Dialog>
  );
}
