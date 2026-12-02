import { beforeEach, describe, expect, it } from 'vitest';
import { configureProjectStore, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { openSampleProject, takeTour } from './openSample';
import { SAMPLE_PROJECT_NAME } from './sample';

beforeEach(() => {
  let n = 0;
  configureProjectStore({
    now: () => Date.parse('2026-12-01T10:00:00Z'),
    newId: () => `0190a1b2-2222-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  useProjectStore.getState().close();
  localStorage.clear();
  useUiStore.setState({ homeOpen: true, tourDone: false, tourStep: null });
});

describe('openSampleProject', () => {
  it('opens an editable copy, leaves Home and starts the tour the first time', async () => {
    await openSampleProject();
    const doc = selectDoc(useProjectStore.getState())!;
    expect(doc.name).toBe(SAMPLE_PROJECT_NAME);
    expect(doc.equipment).toHaveLength(10);
    expect(useUiStore.getState()).toMatchObject({ homeOpen: false, tourStep: 0 });
  });

  it('does not nag: once the tour has been seen, opening the sample just opens it', async () => {
    useUiStore.setState({ tourDone: true });
    await openSampleProject();
    expect(useUiStore.getState().tourStep).toBeNull();
  });

  it('each open is a new project, so the sample stays a template', async () => {
    await openSampleProject();
    const first = selectDoc(useProjectStore.getState())!.id;
    await openSampleProject();
    expect(selectDoc(useProjectStore.getState())!.id).not.toBe(first);
  });
});

describe('takeTour', () => {
  it('tours the open project without replacing it', async () => {
    const doc = useProjectStore.getState().newProject('Mine');
    useUiStore.setState({ tourDone: true });
    await takeTour();
    expect(selectDoc(useProjectStore.getState())!.id).toBe(doc.id);
    expect(useUiStore.getState().tourStep).toBe(0);
  });

  it('with no project open, tours a sample copy', async () => {
    await takeTour();
    expect(selectDoc(useProjectStore.getState())?.name).toBe(SAMPLE_PROJECT_NAME);
    expect(useUiStore.getState().tourStep).toBe(0);
  });
});
