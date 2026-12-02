// "Open sample project" (Home): an editable copy of the sample, opened with the tour on first use.
import { loadBaseEnvironment } from '../datasets/environment';
import { mintId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { createSampleProject } from './sample';

/** A fresh copy of the sample; the kettle's bundle hardware needs the built-in part versions of the environment. */
async function sampleCopy() {
  const { env } = await loadBaseEnvironment();
  const versions = new Map((env.parts?.builtin ?? []).map((p) => [p.id, p.version]));
  return createSampleProject({
    newId: mintId,
    now: new Date().toISOString(),
    partVersion: (id) => versions.get(id),
  });
}

export async function openSampleProject(): Promise<void> {
  const doc = await sampleCopy();
  useProjectStore.getState().open(doc);
  const ui = useUiStore.getState();
  ui.setHomeOpen(false);
  if (!ui.tourDone) ui.startTour();
}

/** Starts the tour over the open project, or over a fresh sample copy when no project is open. */
export async function takeTour(): Promise<void> {
  if (useProjectStore.getState().history === null) {
    useProjectStore.getState().open(await sampleCopy());
  }
  useUiStore.getState().startTour();
}
