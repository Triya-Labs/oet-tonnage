// `pnpm screenshots` for M8 R1 (ADR-0101): Drafting sheet tokens and Plex type on the existing layout. Components
// keep their old geometry until R2–R7, so this set shows colour, type and the token-level changes only.
// Writes to screenshots/m8/r1/ (the M8 gallery path is owned by item Q).
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-r1 tokens ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m8/r1/home-${size.width}x${size.height}-${theme}.png` });

      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('1800');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('24000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('14');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
      await dialog.getByRole('textbox', { name: /Insulation thickness/ }).fill('50');
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m8/r1/quick-start-${size.width}x${size.height}-${theme}.png`,
      });
      await dialog.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('textbox', { name: 'Service' }).fill('Debutaniser');
      await page.getByRole('combobox', { name: 'Design stage' }).selectOption('preliminary');
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="2:2"]').hover();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m8/r1/workbench-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
