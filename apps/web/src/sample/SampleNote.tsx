// One-line note above a tab of the sample project (ADR-0105). Session-only hide switch; nothing is persisted and
// the note is app text, so a renamed copy of the sample carries none.
import { Info } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { t } from '../app/i18n';
import type { EditorTab } from '../store/project';
import { sampleNoteKey } from './annotations';
import { notesHidden, setNotesHidden, subscribeNotes } from './notesVisibility';
import styles from './SampleNote.module.css';

export function SampleNote({ projectName, tag, tab }: { projectName: string; tag: string; tab: EditorTab }) {
  const isHidden = useSyncExternalStore(subscribeNotes, notesHidden);
  const key = sampleNoteKey(projectName, tag, tab);
  if (!key) return null;
  return (
    <aside className={styles.note} aria-label={t('sample.label')} data-testid="sample-note">
      <Info className={styles.icon} aria-hidden="true" strokeWidth={1.5} size={16} />
      {!isHidden && <p className={styles.text}>{t(key)}</p>}
      <button type="button" className={styles.toggle} onClick={() => setNotesHidden(!isHidden)}>
        {t(isHidden ? 'sample.show' : 'sample.hide')}
      </button>
    </aside>
  );
}
