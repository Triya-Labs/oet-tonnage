// `pnpm screenshots` for M6 item 5 follow-up (ADR-0073): the roof plan of a supported cone (32 rafters, 4 girders,
// 5 columns) under the elevation sketch, with the girders hovered.
import { expect, test } from '@playwright/test';
import { TANK_ROOF_STRUCTURE, tankPackage } from './tank-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`tank roof plan ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
      const dialog = page.getByRole('dialog', { name: 'Open a project file' });
      await dialog
        .getByLabel('Project file (.tonnage.zip)')
        .setInputFiles(await tankPackage(TANK_ROOF_STRUCTURE));
      await dialog.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(dialog).toBeHidden();
      // Below 1500 px the live panel is a drawer behind its button.
      const toggle = page.getByRole('button', { name: 'Show live panel' });
      if (await toggle.isVisible()) await toggle.click();
      await expect(page.getByTestId('tank-sketch')).toBeVisible();
      await page.waitForTimeout(500); // the drawer settles
      const plan = page.getByTestId('tank-roof-plan');
      await plan.scrollIntoViewIfNeeded();
      await plan.locator('[data-plan-part="girders"]').dispatchEvent('mouseover');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/tank-roof-plan-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
