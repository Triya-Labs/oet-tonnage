// Per-tab notes of the sample project (ADR-0105, amending ADR-0047). The notes are text in the app, not part of
// the document: they show while the open project is the sample (by name) and its equipment tag has a note for the
// active tab, so a renamed copy is a plain project and no persisted shape changes.
import type { EditorTab } from '../store/project';
import type { StringKey } from '../app/i18n';
import { SAMPLE_PROJECT_NAME } from './name';
import { sampleStrings } from './strings.en';

type NoteKey = keyof typeof sampleStrings;

/** The note keys of one equipment tag, by tab. */
export function sampleNoteKey(projectName: string, tag: string, tab: EditorTab): StringKey | null {
  if (projectName !== SAMPLE_PROJECT_NAME) return null;
  const key = `sample.note.${tag}.${tab}` as NoteKey;
  return key in sampleStrings ? key : null;
}
