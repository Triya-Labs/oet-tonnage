// "Open sample project" (Home): an editable copy of the sample, opened with the tour on first use.
import { mintId, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { createSampleProject } from './sample';

export function openSampleProject(): void {
  const doc = createSampleProject({ newId: mintId, now: new Date().toISOString() });
  useProjectStore.getState().open(doc);
  const ui = useUiStore.getState();
  ui.setHomeOpen(false);
  if (!ui.tourDone) ui.startTour();
}

/** Starts the tour over the open project, or over a fresh sample copy when no project is open. */
export function takeTour(): void {
  if (useProjectStore.getState().history === null) {
    const doc = createSampleProject({ newId: mintId, now: new Date().toISOString() });
    useProjectStore.getState().open(doc);
  }
  useUiStore.getState().startTour();
}
