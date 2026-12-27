// M4 item 4: "install-pack-overrides-support-defaults". A standard pack installs from a file in Settings →
// Standard packs, the open project uses it, and its table replaces the built-in saddle default, so the saddle
// weight drops; unticking Use restores the default; the pack stays installed after a reload (PRD §12.5,
// ROADMAP M4 acceptance, ADR-0053). Every number is the kernel's.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { csvPackFiles, packFile } from './packs-fixture';

async function quickStartDrum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await expect(dialog.getByRole('combobox', { name: 'Support' })).toHaveValue('saddles');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
}

const packRow = (page: Page, text: string) =>
  page.getByRole('grid', { name: 'Installed standard packs' }).getByRole('row').filter({ hasText: text });

test('install-pack-overrides-support-defaults', async ({ page }) => {
  await quickStartDrum(page);
  await page.getByRole('tab', { name: 'Supports' }).click();
  const grid = page.getByRole('grid', { name: 'Supports' });
  await expect(grid.locator('[data-cell="0:0"]')).toHaveText('Saddle set');
  // The cell's first span is the shown weight; the second is its basis tooltip.
  const weight = grid.locator('[data-cell="0:5"] span').first();
  await expect(weight).not.toHaveText('—');
  const builtIn = (await weight.textContent())!;

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Manage packs…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Standard packs' });
  await expect(dialog.getByText(/No packs installed/)).toBeVisible();
  await dialog.getByTestId('packs-install-input').setInputFiles(packFile());
  await expect(dialog.getByTestId('packs-notice')).toHaveText(
    'Installed ACME saddle standard v1.0.0; the open project now uses it.',
  );
  await expect(packRow(page, 'acme-saddles')).toContainText('Used by project');
  await expect(packRow(page, 'acme-saddles')).toContainText('Tables 1 · parts 1');
  const axe = await new AxeBuilder({ page }).include('dialog').analyze();
  expect(axe.violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Close' }).click();

  // The pack's arc table replaces the built-in one: narrower webs and base plates, a lighter saddle set.
  const kg = async () => Number((await weight.textContent())!.replace(/[^\d.]/g, '') || NaN);
  await expect.poll(kg).toBeLessThan(Number(builtIn.replace(/[^\d.]/g, '')));

  // Untick Use (Space on the Use cell): back to the built-in default.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Manage packs…' }).click();
  await packRow(page, 'acme-saddles').getByRole('gridcell').first().click();
  await page.keyboard.press('Space');
  await expect(packRow(page, 'acme-saddles')).toContainText('Installed');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(weight).toHaveText(builtIn);

  // Installed packs are kept in this browser.
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-packs-counts')).toHaveText('Installed 1');
});

test('package-carries-the-pack-it-uses', async ({ page, browser }) => {
  await quickStartDrum(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Manage packs…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Standard packs' });
  await dialog.getByTestId('packs-install-input').setInputFiles(packFile());
  await expect(dialog.getByTestId('packs-notice')).toContainText('the open project now uses it');
  await dialog.getByRole('button', { name: 'Close' }).click();
  const fabrication = page.getByTestId('weight-fabrication').locator('dd');
  await expect(fabrication).toHaveAttribute('data-live', 'true');
  const weight = await fabrication.textContent();

  await page.getByRole('button', { name: 'Package', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Export package…' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export package' });
  await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Export' }).click(),
  ]);
  const zip = await download.path();

  // Another machine with no packs: the import says it will install the pack, and the weights match.
  const other = await browser.newContext();
  const vendor = await other.newPage();
  await vendor.goto('/');
  await vendor.getByRole('main').getByRole('button', { name: 'Import package' }).click();
  const importDialog = vendor.getByRole('dialog', { name: 'Import package' });
  await importDialog.getByLabel('Package file (.tonnage.zip)').setInputFiles(zip!);
  await expect(importDialog.getByTestId('import-packs')).toHaveText(
    'Standard packs in the package that are not installed here will be installed: ACME saddle standard v1.0.0.',
  );
  await importDialog.getByRole('button', { name: 'Import' }).click();
  await expect(importDialog).toBeHidden();
  const vendorFab = vendor.getByTestId('weight-fabrication').locator('dd');
  await expect(vendorFab).toHaveAttribute('data-live', 'true');
  await expect(vendorFab).toHaveText(weight!);
  await vendor.getByRole('button', { name: 'Settings' }).click();
  await expect(vendor.getByTestId('settings-packs-counts')).toHaveText('Installed 1');
  await other.close();
});

// #84: a pack whose tables are CSV files installs when its .json and CSV files are picked together; the CSV
// table replaces the built-in arc table as the inline one does.
test('install-pack-with-csv-tables', async ({ page }) => {
  await quickStartDrum(page);
  await page.getByRole('tab', { name: 'Supports' }).click();
  const weight = page.getByRole('grid', { name: 'Supports' }).locator('[data-cell="0:5"] span').first();
  await expect(weight).not.toHaveText('—');
  const builtIn = Number((await weight.textContent())!.replace(/[^\d.]/g, ''));

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Manage packs…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Standard packs' });
  // Only the .json: the missing CSV file is named.
  await dialog.getByTestId('packs-install-input').setInputFiles(csvPackFiles()[0]!);
  await expect(dialog.getByTestId('packs-notice')).toContainText(
    'names CSV file(s) that were not picked: tables/saddle_arcs.csv',
  );
  await dialog.getByTestId('packs-install-input').setInputFiles(csvPackFiles());
  await expect(dialog.getByTestId('packs-notice')).toHaveText(
    'Installed ACME saddle standard v1.0.0; the open project now uses it.',
  );
  await expect(packRow(page, 'acme-saddles')).toContainText('Tables 1 · parts 1');
  await dialog.getByRole('button', { name: 'Close' }).click();
  const kg = async () => Number((await weight.textContent())!.replace(/[^\d.]/g, '') || NaN);
  await expect.poll(kg).toBeLessThan(builtIn);
});
