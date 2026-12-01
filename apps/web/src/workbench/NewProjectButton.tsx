import { Plus } from 'lucide-react';
import { t } from '../app/i18n';
import { useProjectStore } from '../store/project';
import styles from './NewProjectButton.module.css';

/** Creates and opens an empty project. The Home screen (M3.10) adds templates and import. */
export function NewProjectButton() {
  const newProject = useProjectStore((s) => s.newProject);
  return (
    <button
      type="button"
      className={styles.button}
      title={t('project.newTitle')}
      onClick={() => newProject(t('project.defaultName'))}
    >
      <Plus aria-hidden="true" />
      {t('project.new')}
    </button>
  );
}
