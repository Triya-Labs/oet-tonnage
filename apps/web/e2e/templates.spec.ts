// M7 T0 (ADR-0081): the template picker lists every registered template; the Custom template makes a lump-weight
// equipment whose five weights are the kernel's (lump × the Datasheet allowance), editable afterwards on the Lump weights
// tab; a vessel preset opens the vessel form on its own defaults.
import { expect, test, type Page } from '@playwright/test';

async function openDialog(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('picker-lists-every-template', async ({ page }) => {
  const dialog = await openDialog(page);
  await expect(dialog.getByRole('radio')).toHaveCount(13 + 2); // 13 templates + the Vertical / Horizontal radios
  for (const name of [
    'Vessel',
    'Exchanger',
    'Kettle reboiler',
    'Tank',
    'Stack',
    'KO drum',
    'Filter housing',
    'Storage sphere',
    'Jacketed reactor',
    'Silo / hopper',
    'Hairpin / double pipe',
    'Custom',
    'My templates',
  ]) {
    await expect(dialog.getByRole('radio', { name, exact: true })).toHaveCount(1);
  }
});

test('custom-lump-to-five-weights', async ({ page }) => {
  const dialog = await openDialog(page);
  await dialog.getByRole('radio', { name: 'Custom', exact: true }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('AC-101');
  // Nothing weighed yet: Create reports it.
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter a weight for at least one bucket.');
  await dialog.getByRole('textbox', { name: /^Fabrication/ }).fill('14200');
  await dialog.getByRole('textbox', { name: /^Empty/ }).fill('14200');
  await dialog.getByRole('textbox', { name: /^Operating/ }).fill('15650');
  await dialog.getByRole('textbox', { name: /^Shop hydrotest/ }).fill('17100');
  await dialog.getByRole('textbox', { name: /^Site hydrotest/ }).fill('17100');
  await dialog.getByRole('textbox', { name: 'Notes' }).fill('Vendor budget quote rev 0');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();

  // Datasheet maturity: lump × 1.18 (reference case custom-lump) → 16 756 kg = 16.76 t, 20 178 kg = 20.18 t.
  await expect(page.getByRole('tab', { name: 'Lump weights' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await expect(page.getByTestId('weight-fabrication').locator('dd span').first()).toHaveText(/^16.76/);
  await expect(page.getByTestId('weight-siteHydro').locator('dd span').first()).toHaveText(/^20.18/);
  await expect(page.getByTestId('custom-total-fabrication')).toContainText('16760');

  // Edit a lump on the tab: operating 15 650 → 16 650 kg → 16 650 × 1.18 = 19 647 kg = 19.65 t.
  await page.getByRole('textbox', { name: /^Operating/ }).fill('16650');
  await expect(page.getByTestId('weight-operating').locator('dd span').first()).toHaveText(/^19.65/);
  // Ctrl+Z (outside a text field) puts it back.
  await page.getByRole('tab', { name: 'Lump weights' }).focus();
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('weight-operating').locator('dd span').first()).toHaveText(/^18.47/);
});

test('vessel-preset-opens-on-its-own-defaults', async ({ page }) => {
  const dialog = await openDialog(page);
  await dialog.getByRole('radio', { name: 'KO drum', exact: true }).check({ force: true });
  await expect(dialog.getByRole('radio', { name: 'Horizontal' })).toBeChecked();
  await expect(dialog.getByRole('textbox', { name: /Inside diameter/ })).toHaveValue('2400');
  await expect(dialog.getByRole('combobox', { name: 'Support' })).toHaveValue('saddles');
  await dialog.getByRole('radio', { name: 'Filter housing', exact: true }).check({ force: true });
  await expect(dialog.getByRole('textbox', { name: /Inside diameter/ })).toHaveValue('600');
  await expect(dialog.getByRole('combobox', { name: 'Support' })).toHaveValue('legs');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('grid', { name: 'Elements' })).toBeVisible();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
});
