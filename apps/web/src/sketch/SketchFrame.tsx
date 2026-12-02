// Frame of a sketch (ADR-0104, UI-DESIGN §4 Sketch): a 1.5 px ink outline with zone letters and numbers on its
// border, the drawing inside on a faint grid, and a title strip (`ELEVATION · tag · NTS`) under it. Chrome only:
// nothing here is measured, so it never changes what the sketch says.
import type { ReactNode } from 'react';
import { t } from '../app/i18n';
import styles from './SketchFrame.module.css';

const COLUMNS = ['1', '2', '3', '4'] as const;
const ROWS = ['A', 'B', 'C'] as const;

export function SketchFrame({
  title,
  tag,
  children,
}: {
  title: 'elevation' | 'plan';
  tag: string;
  children: ReactNode;
}) {
  return (
    <div className={`sk-frame ${styles.frame}`} data-testid="sketch-frame">
      <div className={styles.zx} aria-hidden="true">
        {COLUMNS.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className={styles.zy} aria-hidden="true">
        {ROWS.map((r) => (
          <span key={r}>{r}</span>
        ))}
      </div>
      <div className={styles.inner}>{children}</div>
      <div className={styles.strip}>
        <div className={styles.title}>
          {t(title === 'elevation' ? 'sketch.strip.elevation' : 'sketch.strip.plan')}
        </div>
        <div className="num">{tag}</div>
        <div className="num">{t('sketch.strip.scale')}</div>
      </div>
    </div>
  );
}
