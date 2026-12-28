// Above the Internals, Attachments and Supports tables: build a part of one's own, or open one built before.
import type { Equipment, Part, ProjectDoc } from '@oet/tonnage-core';
import { useId } from 'react';
import { t } from '../app/i18n';
import { useLibraryStore } from '../store/library';
import { useUiStore } from '../store/ui';
import { spotsOn, type Section, type Spot } from './project';
import { useCustomPartStore } from './store';
import styles from './CustomPart.module.css';

export function PartsBar({
  doc,
  equipment,
  section,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  section: Section;
}) {
  const kept = useLibraryStore((s) => s.parts);
  const { build, show } = useCustomPartStore.getState();
  const openCatalogue = useUiStore((s) => s.openCatalogue);
  const id = useId();
  const own = doc.scoped.parts;
  const here = spotsOn(equipment, [...own, ...kept]);
  const used = new Set(here.map((h) => h.part.id));
  const inProject = own.filter((p) => !used.has(p.id));
  const newest = new Map(kept.map((p) => [p.id, p]));
  const elsewhere = [...newest.values()].filter((p) => !used.has(p.id) && !own.some((o) => o.id === p.id));
  const entries: { group: string; items: { key: string; part: Part; spot?: Spot }[] }[] = [
    {
      group: t('customPart.openUsed'),
      items: here.map((h) => ({ key: h.spot.rowId, part: h.part, spot: h.spot })),
    },
    { group: t('customPart.openProject'), items: inProject.map((part) => ({ key: `p:${part.id}`, part })) },
    { group: t('customPart.openAll'), items: elsewhere.map((part) => ({ key: `l:${part.id}`, part })) },
  ].filter((g) => g.items.length > 0);
  return (
    <div className={styles.bar}>
      <button
        type="button"
        className={styles.build}
        title={t('catalogue.openHelp')}
        onClick={() => openCatalogue()}
      >
        {t('catalogue.open')}
      </button>
      <button
        type="button"
        className={styles.build}
        title={t('customPart.buildHelp')}
        onClick={() => build(equipment.id, section)}
      >
        {t('customPart.build')}
      </button>
      {entries.length > 0 && (
        <>
          <label htmlFor={id} className="visually-hidden">
            {t('customPart.open')}
          </label>
          <select
            id={id}
            className={styles.select}
            value=""
            onChange={(e) => {
              const item = entries.flatMap((g) => g.items).find((x) => x.key === e.target.value);
              if (item) show(item.part, equipment.id, item.spot);
            }}
          >
            <option value="">{t('customPart.open')}</option>
            {entries.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.items.map((i) => (
                  <option key={i.key} value={i.key}>
                    {i.part.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </>
      )}
      <span className={styles.barHelp}>{t('customPart.buildHelp')}</span>
    </div>
  );
}
