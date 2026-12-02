// Tank elevation sketch (M6 item 12, ADR-0072): a tank package opened from the home screen shows the elevation
// sketch in the live panel, drawn from the kernel's tank geometry, and the sketch degrades with missing inputs.
import { expect, test, type Page } from '@playwright/test';
import { tankPackage } from './tank-fixture';

async function openTank(page: Page, over = {}) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Import package' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import package' });
  await dialog.getByLabel('Package file (.tonnage.zip)').setInputFiles(await tankPackage(over));
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog).toBeHidden();
}

test('tank-package-shows-elevation-sketch', async ({ page }) => {
  await openTank(page);
  const sketch = page.getByTestId('tank-sketch');
  await expect(sketch).toBeVisible();
  await expect(sketch).toHaveAttribute('aria-label', 'Elevation sketch of tank T-201');
  await expect(sketch.locator('[data-tank-part="course"]')).toHaveCount(5);
  await expect(sketch.locator('[data-tank-part="roof"]')).toHaveCount(1);
  await expect(sketch.locator('[data-tank-part="wind-girder"]')).toHaveCount(4); // two girders, both sides
  await expect(sketch.locator('[data-tank-part="stairs"]')).toHaveCount(1);
  await expect(page.locator('figcaption')).toContainText('ID 20000 mm');
});

test('tank-sketch-draws-a-stand-in-roof-without-a-slope', async ({ page }) => {
  await openTank(page, { roof: { type: 'cone-supported', thickness: 5 } });
  const roof = page.getByTestId('tank-sketch').locator('[data-tank-part="roof"]');
  await expect(roof).toHaveAttribute('data-schematic', 'true');
  await expect(page.locator('figcaption')).toContainText('enter the slope');
});
