// The Vessel | Exchanger | Kettle reboiler | Tank switch at the top of the quick-start dialog (ADR-0058, ADR-0064).
// Every form renders it, so choosing another kind swaps the form and keeps the dialog.
import { useId } from 'react';
import { t } from '../app/i18n';
import styles from './QuickStartDialog.module.css';

export type QuickStartKind = 'vessel' | 'exchanger' | 'kettle' | 'tank';

export function QuickStartKindSwitch({
  kind,
  onChange,
}: {
  kind: QuickStartKind;
  onChange: (kind: QuickStartKind) => void;
}) {
  const name = useId();
  return (
    <div className={styles.kind} role="radiogroup" aria-label={t('quickstart.kind')}>
      <div className={styles.segmented}>
        {(['vessel', 'exchanger', 'kettle', 'tank'] as const).map((k) => (
          <label key={k}>
            <input type="radio" name={name} value={k} checked={kind === k} onChange={() => onChange(k)} />
            {t(`quickstart.kind.${k}`)}
          </label>
        ))}
      </div>
    </div>
  );
}
