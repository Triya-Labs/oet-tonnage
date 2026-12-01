import { t } from '../app/i18n';
import { WEIGHT_KINDS } from './weights';
import styles from './EquipmentEditor.module.css';

export function EquipmentEditor({ className }: { className?: string | undefined }) {
  return (
    <main className={`${styles.editor} ${className ?? ''}`} aria-label={t('editor.title')}>
      <div className={styles.body}>
        <div className={styles.empty}>
          <h1 className={styles.emptyTitle}>{t('editor.emptyTitle')}</h1>
          <p className={styles.emptyHint}>{t('editor.emptyHint')}</p>
        </div>
      </div>
      <div className={styles.status}>{t('editor.status')}</div>
      {/* At ≤1366 px the live panel is a drawer, so the five totals stay on screen here (PRD §22). */}
      <dl className={styles.totals} data-testid="totals-strip">
        {WEIGHT_KINDS.map((w) => (
          <div key={w.id} className={styles.total}>
            <dt>{t(w.label)}</dt>
            <dd className="num" title={t('live.notComputed')}>
              —
            </dd>
          </div>
        ))}
      </dl>
    </main>
  );
}
