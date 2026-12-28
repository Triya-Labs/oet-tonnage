// "Add an item" (M9 step 5, ADR-0137): all 81 attachments and internals, sorted by where they sit, for one kind of
// equipment. The usual ones say whether they are included, not needed or still open. Rules are the kernel's (KERNEL §21).
import {
  CATALOGUE,
  CATALOGUE_GROUPS,
  CATALOGUE_KINDS,
  catalogueKind,
  hasCatalogueItem,
  usualItems,
  type CatalogueEntry,
  type CatalogueItem,
  type CatalogueKind,
  type Equipment,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { t, type StringKey } from '../app/i18n';
import { supportSpecOf } from '../builders/mainMaterial';
import { tf } from '../components/table/text';
import sheet from '../customparts/CustomPart.module.css';
import { partChoices, specChoices, tablesInUse } from '../library/available';
import { presetKeys } from '../builders/internals';
import { useEvaluationStore } from '../store/evaluation';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './Catalogue.module.css';
import { rowOf, tabOf, withItemAdded, withMark, type Placed } from './project';

const nameOf = (item: CatalogueItem): string => t(`catalogue.item.${item.key}`);

export default function CatalogueDialog() {
  const doc = useProjectStore(selectDoc);
  const selectedId = useProjectStore((s) => s.selectedEquipmentId);
  const equipment = doc?.equipment.find((e) => e.id === selectedId);
  const close = useUiStore((s) => s.closeCatalogue);
  useEffect(() => {
    if (!equipment) close();
  }, [equipment, close]);
  return doc && equipment ? <Catalogue doc={doc} equipment={equipment} close={close} /> : null;
}

function Catalogue({ doc, equipment, close }: { doc: ProjectDoc; equipment: Equipment; close: () => void }) {
  const env = useEvaluationStore((s) => s.env);
  const edit = useProjectStore((s) => s.edit);
  const setActiveTab = useProjectStore((s) => s.setActiveTab);
  const setChosenRowId = useUiStore((s) => s.setChosenRowId);
  const own = catalogueKind(equipment);
  const [kind, setKind] = useState<CatalogueKind>(own ?? 'vessel');
  const [find, setFind] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(useUiStore.getState().catalogue?.onlyOpen ?? false);
  const [pickedKey, setPickedKey] = useState<string>();
  const [added, setAdded] = useState<{ key: string; name: string; placed: Placed }>();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
    return () => {
      if (typeof d.close === 'function' && d.open) d.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const parts = useMemo(
    () => partChoices(env, doc.scoped.parts, doc.scoped.packs),
    [env, doc.scoped.parts, doc.scoped.packs],
  );
  const usual = useMemo(() => usualItems(equipment), [equipment]);
  const stateOf = new Map(usual.map((u) => [u.item.key, u]));
  const open = usual.filter((u) => u.state === 'open').length;
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = CATALOGUE.filter(
    (item) =>
      item.kinds.includes(kind) &&
      (!onlyOpen || stateOf.get(item.key)?.state === 'open' || item.key === pickedKey) &&
      words.every((w) => nameOf(item).toLowerCase().includes(w)),
  );
  const picked = CATALOGUE.find((i) => i.key === pickedKey);
  const { tag } = equipment;

  const show = (placed: Placed) => {
    setActiveTab(placed.tab);
    if (placed.rowId) setChosenRowId(placed.rowId);
    close();
  };
  const add = (item: CatalogueItem, entry: CatalogueEntry, name: string) => {
    const datasets = tablesInUse(env, doc.scoped.datasetOverrides);
    const plates = specChoices(env, doc.scoped).filter((s) => s.form === 'plate');
    const next = withItemAdded(doc, equipment.id, item, entry, {
      rowId: newId(),
      parts,
      presets: {
        trays: presetKeys(datasets, 'preset.trays'),
        packing: presetKeys(datasets, 'preset.packing'),
        demister: presetKeys(datasets, 'preset.demister'),
      },
      supportSpecId: supportSpecOf(equipment, plates, doc.settings.formDefaults),
    });
    if (!next) return;
    if (next.doc !== doc) {
      edit(() => next.doc);
      setAdded({ key: item.key, name, placed: next.placed });
    } else show(next.placed);
  };

  return (
    <dialog
      ref={ref}
      className={`${sheet.sheet} ${styles.dialog}`}
      aria-labelledby={`${id}-title`}
      data-testid="catalogue"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header className={styles.head}>
        <h2 id={`${id}-title`} className={styles.title}>
          {tf('catalogue.title', { tag })}
        </h2>
        <button type="button" className={styles.button} onClick={close}>
          {t('catalogue.close')}
        </button>
      </header>
      <div className={styles.body}>
        <div className={styles.list}>
          {own && usual.length > 0 && (
            <p className={styles.summary} data-testid="catalogue-summary">
              {tf(open > 0 ? 'catalogue.summary' : 'catalogue.summaryDone', {
                open,
                total: usual.length,
                kind: t(`catalogue.kind.${own}`).toLowerCase(),
              })}
              {open > 0 && ` ${t('catalogue.summaryNote')}`}
            </p>
          )}
          <div className={styles.filters}>
            <div role="group" aria-label={t('catalogue.kinds')} className={styles.kinds}>
              {CATALOGUE_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={styles.kind}
                  aria-pressed={k === kind}
                  onClick={() => setKind(k)}
                >
                  {t(`catalogue.kind.${k}`)}
                </button>
              ))}
            </div>
            <label className={styles.find}>
              <span className="visually-hidden">{t('catalogue.find')}</span>
              <input
                type="search"
                value={find}
                placeholder={`${t('catalogue.find')}: ${t('catalogue.findHint')}`}
                onChange={(e) => setFind(e.target.value)}
              />
            </label>
            {usual.length > 0 && (
              <label className={styles.check}>
                <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
                {t('catalogue.onlyOpen')}
              </label>
            )}
          </div>
          {shown.length === 0 && (
            <p>{t(onlyOpen && words.length === 0 ? 'catalogue.noneOpen' : 'catalogue.none')}</p>
          )}
          {CATALOGUE_GROUPS.map((g) => {
            const items = shown.filter((i) => i.group === g);
            if (items.length === 0) return null;
            return (
              <section key={g} aria-labelledby={`${id}-${g}`}>
                <h3 id={`${id}-${g}`} className={styles.group}>
                  {t(`catalogue.group.${g}`)}
                </h3>
                <ul className={styles.tiles}>
                  {items.map((item) => {
                    const state =
                      stateOf.get(item.key)?.state ??
                      (hasCatalogueItem(equipment, item) ? 'included' : undefined);
                    return (
                      <li key={item.key}>
                        <button
                          type="button"
                          className={styles.tile}
                          aria-pressed={item.key === pickedKey}
                          data-state={state}
                          onClick={() => setPickedKey(item.key)}
                        >
                          <span>{nameOf(item)}</span>
                          {state && <span className={styles.state}>{t(`catalogue.state.${state}`)}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
        <aside className={styles.side} aria-label={t('catalogue.selected')} aria-live="polite">
          {!picked ? (
            <p className={styles.quiet}>{t('catalogue.pick')}</p>
          ) : (
            <Picked
              key={picked.key}
              item={picked}
              equipment={equipment}
              partName={(partId) => parts.filter((p) => p.id === `builtin.${partId}`).at(-1)?.name}
              mark={stateOf.get(picked.key)?.marked ? equipment.itemMarks?.[picked.key] : undefined}
              usual={stateOf.has(picked.key)}
              added={added?.key === picked.key ? added : undefined}
              onAdd={(entry, name) => add(picked, entry, name)}
              onShow={show}
              onMark={(m) => edit((d) => withMark(d, equipment.id, picked.key, m))}
            />
          )}
        </aside>
      </div>
    </dialog>
  );
}

function Picked({
  item,
  equipment,
  partName,
  mark,
  usual,
  added,
  onAdd,
  onShow,
  onMark,
}: {
  item: CatalogueItem;
  equipment: Equipment;
  partName: (id: string) => string | undefined;
  mark: 'not-needed' | 'included' | undefined;
  usual: boolean;
  added: { name: string; placed: Placed } | undefined;
  onAdd: (entry: CatalogueEntry, name: string) => void;
  onShow: (placed: Placed) => void;
  onMark: (mark: 'not-needed' | 'included' | undefined) => void;
}) {
  const { tag } = equipment;
  const included = hasCatalogueItem(equipment, item);
  const at = added?.placed ?? rowOf(equipment, item);
  const tabName = (entry: CatalogueEntry) => t(`tab.${tabOf(equipment, entry)}`);
  const how = (entry: CatalogueEntry) => {
    const key = entry.to === 'internal' ? entry.kind : entry.to;
    return tf(`catalogue.how.${key}` as StringKey, { tab: tabName(entry) });
  };
  const several = item.entries.filter((x) => x.to === 'part').length > 1;
  return (
    <>
      <h3 className={styles.name}>{nameOf(item)}</h3>
      {[...new Set(item.entries.map(how))].map((line) => (
        <p key={line} className={styles.quiet}>
          {line}
        </p>
      ))}
      {added ? (
        <p role="status">{tf('catalogue.added', { name: added.name, tag })}</p>
      ) : (
        included && at && <p>{tf('catalogue.onIt', { tag })}</p>
      )}
      <div className={styles.actions}>
        {(added || included) && at?.rowId && (
          <button type="button" className={styles.button} onClick={() => onShow(at)}>
            {t('catalogue.sizes')}
          </button>
        )}
        {item.entries.map((entry) => {
          // Two parts in one item, such as a davit or a hinge, are told apart by their own names.
          const name = (several && entry.to === 'part' && partName(entry.part)) || nameOf(item);
          return entry.to === 'tab' ? (
            <button key="tab" type="button" className={styles.button} onClick={() => onAdd(entry, name)}>
              {tf('catalogue.goTo', { tab: tabName(entry) })}
            </button>
          ) : (
            <button
              key={entry.to === 'part' ? entry.part : entry.to}
              type="button"
              className={styles.primary}
              onClick={() => onAdd(entry, name)}
            >
              {tf('catalogue.add', { name: name.split(':')[0]!.toLowerCase() })}
            </button>
          );
        })}
      </div>
      {usual && !included && (
        <div className={styles.marks}>
          {mark ? (
            <>
              <p>{t(`catalogue.said.${mark}`)}</p>
              <button type="button" className={styles.button} onClick={() => onMark(undefined)}>
                {t('catalogue.askAgain')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className={styles.button} onClick={() => onMark('not-needed')}>
                {tf('catalogue.notNeeded', { tag })}
              </button>
              <button
                type="button"
                className={styles.button}
                title={t('catalogue.otherWayHelp')}
                onClick={() => onMark('included')}
              >
                {t('catalogue.otherWay')}
              </button>
              <p className={styles.quiet}>{t('catalogue.otherWayHelp')}</p>
            </>
          )}
        </div>
      )}
    </>
  );
}
