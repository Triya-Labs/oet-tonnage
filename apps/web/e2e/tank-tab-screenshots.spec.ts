// `pnpm screenshots` for M6 item 10 (ADR-0077): the tank quick-start, the Tank tab (shell, courses, bottom, roof),
// the lower tables (roof structure, curb angle, wind girders, access, liquids) and the tank sketch next to a hovered row.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`tank tab ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Tank farm T-201');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Tank' }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('T-201');
      await dialog.getByRole('combobox', { name: 'Roof' }).selectOption('cone-supported');
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/tank-quick-start-${size.width}x${size.height}-${theme}.png`,
      });
      await dialog.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('textbox', { name: 'Service' }).fill('Crude storage');

      // Fill the lower tables: curb angle (IS 803 prefill), a wind girder (IS 803 default), a spiral stairway.
      await page.getByRole('grid', { name: 'Curb angle' }).locator('[data-cell="0:0"]').click();
      await page.keyboard.press('Space');
      await page
        .getByRole('region', { name: 'Wind girders' })
        .getByRole('button', { name: 'Add row' })
        .click();
      await page.getByRole('grid', { name: 'Stairway or ladder' }).locator('[data-cell="0:1"]').click();
      await page.keyboard.press('Space');
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await expect(page.getByRole('grid', { name: 'Wind girders' }).locator('[data-cell="0:2"]')).toHaveText(
        /^IS 803/,
      );

      // Below 1500 px the live panel is a drawer behind its button.
      const toggle = page.getByRole('button', { name: 'Show live panel' });
      const drawer = await toggle.isVisible();
      await page.getByRole('grid', { name: 'Courses' }).locator('[data-cell="2:1"]').hover();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/tank-tab-${size.width}x${size.height}-${theme}.png` });

      // Supported cone: tick rafters, girders and columns (the IS 803 counts for 20 m: 32, 4, 5).
      const parts = page.getByRole('grid', { name: 'Roof structure' });
      for (const row of [0, 1, 2]) {
        await parts.locator(`[data-cell="${row}:1"]`).click();
        await page.keyboard.press('Space');
      }
      await expect(parts.locator('[data-cell="2:3"]')).toHaveText(/^5/);
      await page.getByRole('heading', { name: 'Roof structure' }).scrollIntoViewIfNeeded();
      await page.getByRole('grid', { name: 'Roof structure' }).scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.screenshot({ path: `screenshots/tank-roof-${size.width}x${size.height}-${theme}.png` });

      await page.getByRole('heading', { name: 'Wind girders' }).scrollIntoViewIfNeeded();
      await page.getByRole('grid', { name: 'Roof handrail' }).scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.screenshot({ path: `screenshots/tank-access-${size.width}x${size.height}-${theme}.png` });

      if (drawer) {
        await toggle.click();
        await expect(page.getByTestId('tank-sketch')).toBeVisible();
        await page.waitForTimeout(500);
        await page.mouse.move(0, 0);
        await page.screenshot({ path: `screenshots/tank-sketch-${size.width}x${size.height}-${theme}.png` });
      }
    });
  }
}
