// M7 item 1 (ADR-0083): the Storage sphere template makes the sphere-storage reference case from its defaults
// (12 000 × 40 on 8 ISHB 450 columns, equator 8540, ISA 100X100X10 bracing); column count and equator height follow
// the shell size until typed; the columns and bracing stay editable on the Supports tab, weighed by the kernel.
import { expect, test } from '@playwright/test';

test('sphere-template-to-five-weights-and-editable-columns', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Storage sphere', exact: true }).check({ force: true });

  const columns = dialog.getByRole('textbox', { name: 'Columns' });
  const equator = dialog.getByRole('textbox', { name: /Equator height/ });
  await expect(columns).toHaveValue('8');
  await expect(equator).toHaveValue('8540');
  // ID 20 000 × 40 → OD 20 080: π × 20 080 / 5000 = 12.6 → 14 columns; equator 10 040 + 2500 = 12 540.
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('20000');
  await expect(columns).toHaveValue('14');
  await expect(equator).toHaveValue('12540');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('12000');
  await expect(columns).toHaveValue('8');
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('TK-501');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();

  // sphere-storage/README.md: steel 150 805.525 kg × 1.18 (Datasheet) = 177 950.52 kg = 177.95 t; site hydrotest
  // + water 904 778.684 kg = 1 082 729.20 kg = 1082.73 t (no operating liquid in the template).
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await expect(page.getByTestId('weight-fabrication').locator('dd span').first()).toHaveText(/^177.95/);
  await expect(page.getByTestId('weight-siteHydro').locator('dd span').first()).toHaveText(/^1\s?082.73/);

  await page.getByRole('tab', { name: 'Supports' }).click();
  const panel = page.getByRole('region', { name: 'Sphere columns and bracing' });
  // Columns 8 × 87.2 kg/m × 8.540 m = 5957.504 kg (shown 5958); bracing 16 × 14.9 × 7.7566607 = 1849.188 kg.
  await expect(panel.getByTestId('sphere-weight-columnsWeight')).toContainText('5958');
  await expect(panel.getByTestId('sphere-weight-bracingWeight')).toContainText('1849');
  // 6 columns: 6 × 87.2 × 8.540 = 4468.128 kg.
  await panel.getByRole('textbox', { name: 'Columns' }).fill('6');
  await expect(panel.getByTestId('sphere-weight-columnsWeight')).toContainText('4468');
  // A blank bracing section removes the bracing.
  await panel.getByRole('combobox', { name: 'Bracing section' }).fill('');
  await expect(panel.getByTestId('sphere-weight-bracingWeight')).toContainText('—');
});
