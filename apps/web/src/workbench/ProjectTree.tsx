import { FolderTree } from 'lucide-react';
import { t } from '../app/i18n';
import styles from './ProjectTree.module.css';

export function ProjectTree({ className }: { className?: string | undefined }) {
  return (
    <nav className={`${styles.tree} ${className ?? ''}`} aria-label={t('tree.title')}>
      <div className={styles.header} title={t('tree.title')}>
        <FolderTree aria-hidden="true" />
        <h2 className={styles.title}>{t('tree.title')}</h2>
      </div>
      <p className={styles.empty}>{t('tree.empty')}</p>
    </nav>
  );
}
