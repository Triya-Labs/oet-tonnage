// Screenshots of M9 step 1f: the open list of checks.
import { expect, test } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';
import { pasteNozzles } from './main-material-steps';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`checks ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await newProject(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await create(page, await openQuickStart(page, null, 'V-101'));
      await pasteNozzles(page);
      await page.getByRole('tab', { name: 'Supports' }).click();
      await page
        .getByRole('main')
        .getByRole('button', { name: /errors? · / })
        .click();
      await expect(page.getByRole('region', { name: 'Checks' })).toBeVisible();
      await page.screenshot({ path: `screenshots/m9-1f-checks-${width}-${theme}.png` });
    });
