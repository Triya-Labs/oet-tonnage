// `pnpm screenshots` for M7 item 3 (ADR-0086): the jacketed reactor form, and the Elements tab with the Jackets panel
// and the jacket in the sketch.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`reactor ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Polymer plant');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Jacketed reactor', exact: true }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('R-301');
      await dialog.getByRole('textbox', { name: /^Agitator\b/ }).fill('800');
      await dialog.getByRole('textbox', { name: /^Drive\b/ }).fill('450');
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-reactor-form-${size.width}x${size.height}-${theme}.png`,
      });

      await dialog.getByRole('button', { name: 'Create' }).click();
      const grid = page.getByRole('grid', { name: 'Jackets' });
      await grid.locator('[data-cell="0:9"]').click();
      await page.keyboard.type('980');
      await page.keyboard.press('Enter');
      await expect(grid.locator('[data-cell="0:12"]')).not.toHaveText('—');
      await expect(page.getByTestId('weight-operating').locator('dd')).toHaveAttribute('data-live', 'true');
      await grid.scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-reactor-jackets-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}

// ADR-0097: a dimple jacket with no kg/m², weighed from the preset.dimple sheet (M7 D1).
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`reactor dimple ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Polymer plant');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Jacketed reactor', exact: true }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('R-302');
      await dialog.getByRole('combobox', { name: 'Jacket', exact: true }).selectOption('dimple');
      await dialog.getByRole('button', { name: 'Create' }).click();
      const grid = page.getByRole('grid', { name: 'Jackets' });
      await expect(grid.locator('[data-cell="0:11"]')).not.toHaveText('—');
      await grid.locator('[data-cell="0:11"]').hover();
      await grid.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-reactor-dimple-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
