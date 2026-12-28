// `pnpm screenshots` for M6 item 12 (ADR-0072): the tank elevation sketch in the workbench, a supported cone
// roof tank with curb angle, two wind girders and a spiral stairway, and the same tank with a dome roof.
import { expect, test } from '@playwright/test';
import { tankPackage } from './tank-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`tank sketch ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
      const dialog = page.getByRole('dialog', { name: 'Open a project file' });
      await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await tankPackage());
      await dialog.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(dialog).toBeHidden();
      // Below 1500 px the live panel is a drawer behind its button.
      const toggle = page.getByRole('button', { name: 'Show live panel' });
      if (await toggle.isVisible()) await toggle.click();
      await expect(page.getByTestId('tank-sketch')).toBeVisible();
      await page.waitForTimeout(500); // the drawer settles
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/tank-sketch-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
