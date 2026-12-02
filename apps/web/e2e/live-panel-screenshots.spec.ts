// `pnpm screenshots` for M8 R4 (docs/UI-DESIGN.md §4): the live panel as a weight schedule.
// Writes to screenshots/m8/r4/ (the M8 gallery path is owned by item Q).
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-r4 live panel ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
      await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
      const dismiss = page.getByRole('button', { name: 'Dismiss' });
      if (await dismiss.isVisible()) await dismiss.click();
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const drawer = size.width <= 1366;
      if (drawer) await page.locator('button[aria-controls="project-tree"]').click();
      await page
        .getByRole('navigation', { name: 'Project tree' })
        .getByRole('button', { name: /\bV-101\b/ })
        .click();
      if (drawer) await page.keyboard.press('Escape');
      if (drawer) {
        await page.locator('button[aria-controls="live-panel"]').click();
        // The drawer slides in: wait until it sits fully inside the viewport.
        await expect(page.locator('#live-panel')).toBeInViewport({ ratio: 1 });
        await page.waitForTimeout(400);
      }
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      const ready = page.getByRole('button', { name: 'Dismiss' });
      if (await ready.isVisible()) await ready.click();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m8/r4/live-panel-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
