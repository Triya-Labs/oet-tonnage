// `pnpm screenshots` for M8 R2 (ADR-0100): the Drafting sheet app shell — top bar, project tree, title-block
// equipment header, numbered tabs and status strip. Writes to screenshots/m8/r2/ (the M8 gallery path is owned by item Q).
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-r2 shell ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('button', { name: 'Open sample project', exact: true }).click();
      await expect(page.getByRole('tab', { name: 'Elements', exact: true })).toBeVisible();
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      await page.getByRole('button', { name: 'Skip tour' }).click();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m8/r2/shell-${size.width}x${size.height}-${theme}.png` });
      if (size.width <= 1366) {
        // At ≤1366 px the tree is an icon rail; the top-bar toggle opens it as a drawer.
        await page.getByRole('button', { name: 'Show project tree' }).click();
        await page.mouse.move(0, 0);
        await page.screenshot({
          path: `screenshots/m8/r2/shell-tree-drawer-${size.width}x${size.height}-${theme}.png`,
        });
      }
    });
  }
}
