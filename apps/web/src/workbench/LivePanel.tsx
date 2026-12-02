import {
  bodyLayout,
  bomSubtotals,
  createDatasetResolver,
  elementDiameters,
  tankInsulationThickness,
  tankSketchStairRules,
  toDisplay,
  unitLabel,
  type WeightTriple,
} from '@oet/tonnage-core';
import { useMemo, type CSSProperties } from 'react';
import { t, type StringKey } from '../app/i18n';
import { TankSketch } from '../sketch/TankSketch';
import { jacketMarks } from '../sketch/jacket';
import { VesselSketch } from '../sketch/VesselSketch';
import { equipmentResult, useEvaluationStore } from '../store/evaluation';
import { selectDoc, selectEquipment, useProjectStore } from '../store/project';
import { lengthText } from '../app/unitText';
import { cgLine, sketchCg } from './cg';
import { formatSummaryMass } from './format';
import { WEIGHT_KINDS } from './weights';
import { scaleFraction, weightScale } from './weightScale';
import styles from './LivePanel.module.css';

/** The unit label of the schedule's axis (t or sh tn), from the kernel's display unit for summary masses. */
function axisUnit(unitSystem: 'metric' | 'imperial'): string {
  return unitLabel('summaryMass', unitSystem);
}

/**
 * Right-hand live panel: sketch and the weight schedule (docs/UI-DESIGN.md §4): one row per bucket with its
 * total, a bar on one scale shared by all rows (fixed track, so a new value never moves the layout), modelled +
 * allowance, then the soft-item count and, at ≥ 1920 px, the fabrication BOM subtotals. Every number is the
 * kernel's (`evaluateProject` via the evaluation store); without a result each value shows "—".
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

  // One axis for every bar, in the display unit: the largest total rounded up to whole steps.
  const toUnit = (kg: number | undefined) =>
    kg === undefined ? undefined : toDisplay(kg, 'summaryMass', unitSystem);
  const scale = weightScale(Math.max(0, ...rows.map((r) => toUnit(r.triple?.total) ?? 0)));
  const fraction = (kg: number | undefined) => scaleFraction(toUnit(kg), scale);
  const bom = eq ? bomSubtotals(eq) : undefined;
  const softItems = result?.softItems.length;
  // The kernel's CG of the operating weight (ADR-0111): the sketch symbol and the line under the schedule.
  const cg = sketchCg(eq?.cg);
  const cgFacts = cgLine(eq?.cg);
  const len = (mm: number) => lengthText(mm, unitSystem, rounding);
  const maturity = equipment?.maturity;

  const hint =
    envStatus === 'error'
      ? t('live.datasetsFailed', { reason: envError ?? '' })
      : envStatus === 'loading' && equipment
        ? t('live.loadingDatasets')
        : eq
          ? undefined
          : t('live.weightsHint');

  return (
    <aside
      id={id}
      className={`${styles.panel} ${className ?? ''}`}
      aria-label={t('live.title')}
      // The panel scrolls when the schedule, bundle and BOM outgrow the window: keyboard users reach it (axe).
      tabIndex={0}
    >
      <section className={styles.section} aria-labelledby="live-sketch-h">
        <h2 id="live-sketch-h" className={`label ${styles.heading}`}>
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
            cgMm={cg?.cgMm}
            cgAcrossMm={cg?.cgAcrossMm}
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
            cgMm={cg?.cgMm}
            cgAcrossMm={cg?.cgAcrossMm}
          />
        ) : (
          <div className={styles.sketch}>
            <p>{stack ? t('sketch.empty') : t('live.sketchHint')}</p>
          </div>
        )}
      </section>
      <section className={styles.section} aria-labelledby="live-weights-h">
        <h2 id="live-weights-h" className={styles.heading}>
          <span className="label">
            {t('live.weights')}
            {equipment && <span className={styles.subject}> · {equipment.tag}</span>}
          </span>
          {/* Slot for the fabrication delta chip (M8 R6); fixed width so filling it moves nothing. */}
          <span className={styles.delta} data-delta="" aria-hidden="true" />
          {maturity && (
            <span className={styles.maturity} data-maturity={maturity} data-testid="live-maturity">
              {t(`maturity.${maturity}`)}
            </span>
          )}
        </h2>
        <dl className={styles.weights} aria-live="polite">
          {rows.map((w) => {
            const triple = w.triple;
            const total = fmt(triple?.total);
            return (
              <div
                key={w.id}
                className={styles.weight}
                data-testid={`weight-${w.id}`}
                data-headline={w.id === 'fabrication' ? 'true' : undefined}
              >
                <dt className={styles.name}>{t(w.label)}</dt>
                <dd className={`num ${styles.value}`} data-live={triple ? 'true' : undefined}>
                  <span className={styles.total} title={triple ? undefined : t('live.notComputed')}>
                    {total.text} <span className={styles.unit}>{total.unit}</span>
                  </span>
                  <span
                    className={styles.bar}
                    data-bar={w.id}
                    aria-hidden="true"
                    style={
                      {
                        '--f': fraction(triple?.total),
                        '--a': fraction(triple?.allowance),
                      } as CSSProperties
                    }
                  />
                  <span className={styles.split}>
                    {triple
                      ? `${t('live.modelledShort')} ${fmt(triple.modelled).text} + ${t('live.allowanceShort')} ${fmt(triple.allowance).text}`
                      : '\u00a0'}
                  </span>
                </dd>
              </div>
            );
          })}
        </dl>
        <div className={`mono ${styles.scale}`} aria-hidden="true" data-testid="weight-scale">
          {scale.ticks.map((tick) => (
            <span key={tick} className={styles.tick} style={{ '--x': tick / scale.max } as CSSProperties}>
              {tick === scale.max ? `${tick} ${axisUnit(unitSystem)}` : tick}
            </span>
          ))}
        </div>
        {(cgFacts || softItems !== undefined) && (
          <p className={styles.facts}>
            {cgFacts && (
              <span data-testid="live-cg" title={t('live.cgTitle')}>
                {t('live.cg')}{' '}
                <b className="mono">
                  {t(cgFacts.reference === 'base' ? 'live.cgAboveBase' : 'live.cgFromDatum', {
                    value: len(cgFacts.axialMm),
                  })}
                </b>
                {Math.abs(cgFacts.acrossMm) >= 1 && (
                  <>
                    {', '}
                    <b className="mono">
                      {t(
                        cgFacts.acrossKind === 'off'
                          ? 'live.cgOff'
                          : cgFacts.acrossMm > 0
                            ? 'live.cgAbove'
                            : 'live.cgBelow',
                        { value: len(Math.abs(cgFacts.acrossMm)) },
                      )}
                    </b>
                  </>
                )}
                {cgFacts.covered < 0.9995 && (
                  <> ({t('live.cgCovered', { pct: String(Math.floor(cgFacts.covered * 100)) })})</>
                )}
              </span>
            )}
            {cgFacts && softItems !== undefined && ' · '}
            {softItems !== undefined && (
              <span>
                {t('live.softItems')} <b className="mono">{softItems}</b>
              </span>
            )}
          </p>
        )}
        {hint && (
          <p className={styles.hint} data-status={envStatus}>
            {hint}
          </p>
        )}
      </section>
      {bom && bom.totalKg > 0 && (
        <section className={styles.bomSection} aria-labelledby="live-bom-h" data-testid="live-bom">
          <h2 id="live-bom-h" className={`label ${styles.bomHeading}`}>
            {t('live.bomFabrication')}
          </h2>
          <table className={styles.bom}>
            <tbody>
              {bom.sections.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{t(`live.bom.${r.id}` as StringKey)}</th>
                  <td className="mono">{`${fmt(r.kg).text} ${fmt(r.kg).unit}`}</td>
                  <td className="mono">{`${Math.round(100 * r.share)} %`}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">{t('live.bom.allowance')}</th>
                <td className="mono">{`${fmt(bom.allowanceKg).text} ${fmt(bom.allowanceKg).unit}`}</td>
                <td className="mono">{`${Math.round(100 * bom.allowanceShare)} %`}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </aside>
  );
}
