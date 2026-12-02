// M7 item 2 (ADR-0084): the silo / hopper template makes a hopper-cone silo on legs whose stored material fills from
// the outlet at its bulk density; the liquids panel speaks of stored material; every number is the kernel's.
import { expect, test, type Page } from '@playwright/test';

async function siloDialog(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Silo / hopper', exact: true }).check({ force: true });
  return dialog;
}

test('silo-quick-start-to-stored-material', async ({ page }) => {
  const dialog = await siloDialog(page);
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('S-401');
  // 60° hopper from 4000 to 400: (4000 − 400)/2 × tan 60° = 3117.7 mm; full = 3117.7 + 8000 = 11 117.7 mm (shown to 1 mm).
  await expect(dialog.getByTestId('silo-summary')).toContainText('Hopper height 3118 mm');
  await expect(dialog.getByTestId('silo-summary')).toContainText('fill level 11118 mm');
  await dialog.getByRole('textbox', { name: 'Stored material' }).fill('Cement');
  await dialog.getByRole('textbox', { name: /^Bulk density/ }).fill('1200');
  // Out-of-range input is caught on the field.
  await dialog.getByRole('textbox', { name: /^Hopper angle/ }).fill('95');
  await expect(dialog.getByText('Must be more than 0° and less than 90°.')).toBeVisible();
  await dialog.getByRole('textbox', { name: /^Hopper angle/ }).fill('60');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();

  // Cone, shell and flat roof in the element stack; the live weights come from the kernel.
  const elements = page.getByRole('grid', { name: 'Elements' });
  await expect(elements.getByRole('row')).toHaveCount(4); // header + 3
  await expect(page.getByTestId('weight-operating').locator('dd')).toHaveAttribute('data-live', 'true');

  const panel = page.getByTestId('liquids-panel');
  await expect(panel.getByRole('heading', { name: 'Stored material and hydrotest' })).toBeVisible();
  const stored = panel.getByRole('grid', { name: 'Stored material' });
  await expect(stored.getByRole('columnheader', { name: /Bulk density/ })).toBeVisible();
  await expect(stored.locator('[data-cell="0:3"]')).toHaveText('1200');
  await expect(stored.locator('[data-cell="0:6"]')).toHaveText('Cement');
  // Full: (4.6141834 + 32)π m³ = 115.027 m³ × 1200 = 138 032 kg.
  await expect(stored.locator('[data-cell="0:4"]')).toHaveText(/^115\.0/);
  await expect(stored.locator('[data-cell="0:5"]')).toHaveText(/138\D?03[12]/);
});

test('silo-flat-bottom-disables-the-hopper-fields', async ({ page }) => {
  const dialog = await siloDialog(page);
  await dialog.getByRole('combobox', { name: 'Bottom' }).selectOption('flat');
  await expect(dialog.getByRole('textbox', { name: /^Hopper angle/ })).toBeDisabled();
  await expect(dialog.getByRole('textbox', { name: /^Outlet ID/ })).toBeDisabled();
  await expect(dialog.getByTestId('silo-summary')).toContainText('Hopper height 0');
  await dialog.getByRole('combobox', { name: 'Support' }).selectOption('skirt');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  // Skirt, flat bottom, shell, flat roof.
  await expect(page.getByRole('grid', { name: 'Elements' }).getByRole('row')).toHaveCount(5);
});
