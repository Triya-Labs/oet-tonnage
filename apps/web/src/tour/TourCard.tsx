// The tour's card: a small non-modal panel bottom-left that explains one step and outlines its target.
// Keyboard: Enter on Next, Esc skips. It never blocks the workbench, so the user can click through.
import { useEffect } from 'react';
import { t } from '../app/i18n';
import { useUiStore } from '../store/ui';
import { TOUR_STEPS, findTarget } from './steps';
import styles from './TourCard.module.css';

export function TourCard() {
  const index = useUiStore((s) => s.tourStep);
  const go = useUiStore((s) => s.goToTourStep);
  const end = useUiStore((s) => s.endTour);
  const step = index === null ? undefined : TOUR_STEPS[index];

  useEffect(() => {
    if (!step) return;
    const target = findTarget(step);
    target?.setAttribute('data-tour-active', 'true');
    return () => target?.removeAttribute('data-tour-active');
  }, [step]);

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') end();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, end]);

  if (index === null || !step) return null;
  const last = index === TOUR_STEPS.length - 1;
  return (
    <aside className={styles.card} role="region" aria-label={t('tour.label')} data-testid="tour-card">
      <p className={styles.progress}>{t('tour.progress', { n: index + 1, total: TOUR_STEPS.length })}</p>
      <h2 className={styles.title}>{t(step.title)}</h2>
      <p className={styles.body}>{t(step.body)}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.plain} onClick={end}>
          {t('tour.skip')}
        </button>
        <span className={styles.spacer} />
        {index > 0 && (
          <button type="button" className={styles.plain} onClick={() => go(index - 1, TOUR_STEPS.length)}>
            {t('tour.back')}
          </button>
        )}
        <button
          type="button"
          className={styles.primary}
          autoFocus
          onClick={() => go(index + 1, TOUR_STEPS.length)}
        >
          {last ? t('tour.done') : t('tour.next')}
        </button>
      </div>
    </aside>
  );
}
