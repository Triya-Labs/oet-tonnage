import type { Diagnostic } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import styles from './Dialog.module.css';

/** Kernel diagnostics from a package read, land, import or export, worst first. */
export function Diagnostics({ items }: { items: readonly Diagnostic[] }) {
  if (items.length === 0) return null;
  const rank = { error: 0, warning: 1, info: 2 } as const;
  const sorted = [...items].sort((a, b) => rank[a.severity] - rank[b.severity]);
  return (
    <section aria-label={t('import.notes')}>
      <ul className={styles.diagnostics}>
        {sorted.map((d, i) => (
          <li key={`${d.code}-${i}`} data-severity={d.severity}>
            {d.message}
          </li>
        ))}
      </ul>
    </section>
  );
}
