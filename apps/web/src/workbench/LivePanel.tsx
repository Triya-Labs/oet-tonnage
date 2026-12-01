import { t } from '../app/i18n';
import { WEIGHT_KINDS } from './weights';
import styles from './LivePanel.module.css';

/**
 * Right-hand live panel: sketch, five weights (modelled / allowance / total), CG, soft items.
 * The UI never computes a weight; until the kernel lands every value shows as "—".
 */
export function LivePanel({ id, className }: { id: string; className?: string | undefined }) {
  return (
    <aside id={id} className={`${styles.panel} ${className ?? ''}`} aria-label={t('live.title')}>
      <section className={styles.section} aria-labelledby="live-sketch-h">
        <h2 id="live-sketch-h" className={styles.heading}>
          {t('live.sketch')}
        </h2>
        <div className={styles.sketch}>
          <p>{t('live.sketchHint')}</p>
        </div>
      </section>
      <section className={styles.section} aria-labelledby="live-weights-h">
        <h2 id="live-weights-h" className={styles.heading}>
          {t('live.weights')}
        </h2>
        <dl className={styles.weights} aria-live="polite">
          {WEIGHT_KINDS.map((w) => (
            <div key={w.id} className={styles.weight} data-testid={`weight-${w.id}`}>
              <dt>{t(w.label)}</dt>
              <dd className="num" title={t('live.notComputed')}>
                — <span className={styles.unit}>{t('weight.unitTonnes')}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p className={styles.hint}>{t('live.weightsHint')}</p>
      </section>
    </aside>
  );
}
