// M7 item 8 (ADR-0091): the rate card editor in the Settings tab. Synthetic rates in a made-up currency only.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openSettings(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Settings' }).click();
  return page.getByTestId('rate-card');
}

test('create-empty-rate-card-edit-paste-csv-and-remove', async ({ page }) => {
  const section = await openSettings(page);
  await expect(section).toContainText('no rate card');

  // The label is free but required.
  await section.getByRole('button', { name: 'Create empty rate card' }).click();
  await expect(section.getByText('Type a currency label first.')).toBeVisible();
  await section.getByRole('textbox', { name: 'Currency label' }).fill('XC');
  await section.getByRole('textbox', { name: 'Currency label' }).press('Enter');
  await expect(section).toContainText('0 rates in this card');

  // Paste CSV into the material block: family by name, form, optional spec, synthetic rate.
  const csv = section.getByRole('form', { name: 'Paste CSV' });
  await csv
    .getByRole('textbox', { name: 'CSV rows' })
    .fill('family,form,spec,rate\nCarbon steel,plate,,1.5\nCarbon steel,pipe,,2');
  await csv.getByRole('button', { name: 'Add rows' }).click();
  await expect(csv).toContainText('Imported 2 rows.');
  const material = section.getByRole('grid', { name: 'Material rates' });
  await expect(material.getByRole('row')).toHaveCount(3);

  // A bad line imports nothing and says which line.
  await csv.getByRole('textbox', { name: 'CSV rows' }).fill('Carbon steel,plate,,1\nNo such family,plate,,2');
  await csv.getByRole('button', { name: 'Add rows' }).click();
  await expect(csv).toContainText('Line 2: Material family "No such family" is not recognised.');
  await expect(material.getByRole('row')).toHaveCount(3);

  // Extras: percentage typed in percent.
  await csv.getByLabel('Block').selectOption('extras');
  await csv.getByRole('textbox', { name: 'CSV rows' }).fill('Overhead and profit,percent,10 %,project');
  await csv.getByRole('button', { name: 'Add rows' }).click();
  const extras = section.getByRole('grid', { name: 'Lump sums and percentages' });
  await expect(extras.locator('[data-cell="0:2"]')).toHaveText('10 %');

  // Edit a rate in the table by keyboard.
  const rate = material.locator('[data-cell="0:3"]');
  await rate.click();
  await page.keyboard.type('1.75');
  await page.keyboard.press('Enter');
  await expect(rate).toHaveText('1.75');

  // A repeated key is flagged on the repeat.
  await csv.getByLabel('Block').selectOption('material');
  await csv.getByRole('textbox', { name: 'CSV rows' }).fill('cs,plate,,9');
  await csv.getByRole('button', { name: 'Add rows' }).click();
  await expect(section).toContainText('4 rates in this card');
  await expect(material.getByText('Repeats an earlier row').first()).toBeAttached();

  const results = await new AxeBuilder({ page }).include('[data-testid="rate-card"]').analyze();
  expect(results.violations).toEqual([]);

  // Remove and undo.
  await section.getByRole('button', { name: 'Remove rate card' }).click();
  await expect(section).toContainText('no rate card');
  await page.keyboard.press('Control+z');
  await expect(section.getByRole('textbox', { name: 'Currency label' })).toHaveValue('XC');
});

test('currency-label-is-free-text-and-cannot-be-emptied', async ({ page }) => {
  const section = await openSettings(page);
  await section.getByRole('textbox', { name: 'Currency label' }).fill('credits');
  await section.getByRole('button', { name: 'Create empty rate card' }).click();
  const label = section.getByRole('textbox', { name: 'Currency label' });
  await label.fill('');
  await expect(section.getByText('A rate card needs a currency label.')).toBeVisible();
  await label.fill('Rs');
  await expect(section.getByText('A rate card needs a currency label.')).toHaveCount(0);
});
