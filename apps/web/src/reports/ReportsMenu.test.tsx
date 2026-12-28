import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEvaluationStore } from '../store/evaluation';
import { useProjectStore } from '../store/project';
import { useProjectFilesStore } from '../store/projectFiles';

const generateReport = vi.fn(async () => ({
  name: 'x.pdf',
  mime: 'application/pdf',
  bytes: new Uint8Array(),
}));
vi.mock('./generate', () => ({ generateReport, downloadReport: () => {} }));
vi.mock('./families', () => ({ familyNames: async () => new Map(), stairRules: async () => undefined }));

const { ReportsMenu } = await import('./ReportsMenu');

beforeEach(() => {
  generateReport.mockClear();
  useProjectStore.getState().close();
  const doc = useProjectStore.getState().newProject('P');
  useEvaluationStore.setState({ result: { equipment: [] } as never, evaluated: doc });
});
afterEach(() => {
  cleanup();
  useProjectFilesStore.setState({ profile: undefined });
});

async function runProjectPdf() {
  render(<ReportsMenu />);
  fireEvent.click(screen.getByRole('button', { name: 'Reports' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'Project summary (PDF)' }));
  });
  await waitFor(() => expect(generateReport).toHaveBeenCalled());
  return (generateReport.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
}

describe('ReportsMenu prepared-by', () => {
  it('passes the stored profile to the report generators', async () => {
    useProjectFilesStore.setState({ profile: { name: 'A. Estimator', company: 'EPC Ltd' } });
    expect((await runProjectPdf())['preparedBy']).toEqual({ name: 'A. Estimator', company: 'EPC Ltd' });
  });

  it('leaves it out until a profile is set (no invented name)', async () => {
    expect('preparedBy' in (await runProjectPdf())).toBe(false);
  });
});

describe('ReportsMenu strip cost data (ADR-0092)', () => {
  const withCard = () =>
    useEvaluationStore.setState({
      evaluated: {
        ...useEvaluationStore.getState().evaluated!,
        settings: {
          ...useEvaluationStore.getState().evaluated!.settings,
          rateCard: { currency: 'XC', material: [], fabrication: [], extras: [] },
        },
      },
    });

  it('offers no checkbox without a rate card and never strips', async () => {
    const req = await runProjectPdf();
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Leave out the costs' })).toBeNull();
    expect(req['stripCost']).toBe(false);
  });

  it('with a rate card the checkbox is off by default and ticking it asks the generator to strip', async () => {
    withCard();
    render(<ReportsMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Reports' }));
    const box = screen.getByRole('menuitemcheckbox', { name: 'Leave out the costs' });
    expect(box.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(box);
    expect(box.getAttribute('aria-checked')).toBe('true');
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Project summary (PDF)' }));
    });
    await waitFor(() => expect(generateReport).toHaveBeenCalled());
    const req = (generateReport.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(req['stripCost']).toBe(true);
  });
});
