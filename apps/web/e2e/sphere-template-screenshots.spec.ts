// `pnpm screenshots` for M7 item 1 (ADR-0083): the Storage sphere form and the sphere columns panel on Supports.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`sphere template ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('LPG storage');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Storage sphere', exact: true }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('TK-501');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-sphere-quick-start-${size.width}x${size.height}-${theme}.png`,
      });

      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await page.getByRole('tab', { name: 'Supports' }).click();
      await expect(page.getByTestId('sphere-weight-columnsWeight')).toContainText('5958');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-sphere-supports-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
