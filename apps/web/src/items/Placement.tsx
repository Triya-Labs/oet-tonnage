// Where a part goes on the equipment: how many, at what level, repeated up and round the shell, fixed to what, of which
// nozzle, of what material, fitted where. Shared by the custom part sheet and the size sheet of an item.
import type { Equipment, MaterialSpec, Part, PartInstance } from '@oet/tonnage-core';
import { useId } from 'react';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { Choice, SizeBox } from '../customparts/SizeBox';
import styles from '../customparts/CustomPart.module.css';
import own from './ItemSheet.module.css';
import { piecesPlaced, repeatOf, withLevel, withRepeat } from './placement';

const without = (p: PartInstance, key: 'elementId' | 'nozzleId' | 'materialSpecId'): PartInstance => {
  const { [key]: _drop, ...rest } = p;
  return rest;
};

export function Placement({
  equipment,
  part,
  instance,
  siteFitted,
  specs,
  plate,
  onInstance,
  onSiteFitted,
}: {
  equipment: Equipment;
  part: Part;
  instance: PartInstance;
  siteFitted: boolean | undefined;
  specs: readonly MaterialSpec[];
  /** Plate grade the part follows when none is picked. */
  plate: string | undefined;
  onInstance: (change: (p: PartInstance) => PartInstance, key?: string) => void;
  onSiteFitted: (on: boolean) => void;
}) {
  const checkId = useId();
  const body = equipment.body;
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : [];
  const plates = specs.filter((s) => s.form === 'plate');
  const nozzles = equipment.nozzles;
  const nozzle = nozzles.find((n) => n.id === instance.nozzleId);
  const readsNozzle = part.inputs.some((i) => i.binding === 'nozzle.NPS');
  const repeat = repeatOf(instance);
  const placed = piecesPlaced(instance);
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
  const tank = body.kind === 'tank';
  return (
    <>
      {(readsNozzle || instance.nozzleId !== undefined) && (
        <Choice
          label={t('item.nozzle')}
          value={instance.nozzleId ?? ''}
          options={[
            { value: '', label: t(nozzles.length > 0 ? 'item.nozzleNone' : 'item.nozzleNoneYet') },
            ...nozzles.map((n) => ({
              value: n.id,
              label: tf('item.nozzleOption', { mark: n.mark || '–', nps: n.nps, cls: n.cls }),
            })),
            ...(instance.nozzleId !== undefined && !nozzle
              ? [{ value: instance.nozzleId, label: t('item.nozzleGone') }]
              : []),
          ]}
          onChange={(id) => onInstance((p) => (id === '' ? without(p, 'nozzleId') : { ...p, nozzleId: id }))}
        />
      )}
      <div className={styles.pair}>
        <SizeBox
          label={t('customPart.repeats')}
          value={instance.qty}
          unit="count"
          commit={(v) => {
            if (!whole(v)) return t('customPart.error.wholeNumber');
            onInstance((p) => ({ ...p, qty: v }), 'qty');
          }}
        />
        <SizeBox
          label={t(tank ? 'customPart.levelTank' : 'customPart.level')}
          value={instance.elevation}
          unit="length"
          negative
          placeholder={nozzle?.elevation === undefined ? undefined : t('item.levelOfNozzle')}
          commit={(v) => {
            if (typeof v !== 'number') return t('customPart.error.plainNumber');
            onInstance((p) => withLevel(p, v), 'elevation');
          }}
          clear={() => onInstance((p) => withLevel(p, undefined), 'elevation')}
        />
      </div>
      <div className={own.repeat}>
        <SizeBox
          label={t('item.repeatAround')}
          value={repeat.around}
          unit="count"
          commit={(v) => {
            if (!whole(v)) return t('customPart.error.wholeNumber');
            onInstance((p) => withRepeat(p, { around: v }), 'around');
          }}
        />
        <SizeBox
          label={t('item.repeatTo')}
          value={repeat.to}
          unit="length"
          negative
          placeholder={t('item.repeatNone')}
          commit={(v) => {
            if (typeof v !== 'number') return t('customPart.error.plainNumber');
            if (v <= (instance.elevation ?? 0)) return t('item.error.above');
            onInstance((p) => withRepeat(p, { to: v }), 'to');
          }}
          clear={() => onInstance((p) => withRepeat(p, { to: undefined }), 'to')}
        />
        <SizeBox
          label={t('item.repeatEvery')}
          value={repeat.every}
          unit="length"
          commit={(v) => {
            if (typeof v !== 'number') return t('customPart.error.plainNumber');
            if (v <= 0) return t('supportSheet.error.positive');
            onInstance((p) => withRepeat(p, { every: v }), 'every');
          }}
        />
      </div>
      {placed > instance.qty && (
        <p className={styles.note} data-testid="placed">
          {tf('item.placed', { n: placed, levels: repeat.levels, around: repeat.around })}
        </p>
      )}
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
          onChange={(id) =>
            onInstance((p) => (id === '' ? without(p, 'elementId') : { ...p, elementId: id }))
          }
        />
      )}
      <Choice
        label={t('customPart.wholeMaterial')}
        value={instance.materialSpecId ?? ''}
        options={[
          { value: '', label: plate ? `${t('customPart.asVessel')}: ${plate}` : t('customPart.asVessel') },
          ...plates.map((s) => ({ value: s.id, label: s.name })),
        ]}
        onChange={(id) =>
          onInstance((p) => (id === '' ? without(p, 'materialSpecId') : { ...p, materialSpecId: id }))
        }
      />
      {siteFitted !== undefined && (
        <label htmlFor={checkId} className={styles.check}>
          <input
            id={checkId}
            type="checkbox"
            checked={siteFitted}
            onChange={(e) => onSiteFitted(e.target.checked)}
          />
          {t('customPart.siteFitted')}
        </label>
      )}
    </>
  );
}
