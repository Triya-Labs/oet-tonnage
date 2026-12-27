// Screenshots of M9 step 1a: the line that says what followed a diameter edit.
import { expect, test } from '@playwright/test';
import { ELEMENT_COL, create, elementCell, newProject, openQuickStart, setCell } from './elements-builds';

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`diameter-follows ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await newProject(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await create(page, await openQuickStart(page, null, 'C-101'));
      const grid = page.getByRole('grid', { name: 'Elements' });
      await setCell(grid, page, 2, ELEMENT_COL.diameter, '3000');
      await expect(elementCell(grid, 3, ELEMENT_COL.diameter)).toHaveText('3000');
      await page.screenshot({ path: `screenshots/m9-1a-diameter-${width}-${theme}.png` });
    });
