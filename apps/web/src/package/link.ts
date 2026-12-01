// Linking the open project to a local file (PRD §21, File System Access API; Chrome and Edge).
import { t } from '../app/i18n';
import { selectDoc, useProjectStore } from '../store/project';
import { projectFiles } from '../store/projectFiles';
import { packageFileName } from './actions';

/** Asks for a file to link (Chrome/Edge); a cancelled picker changes nothing. */
export async function linkOpenProject(): Promise<void> {
  const doc = selectDoc(useProjectStore.getState());
  const files = projectFiles();
  if (!doc || !files || !window.showSaveFilePicker) return;
  let handle: FileSystemFileHandle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName: packageFileName(doc, 'project', []),
      types: [{ description: t('package.pickerType'), accept: { 'application/zip': ['.zip'] } }],
    });
  } catch {
    return; // AbortError: the user closed the picker
  }
  await files.link(handle);
}
