// Centre pane (PRD §22): equipment header, section tabs, the section's table, a status strip and — at
// ≤1366 px, where the live panel is a drawer — the five totals. The tables arrive with M3 items 3–5.
import { MATURITIES, type Equipment, type Maturity } from '@oet/tonnage-core';
import { Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../app/i18n';
import { InternalsTab } from '../builders/InternalsTab';
import { PlatformsTab } from '../builders/PlatformsTab';
import { BodyTab } from '../builders/BodyTab';
import { InsulationTab } from '../builders/InsulationTab';
import { NozzlesTab } from '../builders/NozzlesTab';
import { SettingsTab } from '../builders/SettingsTab';
import { AttachmentsTab } from '../builders/AttachmentsTab';
import { SupportsTab } from '../builders/SupportsTab';
import { PipingTab } from '../builders/PipingTab';
import { equipmentResult, useEvaluationStore } from '../store/evaluation';
import { useUiStore } from '../store/ui';
import { ExchangerTab } from '../builders/ExchangerTab';
import { TankTab } from '../builders/TankTab';
import { CustomTab } from '../builders/CustomTab';
import {
  selectDoc,
  selectEquipment,
  tabRows,
  tabsFor,
  useProjectStore,
  type EditorTab,
} from '../store/project';
import { plural } from '../components/table/text';
import { ChecksContext } from '../store/checks';
import { ChecksStrip } from './ChecksStrip';
import { formatSummaryMass } from './format';
import { IconButton } from './IconButton';
import { RevisionsButton } from '../revisions/RevisionsButton';
import { SaveTemplateButton } from '../templates/user/SaveTemplateButton';
import { SampleNote } from '../sample/SampleNote';
import { WEIGHT_KINDS } from './weights';
import styles from './EquipmentEditor.module.css';

/** A text field whose draft is local; valid values are committed as one coalesced undo step per field. */
function Field({
  label,
  value,
  validate,
  commit,
  inputMode,
  size,
  variant,
}: {
  label: string;
  value: string;
  /** Returns an error message, or undefined when `text` can be committed. */
  validate: (text: string) => string | undefined;
  commit: (text: string) => void;
  inputMode?: 'numeric' | 'text';
  size: 's' | 'm' | 'l';
  /** `tag` is the 19 px mono semibold tag of the title block. */
  variant?: 'tag';
}) {
  const [draft, setDraft] = useState(value);
  // Follow the store (undo/redo, another equipment): adjust state during render, not in an effect.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  const error = validate(draft);
  const errorId = useId();
  return (
    <label className={styles.cell} data-size={size}>
      <span className={`label ${styles.fieldLabel}`}>{label}</span>
      <input
        className={styles.input}
        data-variant={variant}
        value={draft}
        inputMode={inputMode}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          if (validate(e.target.value) === undefined) commit(e.target.value);
        }}
        onBlur={() => setDraft(value)}
      />
      {error && (
        <span id={errorId} className={styles.fieldError} role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

/** The equipment's title block: a ruled, 1.5 px ink-outlined strip of labelled cells (UI-DESIGN §3). */
function EquipmentHeader({ equipment }: { equipment: Equipment }) {
  const update = useProjectStore((s) => s.updateEquipment);
  const remove = useProjectStore((s) => s.removeEquipment);
  const id = equipment.id;
  return (
    <section className={styles.titleBlock} aria-label={t('equipment.titleBlock')} data-ui="title-block">
      <Field
        label={t('equipment.tag')}
        value={equipment.tag}
        size="m"
        variant="tag"
        validate={(v) => (v.trim() === '' ? t('equipment.tagRequired') : undefined)}
        commit={(v) => update(id, { tag: v.trim() }, 'tag')}
      />
      <Field
        label={t('equipment.service')}
        value={equipment.service ?? ''}
        size="l"
        validate={() => undefined}
        commit={(v) => {
          const service = v.trim();
          if (service === '') {
            const { service: _drop, ...rest } = equipment;
            useProjectStore
              .getState()
              .edit(
                (doc) => ({ ...doc, equipment: doc.equipment.map((e) => (e.id === id ? rest : e)) }),
                `equipment:${id}:service`,
              );
          } else update(id, { service }, 'service');
        }}
      />
      <Field
        label={t('equipment.qty')}
        value={String(equipment.qty)}
        size="s"
        inputMode="numeric"
        validate={(v) => (/^\s*[1-9]\d*\s*$/.test(v) ? undefined : t('equipment.qtyInvalid'))}
        commit={(v) => update(id, { qty: Number(v) }, 'qty')}
      />
      <label className={styles.cell} data-size="m">
        <span className={`label ${styles.fieldLabel}`}>{t('equipment.maturity')}</span>
        {/* Outlined tag with a diamond; the colour is the maturity's token, the select stays a native control. */}
        <span className={styles.maturity} data-maturity={equipment.maturity}>
          <select
            className={styles.maturitySelect}
            data-maturity={equipment.maturity}
            value={equipment.maturity}
            onChange={(e) => update(id, { maturity: e.target.value as Maturity })}
          >
            {MATURITIES.map((m) => (
              <option key={m} value={m}>
                {t(`maturity.${m}`)}
              </option>
            ))}
          </select>
        </span>
      </label>
      <div className={`${styles.cell} ${styles.readonly}`} data-size="m">
        <span className={`label ${styles.fieldLabel}`}>{t('equipment.rev')}</span>
        <div className={styles.cellRow}>
          <span className={`mono ${styles.readonlyValue}`}>{equipment.workingRev}</span>
          <RevisionsButton equipmentId={id} />
        </div>
      </div>
      <div className={`${styles.cell} ${styles.readonly}`} data-size="m" data-grow="true">
        <span className={`label ${styles.fieldLabel}`}>{t('equipment.type')}</span>
        <span className={styles.readonlyValue} title={t(`type.${equipment.type}`)}>
          {t(`type.${equipment.type}`)}
        </span>
      </div>
      <div className={`${styles.cell} ${styles.actions}`}>
        <SaveTemplateButton equipment={equipment} />
        <IconButton label={t('equipment.remove', { tag: equipment.tag })} onClick={() => remove(id)}>
          <Trash2 />
        </IconButton>
      </div>
    </section>
  );
}

function Tabs({
  equipment,
  tabs,
  active,
  onSelect,
}: {
  equipment: Equipment;
  tabs: readonly EditorTab[];
  active: EditorTab;
  onSelect: (tab: EditorTab) => void;
}) {
  const refs = useRef<Partial<Record<EditorTab, HTMLButtonElement | null>>>({});
  const listRef = useRef<HTMLDivElement>(null);
  // Between about 1500 and 1700 px the tabs of an exchanger do not all fit; the row scrolls and a fade on the cut
  // edge says so (`data-more` is read by the style sheet, so no style is branched on here).
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const update = () => {
      const end = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
      const start = el.scrollLeft > 1;
      el.dataset['more'] = end && start ? 'both' : end ? 'end' : start ? 'start' : 'none';
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
    };
  }, [tabs]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.indexOf(active);
    const n = tabs.length;
    const next =
      e.key === 'ArrowRight'
        ? tabs[(i + 1) % n]
        : e.key === 'ArrowLeft'
          ? tabs[(i - 1 + n) % n]
          : e.key === 'Home'
            ? tabs[0]
            : e.key === 'End'
              ? tabs[n - 1]
              : undefined;
    if (!next) return;
    e.preventDefault();
    onSelect(next);
    refs.current[next]?.focus();
  };
  return (
    <div
      ref={listRef}
      className={styles.tabs}
      role="tablist"
      aria-label={t('tab.list')}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab, i) => {
        const rows = tabRows(equipment, tab);
        return (
          <button
            key={tab}
            ref={(el) => {
              refs.current[tab] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${tab}`}
            aria-controls={`tabpanel-${tab}`}
            aria-selected={tab === active}
            aria-label={t(`tab.${tab}`)}
            data-no={String(i + 1).padStart(2, '0')}
            data-rows={rows || undefined}
            title={rows ? plural(rows, 'table.rowCount.one', 'table.rowCount.other') : undefined}
            tabIndex={tab === active ? 0 : -1}
            className={styles.tab}
            onClick={() => onSelect(tab)}
          >
            {t(`tab.${tab}`)}
          </button>
        );
      })}
    </div>
  );
}

function Empty({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
  return (
    <div className={styles.body}>
      <div className={styles.empty}>
        <h1 className={styles.emptyTitle}>{title}</h1>
        <p className={styles.emptyHint}>{hint}</p>
        {action && <div className={styles.emptyAction}>{action}</div>}
      </div>
    </div>
  );
}

export function EquipmentEditor({ className }: { className?: string | undefined }) {
  const doc = useProjectStore(selectDoc);
  const equipment = useProjectStore(selectEquipment);
  const storedTab = useProjectStore((s) => s.activeTab);
  const tabs = tabsFor(equipment);
  // The Exchanger and Tank tabs exist only for their equipment; another equipment falls back to its first tab.
  const activeTab: EditorTab = tabs.includes(storedTab) ? storedTab : (tabs[0] ?? 'elements');
  const setActiveTab = useProjectStore((s) => s.setActiveTab);
  const openQuickStart = useUiStore((s) => s.openQuickStart);
  const result = useEvaluationStore((s) => (s.evaluated === doc ? s.result : null));
  const eqResult = equipment ? equipmentResult(result, equipment.id) : null;
  const checksScope = useMemo(
    () => (equipment ? { equipment, tab: activeTab } : null),
    [equipment, activeTab],
  );

  return (
    <main className={`${styles.editor} ${className ?? ''}`} aria-label={t('editor.title')}>
      {doc && !equipment && (
        <Empty
          title={t('editor.noEquipmentTitle')}
          hint={t('editor.noEquipmentHint')}
          action={
            <button type="button" className={styles.secondary} onClick={() => openQuickStart()}>
              {t('tree.addEquipment')}
            </button>
          }
        />
      )}
      {doc && equipment && (
        <>
          <EquipmentHeader key={equipment.id} equipment={equipment} />
          <Tabs equipment={equipment} tabs={tabs} active={activeTab} onSelect={setActiveTab} />
          <div
            className={styles.panel}
            role="tabpanel"
            id={`tabpanel-${activeTab}`}
            aria-labelledby={`tab-${activeTab}`}
          >
            <ChecksContext.Provider value={checksScope}>
              <SampleNote projectName={doc.name} tag={equipment.tag} tab={activeTab} />
              {activeTab === 'elements' ? (
                <BodyTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'exchanger' ? (
                <ExchangerTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'custom' ? (
                <CustomTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'tank' ? (
                <TankTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'internals' ? (
                <InternalsTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'platforms' ? (
                <PlatformsTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'nozzles' ? (
                <NozzlesTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'supports' ? (
                <SupportsTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'piping' ? (
                <PipingTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'insulation' ? (
                <InsulationTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'attachments' ? (
                <AttachmentsTab doc={doc} equipment={equipment} result={eqResult} />
              ) : activeTab === 'settings' ? (
                <SettingsTab doc={doc} equipment={equipment} />
              ) : (
                <p className={styles.tabHint}>{t(`tabHint.${activeTab}`)}</p>
              )}
            </ChecksContext.Provider>
          </div>
        </>
      )}
      <div className={styles.status} data-ui="status">
        {equipment && eqResult ? (
          <ChecksStrip
            key={equipment.id}
            equipment={equipment}
            result={eqResult}
            activeTab={activeTab}
            onOpen={setActiveTab}
          />
        ) : (
          <span role="status">{equipment ? t('live.loadingDatasets') : t('editor.status')}</span>
        )}
        {equipment && (
          <span className={`mono ${styles.sheetNo}`}>
            {t('editor.sheet', {
              n: String(tabs.indexOf(activeTab) + 1).padStart(2, '0'),
              total: String(tabs.length).padStart(2, '0'),
            })}
          </span>
        )}
      </div>
      {/* At ≤1366 px the live panel is a drawer, so the five totals stay on screen here (PRD §22). */}
      <dl className={styles.totals} data-testid="totals-strip">
        {WEIGHT_KINDS.map((w) => {
          const m = formatSummaryMass(
            eqResult?.weights[w.id]?.total,
            doc?.unitSystem ?? 'metric',
            doc?.settings.rounding,
          );
          return (
            <div key={w.id} className={styles.total}>
              <dt>{t(w.label)}</dt>
              <dd
                className="num"
                data-live={eqResult ? 'true' : undefined}
                title={eqResult ? undefined : t('live.notComputed')}
              >
                {m.text}
                {eqResult && <span className={styles.totalUnit}> {m.unit}</span>}
              </dd>
            </div>
          );
        })}
      </dl>
    </main>
  );
}
