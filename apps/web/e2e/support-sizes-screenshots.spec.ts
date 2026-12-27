// Screenshots of M9 steps 1d and 1e: a project saved with older support sizes.
import { expect, test } from '@playwright/test';
import { saveWithOlderSaddles } from './support-sizes-steps';

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`support-sizes ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await saveWithOlderSaddles(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.getByTestId('outdated-supports')).toBeVisible();
      await page.screenshot({ path: `screenshots/m9-1d-support-sizes-${width}-${theme}.png` });
    });
