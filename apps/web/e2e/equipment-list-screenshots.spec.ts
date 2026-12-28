// Screenshots of the equipment list (M9 step 6, ADR-0140): empty, pasting, sizes, and weights beside the datasheet.
import { expect, test } from '@playwright/test';
import { twentyText } from '../src/list/twenty';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`equipment list ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      const shot = async (name: string) => {
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `screenshots/${name}-${size.width}x${size.height}-${theme}.png`,
          animations: 'disabled',
        });
      };
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByTestId('theme-toggle').click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 5000 })
        .catch(() => undefined);
      await shot('equipment-list-empty');
      await page.getByRole('button', { name: 'Paste from Excel' }).click();
      await page.getByLabel('Rows from Excel').fill(twentyText());
      await page.getByRole('button', { name: 'Next' }).click();
      await shot('equipment-list-paste');
      await page.getByRole('button', { name: 'Paste rows' }).click();
      await expect(page.getByRole('grid', { name: 'Equipment list' }).locator('tbody tr')).toHaveCount(20);
      await shot('equipment-list-sizes');
      await page.getByRole('button', { name: 'Weights and comparison' }).click();
      await shot('equipment-list-weights');
    });
  }
}
