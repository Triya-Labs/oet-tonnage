import { Plus } from 'lucide-react';
import { t } from '../app/i18n';
import { useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './NewProjectButton.module.css';

/** Creates an empty project in the default unit system (Settings) and opens its equipment list. */
export function NewProjectButton() {
  const newProject = useProjectStore((s) => s.newProject);
  const setListOpen = useUiStore((s) => s.setListOpen);
  return (
    <button
      type="button"
      className={styles.button}
      title={t('project.newTitle')}
      onClick={() => {
        newProject(t('project.defaultName'), useUiStore.getState().defaultUnitSystem);
        setListOpen(true);
      }}
    >
      <Plus aria-hidden="true" />
      {t('project.new')}
    </button>
  );
}
