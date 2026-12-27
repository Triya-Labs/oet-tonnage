// Screenshots of M9 steps 1b and 1c: the forms one material sets, and a pasted nozzle list with an unreadable size.
import { expect, test } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';
import { mainMaterialColumn, pasteNozzles } from './main-material-steps';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`main-material ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await mainMaterialColumn(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('tab', { name: /^Settings/ }).click();
      await page.getByText('SA-182 F316L').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `screenshots/m9-1b-material-${width}-${theme}.png` });
    });

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`nozzle-paste ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await newProject(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await create(page, await openQuickStart(page, null, 'V-101'));
      await pasteNozzles(page);
      await page.screenshot({ path: `screenshots/m9-1c-nozzle-paste-${width}-${theme}.png` });
    });
