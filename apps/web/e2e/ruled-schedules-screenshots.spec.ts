// `pnpm screenshots` for M8 R3 (ADR-0100): tables as ruled schedules. Elements, Nozzles and Internals tabs with a
// focused cell, 1366×768 and 1920×1080, light and dark. Writes to screenshots/m8/r3/.
import { expect, test, type Page } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function newVessel(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('1800');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('24000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('14');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-r3 schedules ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await newVessel(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const shot = async (name: string) => {
        await page.mouse.move(0, size.height - 1);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `screenshots/m8/r3/${name}-${size.width}x${size.height}-${theme}.png`,
        });
      };

      await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:2"]').click();
      await shot('elements');
      await page.getByRole('tab', { name: /Nozzles/ }).click();
      const nozzles = page.getByRole('grid', { name: 'Nozzles' });
      for (let i = 0; i < 3; i++) {
        await page.getByRole('button', { name: 'Add row' }).first().click();
      }
      await nozzles.locator('[data-cell="1:0"]').click();
      await shot('nozzles');
      await page.getByRole('tab', { name: /Internals/ }).click();
      await shot('internals');
    });
  }
}
