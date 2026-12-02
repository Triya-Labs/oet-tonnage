import {
  bodyLayout,
  createDatasetResolver,
  elementDiameters,
  tankInsulationThickness,
  tankSketchStairRules,
  type WeightTriple,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t, type StringKey } from '../app/i18n';
import { TankSketch } from '../sketch/TankSketch';
import { jacketMarks } from '../sketch/jacket';
import { VesselSketch } from '../sketch/VesselSketch';
import { equipmentResult, useEvaluationStore } from '../store/evaluation';
import { selectDoc, selectEquipment, useProjectStore } from '../store/project';
import { formatSummaryMass } from './format';
import { WEIGHT_KINDS } from './weights';
import styles from './LivePanel.module.css';

/**
 * Right-hand live panel: sketch, five weights (modelled / allowance / total), CG, soft items. Every number
 * is the kernel's (`evaluateProject` via the evaluation store); without a result each value shows "—".
 */
export function LivePanel({ id, className }: { id: string; className?: string | undefined }) {
  const doc = useProjectStore(selectDoc);
  const equipment = useProjectStore(selectEquipment);
  const envStatus = useEvaluationStore((s) => s.envStatus);
  const envError = useEvaluationStore((s) => s.envError);
  const env = useEvaluationStore((s) => s.env);
  const result = useEvaluationStore((s) => (s.evaluated === doc ? s.result : null));
  const eq = equipment ? equipmentResult(result, equipment.id) : null;
  const unitSystem = doc?.unitSystem ?? 'metric';
  const rounding = doc?.settings.rounding;
  const fmt = (kg: number | undefined) => formatSummaryMass(kg, unitSystem, rounding);
  const body = equipment?.body;
  const stack = body && (body.kind === 'vessel' || body.kind === 'exchanger') ? body : undefined;
  const plateSeriesMm = doc?.settings.plateSeriesMm;
  const projectionTable = doc?.settings.projectionTable;
  const layout = useMemo(
    () =>
      stack && stack.elements.length > 0 ? bodyLayout(stack, { plateSeriesMm: plateSeriesMm ?? [] }) : null,
    [stack, plateSeriesMm],
  );
  // ID dimension of the sketch: the widest shell, from the kernel's own ID/OD rule.
  const insideDiameterMm = useMemo(() => {
    const ids = (stack?.elements ?? []).filter((e) => e.type === 'shell').map((e) => elementDiameters(e).id);
    return ids.length > 0 ? Math.max(...ids) : undefined;
  }, [stack]);
  const jackets = useMemo(
    () =>
      stack?.kind === 'vessel' && stack.jackets?.length
        ? jacketMarks(stack, { plateSeriesMm: plateSeriesMm ?? [] })
        : [],
    [stack, plateSeriesMm],
  );

  const stairRules = useMemo(
    () => (env?.datasets ? tankSketchStairRules(createDatasetResolver(env.datasets)) : undefined),
    [env],
  );

  // Exchangers add the bundle weight (per unit, KERNEL §6.6) under the five weights: the kernel's number.
  const rows: { id: string; label: StringKey; triple: WeightTriple | undefined }[] = [
    ...WEIGHT_KINDS.map((w) => ({ id: w.id as string, label: w.label, triple: eq?.weights[w.id] })),
    ...(body?.kind === 'exchanger'
      ? [{ id: 'bundle', label: 'weight.bundle' as StringKey, triple: eq?.bundle }]
      : []),
  ];

  const hint =
    envStatus === 'error'
      ? t('live.datasetsFailed', { reason: envError ?? '' })
      : envStatus === 'loading' && equipment
        ? t('live.loadingDatasets')
        : eq
          ? undefined
          : t('live.weightsHint');

  return (
    <aside id={id} className={`${styles.panel} ${className ?? ''}`} aria-label={t('live.title')}>
      <section className={styles.section} aria-labelledby="live-sketch-h">
        <h2 id="live-sketch-h" className={styles.heading}>
          {t('live.sketch')}
        </h2>
        {body?.kind === 'tank' && equipment ? (
          <TankSketch
            equipmentId={equipment.id}
            tag={equipment.tag}
            body={body}
            unitSystem={unitSystem}
            insulationMm={tankInsulationThickness(equipment)}
            stairRules={stairRules}
          />
        ) : layout && equipment ? (
          <VesselSketch
            layout={layout}
            tag={equipment.tag}
            unitSystem={unitSystem}
            insulation={equipment.insulation}
            nozzles={equipment.nozzles}
            supports={equipment.supports}
            projectionTable={equipment.settingsOverride?.projectionTable ?? projectionTable ?? []}
            defaultElementId={stack?.elements.find((e) => e.type === 'shell')?.id}
            jackets={jackets}
            insideDiameterMm={insideDiameterMm}
          />
        ) : (
          <div className={styles.sketch}>
            <p>{stack ? t('sketch.empty') : t('live.sketchHint')}</p>
          </div>
        )}
      </section>
      <section className={styles.section} aria-labelledby="live-weights-h">
        <h2 id="live-weights-h" className={styles.heading}>
          {t('live.weights')}
          {equipment && <span className={styles.subject}> · {equipment.tag}</span>}
        </h2>
        <dl className={styles.weights} aria-live="polite">
          {rows.map((w) => {
            const triple = w.triple;
            const total = fmt(triple?.total);
            return (
              <div key={w.id} className={styles.weight} data-testid={`weight-${w.id}`}>
                <dt>{t(w.label)}</dt>
                <dd className={`num ${styles.value}`} data-live={triple ? 'true' : undefined}>
                  <span className={styles.total} title={triple ? undefined : t('live.notComputed')}>
                    {total.text} <span className={styles.unit}>{total.unit}</span>
                  </span>
                  {triple && triple.total > 0 && (
                    <span className={styles.bar} aria-hidden="true">
                      <span
                        className={styles.barAllowance}
                        style={{ width: `${(100 * triple.allowance) / triple.total}%` }}
                      />
                    </span>
                  )}
                  {triple && (
                    <span className={styles.split}>
                      {t('live.modelled')} {fmt(triple.modelled).text} · {t('live.allowance')}{' '}
                      {fmt(triple.allowance).text}
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
        {hint && (
          <p className={styles.hint} data-status={envStatus}>
            {hint}
          </p>
        )}
      </section>
    </aside>
  );
}
