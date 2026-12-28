// Where the part goes on this equipment: what it counts as, how many, at what level, fixed to what, of what material.
import type { Equipment, PartInstance, ProjectDoc } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { countedIn } from '../items/counted';
import { Placement } from '../items/Placement';
import { useSheet } from './context';
import type { Spot } from './project';
import { Choice } from './SizeBox';
import { useCustomPartStore } from './store';
import styles from './CustomPart.module.css';

const CATEGORIES = [
  'welded-internal',
  'welded-external',
  'tray',
  'packing',
  'support',
  'piping',
  'platform',
  'bolting',
  'lining',
  'insulation',
  'fireproofing',
  'pressure',
  'loose',
] as const;

export function UseSettings({
  doc,
  equipment,
  spot,
  instance,
  siteFitted,
  plate,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  spot: Spot | undefined;
  instance: PartInstance | undefined;
  siteFitted: boolean | undefined;
  /** Plate grade the part follows when none is picked. */
  plate: string | undefined;
}) {
  const { part, edit, specs } = useSheet();
  const editUse = useCustomPartStore((s) => s.editUse);
  // A part on the Supports tab stays a support, or the tab would lose it.
  const categories = spot?.section === 'supports' ? (['support'] as const) : CATEGORIES;
  return (
    <section className={styles.settings} aria-label={t('customPart.where')}>
      <h3 className={styles.groupLabel}>{t('customPart.where')}</h3>
      <Choice
        label={t('customPart.countsAs')}
        value={part.category}
        options={(categories.some((c) => c === part.category)
          ? categories
          : [part.category, ...categories]
        ).map((c) => ({ value: c, label: t(`customPart.cat.${c}` as StringKey) }))}
        onChange={(c) => edit((p) => ({ ...p, category: c as typeof p.category }))}
      />
      <p className={styles.note} data-testid="counted-in">
        {countedIn(doc, equipment, part, siteFitted)}
      </p>
      {instance && spot && (
        <Placement
          equipment={equipment}
          part={part}
          instance={instance}
          siteFitted={siteFitted}
          specs={specs}
          plate={plate}
          onInstance={(instance, key) => editUse({ instance }, key)}
          onSiteFitted={(on) => editUse({ siteFitted: on })}
        />
      )}
    </section>
  );
}
