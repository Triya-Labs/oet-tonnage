// `pnpm screenshots` for M9 step 7 (ADR-0144, ADR-0145): My parts in the data book, My data in Settings with a company
// standard, and a custom part that takes its sizes from a table.
import { expect, test } from '@playwright/test';

test.use({ deviceScaleFactor: 2 });
const V1 = '../../reference-cases/fixtures/v1.0';

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`my data ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      const shot = async (name: string) => {
        await page.mouse.move(0, height - 1);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `screenshots/m9-7-${name}-${width}x${height}-${theme}.png` });
      };
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByTestId('my-data-input').setInputFiles(`${V1}/my-library.json`);
      await expect(page.getByTestId('my-data-notice')).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
      const dialog = page.getByRole('dialog', { name: 'Open a project file' });
      await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(`${V1}/project.tonnage.zip`);
      await dialog.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('tab', { name: 'Internals' }).click();
      await page.getByRole('combobox', { name: 'Open my parts…' }).selectOption({
        label: 'Packing support ring and beams',
      });
      await expect(page.getByTestId('table-row-used')).toBeVisible();
      await page.getByTestId('part-tables').scrollIntoViewIfNeeded();
      await shot('sizes-from-a-table');
      await page.getByRole('button', { name: 'Done' }).click();
      await page.getByTestId('data-book-open').click();
      await page.getByTestId('data-book').getByRole('button', { name: 'My parts' }).click();
      await expect(page.getByTestId('my-parts').getByRole('row')).not.toHaveCount(0);
      await shot('my-parts');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByTestId('my-data').scrollIntoViewIfNeeded();
      await shot('my-data');
    });
