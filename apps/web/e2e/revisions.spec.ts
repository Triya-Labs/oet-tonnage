// M3 item 9: revisions end to end — issue a revision, see it listed with its hash verified, print it (the PDF
// carries the revision's content hash), compare it with the working state, and find it again after a reload.
// Issuing is a checkpoint: undo cannot take an issued revision back (ADR-0033).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function projectWithEquipment(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  // A vessel from the quick-start dialog (M3.3) with its defaults, so the revision carries real lines.
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const quickStart = page.getByRole('dialog', { name: 'New equipment' });
  await quickStart.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await quickStart.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-101');
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

async function openRevisions(page: Page) {
  await page.getByRole('button', { name: /^Revisions/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Revisions · V-101' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('issue-revision-print-and-compare', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) external.push(r.url());
  });
  await projectWithEquipment(page);
  const rev = page.locator('[class*="readonly"]').filter({ hasText: 'Rev' });
  await expect(rev).toContainText('A');

  let dialog = await openRevisions(page);
  await expect(dialog.getByRole('textbox', { name: 'Rev', exact: true })).toBeFocused();
  await expect(dialog.getByText(/No revision issued yet/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Issue rev A' }).click();
  await expect(dialog.getByText('Required.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Engineer');
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('For enquiry');
  await dialog.getByRole('button', { name: 'Issue rev A' }).click();
  await expect(dialog.getByRole('status').first()).toContainText('Rev A issued. Working rev is now B.');

  const list = dialog.getByRole('grid', { name: 'Issued revisions of V-101' });
  await expect(list.getByRole('row')).toHaveCount(2);
  await expect(list).toContainText('For enquiry');
  await expect(list).toContainText('Verified');
  // The full hash is the hash cell's basis tooltip.
  const tip = await list.locator('[data-cell="0:7"] [role="tooltip"]').textContent();
  const hash = /sha256-[0-9a-f]{64}/.exec(tip ?? '')?.[0] ?? '';
  expect(hash).toMatch(/^sha256-[0-9a-f]{64}$/);

  // The revision's PDF: rev A in the file name and its content hash as the PDF file id.
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Weight report (PDF)' }).click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/V-101-WT-A\.pdf$/);
  const pdf = (await readFile((await dl.path())!)).toString('latin1');
  expect(pdf.startsWith('%PDF-')).toBe(true);
  const hex = hash.slice(7, 39).toUpperCase();
  expect(pdf).toContain(`/ID [ <${hex}> <${hex}> ]`);

  // Undo stops at the issue.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /^Revisions/ })).toBeFocused();
  await expect(page.getByRole('button', { name: /^Revisions/ })).toContainText('1 issued');
  await expect(rev).toContainText('B');
  await expect(page.getByRole('button', { name: 'Undo (Ctrl+Z)' })).toBeDisabled();

  // Change the working state and compare.
  await page.getByRole('textbox', { name: 'Qty' }).fill('2');
  dialog = await openRevisions(page);
  await expect(dialog.getByRole('combobox', { name: 'To', exact: true })).toHaveValue('working');
  await expect(dialog.getByText(/^Inputs changed: qty\./)).toBeVisible();
  await expect(dialog.getByRole('grid', { name: 'Weights per unit, Rev A → B (working)' })).toBeVisible();

  // Issue B, then reload: both revisions are stored and still verify.
  await dialog.getByRole('button', { name: 'Issue rev B' }).click();
  await expect(dialog.getByRole('status').first()).toContainText('Rev B issued. Working rev is now C.');
  await expect(dialog.getByRole('combobox', { name: 'From', exact: true })).toHaveValue(/.+/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  await page.reload();
  dialog = await openRevisions(page);
  const reloaded = dialog.getByRole('grid', { name: 'Issued revisions of V-101' });
  await expect(reloaded.getByRole('row')).toHaveCount(3);
  await expect(reloaded.getByText('Verified')).toHaveCount(2);
  // The person is remembered for the next revision.
  await expect(dialog.getByRole('textbox', { name: 'Prepared by' })).toHaveValue('A. Engineer');
  expect(external).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`revisions-dialog-no-axe-violations-${theme}`, async ({ page }) => {
    await projectWithEquipment(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    const dialog = await openRevisions(page);
    await dialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Engineer');
    await dialog.getByRole('button', { name: 'Issue rev A' }).click();
    await expect(
      dialog.getByRole('grid', { name: 'Issued revisions of V-101' }).getByRole('row'),
    ).toHaveCount(2);
    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
      [],
    );
  });
}
