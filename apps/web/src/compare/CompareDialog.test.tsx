import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { exportPackage, type ProjectDoc } from '@oet/tonnage-core';
import { afterEach, describe, expect, it } from 'vitest';
import { ENV, fixtureProject } from '../reports/__fixtures__/project';
import { selectDoc, useProjectStore } from '../store/project';
import { CompareDialog } from './CompareDialog';

const loadEnv = () => Promise.resolve({ env: ENV, diagnostics: [] });

function file(name: string, doc: ProjectDoc): File {
  const r = exportPackage(doc, ENV, {
    kind: 'project',
    exportedAt: '2026-12-02T09:00:00Z',
    appVersion: '0.0.1',
    sender: { name: 'Vendor B', company: 'Vendor Ltd' },
  });
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  const f = new File([r.bytes.slice().buffer], name, { type: 'application/zip' });
  // jsdom's File has no arrayBuffer in some versions.
  if (typeof f.arrayBuffer !== 'function') f.arrayBuffer = () => Promise.resolve(r.bytes.slice().buffer);
  return f;
}

function vendor(): ProjectDoc {
  const doc = fixtureProject();
  doc.equipment[0]!.attachments.push({
    id: '0190a1b2-0000-7000-8000-000000000f09',
    loose: { description: 'Vendor internals', kg: 2300, bucket: 'empty' },
  });
  return doc;
}

afterEach(() => {
  cleanup();
  useProjectStore.getState().close();
});

describe('CompareDialog', () => {
  it('compares two package files and shows the changed equipment with its line', async () => {
    render(<CompareDialog onClose={() => {}} loadEnv={loadEnv} />);
    const dialog = screen.getByRole('dialog', { name: 'Compare two project files' });
    const run = within(dialog).getByRole('button', { name: 'Compare' }) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    const inputs = within(dialog).getAllByLabelText('Project file');
    expect(inputs).toHaveLength(2);
    await act(async () => {
      fireEvent.change(inputs[0]!, { target: { files: [file('EPC rev 0.tonnage.zip', fixtureProject())] } });
      fireEvent.change(inputs[1]!, { target: { files: [file('Vendor B.tonnage.zip', vendor())] } });
    });
    expect(run.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(run);
    });
    const result = await waitFor(() => within(dialog).getByTestId('compare-result'));
    expect(within(result).getByRole('status').textContent).toContain('1 changed');
    expect(
      within(result).getByText(/Vendor B · whole project, 2 equipment, from Vendor B, Vendor Ltd/),
    ).toBeTruthy();
    // The equipment grid lists V-101 as changed; the detail grid shows the added loose line.
    const grid = within(result).getByRole('grid', { name: 'Equipment, EPC rev 0 → Vendor B' });
    expect(within(grid).getByText('V-101')).toBeTruthy();
    expect(within(grid).queryByText('V-102')).toBeNull();
    const lines = within(result).getByRole('grid', { name: /^Changes by item/ });
    expect(within(lines).getByText('Added')).toBeTruthy();
    expect(within(lines).getByText('Vendor internals')).toBeTruthy();
  });

  it('offers the open project as a side and compares it against a package', async () => {
    useProjectStore.getState().open(fixtureProject());
    expect(selectDoc(useProjectStore.getState())).not.toBeNull();
    render(<CompareDialog onClose={() => {}} loadEnv={loadEnv} />);
    const dialog = screen.getByRole('dialog', { name: 'Compare two project files' });
    // To = the open project by default; From needs a file.
    const to = within(within(dialog).getByRole('group', { name: 'To' })).getByLabelText(
      'Source',
    ) as HTMLSelectElement;
    expect(to.value).toBe('open');
    const from = within(dialog).getByRole('group', { name: 'From' });
    await act(async () => {
      fireEvent.change(within(from).getByLabelText('Project file'), {
        target: { files: [file('Vendor.tonnage.zip', vendor())] },
      });
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Compare' }));
    });
    const result = await waitFor(() => within(dialog).getByTestId('compare-result'));
    expect(within(result).getByText(/To: open project Report fixture, as it is now/)).toBeTruthy();
    // Open project (without the vendor weight) against the vendor package: the line is removed going B ← A.
    expect(within(result).getByRole('status').textContent).toContain('1 changed');
  });

  it('shows the cost delta, in the cards currency, when both sides carry a rate card', async () => {
    // SYNTHETIC rate card in a made-up currency; the product ships no prices.
    const priced = (doc: ProjectDoc): ProjectDoc => {
      doc.settings.rateCard = {
        currency: 'XC',
        material: [],
        fabrication: [{ equipmentClass: 'vessel-horizontal', familyId: 'cs', ratePerKg: 4 }],
        extras: [],
      };
      return doc;
    };
    // V-101 gains a 2-off qty on the B side: fabrication of V-101 doubles, priced at 4 XC/kg on both sides.
    const b = priced(fixtureProject());
    b.equipment[0]!.qty = 2;
    render(<CompareDialog onClose={() => {}} loadEnv={loadEnv} />);
    const dialog = screen.getByRole('dialog', { name: 'Compare two project files' });
    const inputs = within(dialog).getAllByLabelText('Project file');
    // Second side is a file too: no project is open.
    await act(async () => {
      fireEvent.change(inputs[0]!, { target: { files: [file('A.tonnage.zip', priced(fixtureProject()))] } });
      fireEvent.change(inputs[1]!, { target: { files: [file('B.tonnage.zip', b)] } });
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Compare' }));
    });
    const result = await waitFor(() => within(dialog).getByTestId('compare-result'));
    const cost = within(result).getByRole('grid', { name: 'Cost of the compared equipment, A → B' });
    // The total row's change is positive and printed with the card's currency label.
    expect(within(cost).getAllByText(/^\+XC [\d,]+$/).length).toBeGreaterThan(0);
    const equipment = within(result).getByRole('grid', { name: 'Equipment, A → B' });
    expect(within(equipment).getByText('Cost change')).toBeTruthy();
    expect(within(equipment).getAllByText(/^\+XC [\d,]+$/)).toHaveLength(1);
  });

  it('tells the user when a file is not a package', async () => {
    render(<CompareDialog onClose={() => {}} loadEnv={loadEnv} />);
    const dialog = screen.getByRole('dialog', { name: 'Compare two project files' });
    const bad = new File([new Uint8Array([1, 2, 3])], 'bad.zip');
    if (typeof bad.arrayBuffer !== 'function')
      bad.arrayBuffer = () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer);
    const inputs = within(dialog).getAllByLabelText('Project file');
    await act(async () => {
      fireEvent.change(inputs[0]!, { target: { files: [bad] } });
      fireEvent.change(inputs[1]!, { target: { files: [bad] } });
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Compare' }));
    });
    const alert = await waitFor(() => within(dialog).getByRole('alert'));
    expect(alert.textContent).toMatch(/^From: Tonnage cannot read this file/);
  });
});
