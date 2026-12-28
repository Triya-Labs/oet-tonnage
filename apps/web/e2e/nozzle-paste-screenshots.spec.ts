// Screenshots of the nozzle schedule paste (M9 step 6, ADR-0141): the question about the projection, and the result.
import { expect, test } from '@playwright/test';
import { THIRTY_NOZZLES } from '../src/builders/thirty';
import { drumWithNozzleTab, pasteSchedule } from './nozzle-paste-steps';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`nozzle paste ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      const shot = async (name: string) => {
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `screenshots/${name}-${size.width}x${size.height}-${theme}.png`,
          animations: 'disabled',
        });
      };
      await page.setViewportSize(size);
      const grid = await drumWithNozzleTab(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      const dialog = await pasteSchedule(page, THIRTY_NOZZLES);
      await dialog.getByRole('radio', { name: /centreline of the vessel/ }).scrollIntoViewIfNeeded();
      await shot('nozzle-paste-question');
      await dialog.getByRole('button', { name: 'Paste rows' }).click();
      await expect(grid.locator('tbody tr')).toHaveCount(30);
      await shot('nozzle-paste-result');
    });
  }
}
