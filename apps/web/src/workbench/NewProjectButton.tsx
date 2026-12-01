import { Plus } from 'lucide-react';
import { t } from '../app/i18n';
import { useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './NewProjectButton.module.css';

/** Creates and opens an empty project in the default unit system (Settings). */
export function NewProjectButton() {
  const newProject = useProjectStore((s) => s.newProject);
  const setHomeOpen = useUiStore((s) => s.setHomeOpen);
  return (
    <button
      type="button"
      className={styles.button}
      title={t('project.newTitle')}
      onClick={() => {
        newProject(t('project.defaultName'), useUiStore.getState().defaultUnitSystem);
        setHomeOpen(false);
      }}
    >
      <Plus aria-hidden="true" />
      {t('project.new')}
    </button>
  );
}
