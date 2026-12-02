// `pnpm screenshots` for M8 item K (ADR-0106/0107): a column quick-started on a ring girder, its Supports tab with
// the girder row and the girder on the sketch.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`ring girder ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Column structure');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-701');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('8000');
      await dialog.getByRole('combobox', { name: 'Support' }).selectOption({ label: 'Ring girder' });
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m8-ring-girder-quick-start-${size.width}x${size.height}-${theme}.png`,
      });
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('tab', { name: 'Supports' }).click();
      const supports = page.getByRole('grid', { name: 'Supports' });
      await expect(supports.locator('[data-cell="0:0"]')).toHaveText('Ring girder support');
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m8-ring-girder-supports-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
