// `pnpm screenshots` for M5 item 8: the exchanger quick-start, the Exchanger tab (TEMA selector and tubesheet
// layout preview) and its tables.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`exchanger ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Exchanger' }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('E-101');
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/exchanger-quick-start-${size.width}x${size.height}-${theme}.png`,
      });
      await dialog.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('textbox', { name: 'Service' }).fill('Feed / effluent exchanger');

      await page.getByRole('tab', { name: 'Exchanger' }).click();
      const tubes = page.getByRole('grid', { name: 'Tubes' });
      await expect(tubes.locator('[data-cell="0:9"]')).toHaveText(/^\d+/);
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByTestId('weight-bundle').locator('dd')).toHaveAttribute('data-live', 'true');
      await page.screenshot({ path: `screenshots/exchanger-tab-${size.width}x${size.height}-${theme}.png` });

      await page.getByRole('heading', { name: 'Baffles' }).scrollIntoViewIfNeeded();
      await page.getByRole('grid', { name: 'Bundle hardware' }).scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.screenshot({
        path: `screenshots/exchanger-tables-${size.width}x${size.height}-${theme}.png`,
      });

      // Elements tab: tube-side volume, per-side test water and the bundle items as displacers.
      await page.getByRole('tab', { name: 'Elements' }).click();
      await expect(page.getByTestId('liquids-full-volume-tube')).toHaveText(/^\d/);
      await page.getByTestId('liquids-full-volume').scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.screenshot({
        path: `screenshots/exchanger-liquids-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
