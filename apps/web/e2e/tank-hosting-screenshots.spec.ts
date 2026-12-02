// `pnpm screenshots` for M6 item 11 (ADR-0078): tank nozzles hosted by elevation (shell courses, roof, bottom) and
// tank insulation covering the shell only.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`tank hosting ${size.width}x${size.height} ${theme}`, async ({ page }) => {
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
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(dialog).toBeHidden();

      // Four nozzles: a low shell manway, a mid-shell nozzle, a roof nozzle and a bottom drain.
      await page.getByRole('tab', { name: 'Nozzles' }).click();
      const grid = page.getByRole('grid', { name: 'Nozzles' });
      const elevations = ['600', '7000', '12600', '-150'];
      for (const [i, elevation] of elevations.entries()) {
        await page.getByRole('button', { name: 'Add row' }).click();
        const cell = grid.locator(`[data-cell="${i}:14"]`);
        await cell.click();
        await page.keyboard.type(elevation);
        await page.keyboard.press('Enter');
      }
      await expect(grid.locator('[data-cell="3:13"]')).toHaveText(/^Bottom/);
      const live = page.getByTestId('weight-fabrication').locator('dd');
      await expect(live).toHaveAttribute('data-live', 'true');
      await expect(grid.locator('[data-cell="3:16"]')).not.toHaveText('—');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/tank-nozzles-${size.width}x${size.height}-${theme}.png` });

      await page.getByRole('tab', { name: 'Insulation/lining' }).click();
      await page.getByTestId('insulation-table').getByRole('button', { name: 'Add row' }).click();
      const covers = page.getByRole('grid', { name: 'Insulation', exact: true }).locator('[data-cell="0:0"]');
      await covers.click();
      await page.keyboard.type('Shell only');
      await page.keyboard.press('Enter');
      await expect(covers).toHaveText('Shell only');
      await expect(
        page.getByRole('grid', { name: 'Insulation', exact: true }).locator('[data-cell="0:8"]'),
      ).not.toHaveText('—');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/tank-insulation-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
