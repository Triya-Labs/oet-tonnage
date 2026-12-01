import { Upload } from 'lucide-react';
import { t } from '../app/i18n';
import { usePackageDialogs } from './dialogs';
import styles from './Notices.module.css';

/** "Import package" beside "New project" where no project is open (PRD §22 Home: import package). */
export function ImportPackageButton() {
  const openDialog = usePackageDialogs((s) => s.openDialog);
  return (
    <button
      type="button"
      className={`${styles.secondary} ${styles.withIcon}`}
      onClick={() => openDialog('import')}
    >
      <Upload aria-hidden="true" />
      {t('package.importButton')}
    </button>
  );
}
