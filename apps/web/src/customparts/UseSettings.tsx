// Where the part goes on this equipment: what it counts as, how many, at what level, fixed to what, of what material.
import {
  BUCKETS,
  resolveBuckets,
  type Equipment,
  type MaterialSpec,
  type PartInstance,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useId } from 'react';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { useSheet } from './context';
import type { Spot } from './project';
import { Choice, SizeBox } from './SizeBox';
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
  const checkId = useId();
  const flags = resolveBuckets(
    { category: part.category, flags: siteFitted ? { shopFitted: false } : {} },
    { project: doc.settings.ruleMatrix, equipment: equipment.settingsOverride?.ruleMatrix },
  );
  const counted = BUCKETS.filter((b) => flags[b]).map((b) => t(`weight.${b}` as StringKey).toLowerCase());
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : [];
  const plates = specs.filter((s: MaterialSpec) => s.form === 'plate');
  const set = (change: (p: PartInstance) => PartInstance, key?: string) => editUse({ instance: change }, key);
  const without = (p: PartInstance, key: 'elevation' | 'elementId' | 'materialSpecId'): PartInstance => {
    const { [key]: _drop, ...rest } = p;
    return rest;
  };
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
        {counted.length > 0
          ? tf('customPart.countsIn', { list: counted.join(', ') })
          : t('customPart.countsInNone')}
      </p>
      {instance && spot && (
        <>
          <Choice
            label={t('customPart.wholeMaterial')}
            value={instance.materialSpecId ?? ''}
            options={[
              {
                value: '',
                label: plate ? `${t('customPart.asVessel')}: ${plate}` : t('customPart.asVessel'),
              },
              ...plates.map((s) => ({ value: s.id, label: s.name })),
            ]}
            onChange={(id) =>
              set((p) => (id === '' ? without(p, 'materialSpecId') : { ...p, materialSpecId: id }))
            }
          />
          <div className={styles.pair}>
            <SizeBox
              label={t('customPart.repeats')}
              value={instance.qty}
              unit="count"
              commit={(v) => {
                if (typeof v !== 'number' || !Number.isInteger(v) || v < 1)
                  return t('customPart.error.wholeNumber');
                set((p) => ({ ...p, qty: v }), 'qty');
              }}
            />
            <SizeBox
              label={t(body.kind === 'tank' ? 'customPart.levelTank' : 'customPart.level')}
              value={instance.elevation}
              unit="length"
              negative
              commit={(v) => {
                if (typeof v !== 'number') return t('customPart.error.plainNumber');
                set((p) => ({ ...p, elevation: v }), 'elevation');
              }}
              clear={() => set((p) => without(p, 'elevation'), 'elevation')}
            />
          </div>
          {elements.length > 0 && (
            <Choice
              label={t('customPart.fixedTo')}
              value={instance.elementId ?? ''}
              options={[
                { value: '', label: t('customPart.fixedToNone') },
                ...elements.map((e, i) => ({
                  value: e.id,
                  label: `${i + 1} ${t(`element.${e.type}` as StringKey)}`,
                })),
              ]}
              onChange={(id) => set((p) => (id === '' ? without(p, 'elementId') : { ...p, elementId: id }))}
            />
          )}
          {siteFitted !== undefined && (
            <label htmlFor={checkId} className={styles.check}>
              <input
                id={checkId}
                type="checkbox"
                checked={siteFitted}
                onChange={(e) => editUse({ siteFitted: e.target.checked })}
              />
              {t('customPart.siteFitted')}
            </label>
          )}
        </>
      )}
    </section>
  );
}
