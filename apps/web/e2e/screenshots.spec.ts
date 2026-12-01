// `pnpm screenshots` writes the set every UI PR attaches (docs/UI-DESIGN.md §7) to apps/web/screenshots/.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`workbench ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      // A project with two equipment, so the tree, header, tabs and live panel show their wired state.
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      await page.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await page.getByRole('textbox', { name: 'Service' }).fill('Debutaniser');
      await page.getByRole('combobox', { name: 'Maturity' }).selectOption('preliminary');
      await page.getByRole('tab', { name: 'Nozzles' }).click();
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.mouse.move(size.width / 2, size.height / 2); // no hover state on the toggle
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/workbench-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
