// `pnpm screenshots` for M9 step 3 (ADR-0124): the data book with a changed flange weight, a company saddle table and
// the materials, light and dark at both sizes.
import { expect, test } from '@playwright/test';
import { newProject } from './elements-builds';

test.use({ deviceScaleFactor: 2 });

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`data-book ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await newProject(page, 'Data book');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByTestId('data-book-open').click();
      const book = page.getByTestId('data-book');
      const cell = (r: number, c: number) => book.getByRole('grid').locator(`[data-cell="${r}:${c}"]`);
      const type = async (r: number, c: number, text: string) => {
        await cell(r, c).click();
        await page.keyboard.type(text);
        await page.keyboard.press('Enter');
      };
      const shot = async (name: string) => {
        await page.mouse.move(0, height - 1);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(2200); // the change highlight has faded
        await page.screenshot({ path: `screenshots/m9-3-${name}-${width}x${height}-${theme}.png` });
      };
      await type(5, 1, '3.1');
      await type(11, 2, '22.4');
      await expect(cell(11, 2)).toContainText('22.4');
      await shot('flanges');
      await book.getByRole('button', { name: 'Supports', exact: true }).click();
      await book.getByRole('button', { name: 'Make a blank table to fill in' }).click();
      for (const [c, v] of ['200', '200', '14', '16', '10', '260'].entries()) await type(3, c + 1, v);
      await expect(cell(3, 6)).toHaveText('260');
      await shot('saddles');
      await page.getByTestId('excel-input').setInputFiles('e2e/fixtures/company-saddles.xlsx');
      await expect(page.getByTestId('excel-review')).toBeVisible();
      await shot('excel');
      await page.getByTestId('excel-review').getByRole('button', { name: 'Cancel' }).click();
      await book.getByRole('button', { name: 'Materials', exact: true }).click();
      await type(0, 1, '7860');
      await shot('materials');
      await book.getByRole('button', { name: 'Nozzle projection and allowances' }).click();
      await book.getByRole('button', { name: 'Allowances', exact: true }).click();
      await type(0, 1, '12');
      await shot('allowances');
    });
