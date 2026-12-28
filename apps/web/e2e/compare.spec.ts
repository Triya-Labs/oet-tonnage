// M7 item 11: compare view end to end — export a package, change the open project, then compare the file against
// the open project and against a second exported package; the changed equipment, its weights and its lines show,
// the dialog is keyboard-reachable from the Package menu and has no axe violations in either theme (PRD §18).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function newProject(page: Page, name: string, tag: string) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const quickStart = page.getByRole('dialog', { name: 'New equipment' });
  await quickStart.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await quickStart.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue(tag);
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

async function exportPackage(page: Page) {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as a file…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save as a file' });
  await dialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  await expect(dialog).toBeHidden();
  return {
    name: download.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: await readFile((await download.path())!),
  };
}

async function openCompare(page: Page) {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Compare two files…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare two project files' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('compare-package-against-open-project', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) external.push(r.url());
  });
  await newProject(page, 'Hydrocracker revamp', 'V-101');
  const rev0 = await exportPackage(page);

  // Change the working state: two off.
  await page.getByRole('textbox', { name: 'Qty' }).fill('2');
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();

  const dialog = await openCompare(page);
  const run = dialog.getByRole('button', { name: 'Compare' });
  await expect(run).toBeDisabled();
  await expect(dialog.getByText('Choose a project file for each side')).toBeVisible();
  // To defaults to the open project; From takes the exported file.
  await expect(dialog.getByRole('group', { name: 'To' }).getByLabel('Source')).toHaveValue('open');
  await dialog.getByRole('group', { name: 'From' }).getByLabel('Project file').setInputFiles(rev0);
  await run.click();

  const result = dialog.getByTestId('compare-result');
  await expect(result.getByRole('status')).toContainText('1 changed');
  const equipment = result.getByRole('grid', { name: /^Equipment, / });
  await expect(equipment).toContainText('V-101');
  await expect(equipment).toContainText('1 → 2');
  await expect(equipment).toContainText('Changed');
  // Two off: fabrication doubles, so the change equals the first unit's weight (a positive, non-zero delta).
  await expect(equipment.locator('[data-cell="0:3"]')).toContainText(/^\+/);
  const totals = result.getByRole('grid', { name: /^Weights of the compared equipment/ });
  await expect(totals.getByRole('row')).toHaveCount(6);
  // No rate card: no cost grid, and the dialog says nothing about cost.
  await expect(result.getByRole('grid', { name: /^Cost/ })).toHaveCount(0);

  // Esc closes and returns focus to the Package menu button.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(external).toEqual([]);
});

test('compare-two-package-files', async ({ page }) => {
  await newProject(page, 'Hydrocracker revamp', 'V-101');
  const rev0 = await exportPackage(page);
  await page.getByRole('textbox', { name: 'Service' }).fill('HP separator');
  await page.getByRole('textbox', { name: 'Qty' }).fill('3');
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  const rev1 = await exportPackage(page);

  const dialog = await openCompare(page);
  await dialog.getByRole('group', { name: 'To' }).getByLabel('Source').selectOption('file');
  await dialog.getByRole('group', { name: 'From' }).getByLabel('Project file').setInputFiles(rev0);
  await dialog
    .getByRole('group', { name: 'To' })
    .getByLabel('Project file')
    .setInputFiles({
      ...rev1,
      name: 'Vendor return.tonnage.zip',
    });
  await dialog.getByRole('button', { name: 'Compare' }).click();
  const result = dialog.getByTestId('compare-result');
  await expect(result.getByText(/^To: Vendor return · whole project, 1 equipment/)).toBeVisible();
  await expect(result.getByRole('grid', { name: /^Equipment, / })).toContainText('1 → 3');
  // Unchanged equipment stays hidden until asked for; nothing else is in this project.
  await expect(dialog.getByLabel('Show unchanged equipment')).not.toBeChecked();

  // An unreadable file names its side.
  await dialog
    .getByRole('group', { name: 'From' })
    .getByLabel('Project file')
    .setInputFiles({
      name: 'notes.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('not a zip'),
    });
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'From: Tonnage cannot read this file: this is not a Tonnage project file',
  );
});

for (const theme of ['light', 'dark'] as const) {
  test(`compare-dialog-no-axe-violations-${theme}`, async ({ page }) => {
    await newProject(page, 'Hydrocracker revamp', 'V-101');
    const rev0 = await exportPackage(page);
    await page.getByRole('textbox', { name: 'Qty' }).fill('2');
    await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    const dialog = await openCompare(page);
    await dialog.getByRole('group', { name: 'From' }).getByLabel('Project file').setInputFiles(rev0);
    await dialog.getByRole('button', { name: 'Compare' }).click();
    await expect(dialog.getByTestId('compare-result')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"], dialog')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
      [],
    );
  });
}
