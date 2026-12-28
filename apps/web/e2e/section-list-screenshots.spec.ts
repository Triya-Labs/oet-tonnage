// `pnpm screenshots` for the pick list of steel sections (M9 step 3, ADR-0128): open under a tank's curb angle, and legs
// made of a hollow section, light and dark at both sizes.
import { expect, test } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';
import { quickStartTank } from './tank-quickstart';

test.use({ deviceScaleFactor: 2 });

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const) {
    test(`section list ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await quickStartTank(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      const curb = page.getByRole('grid', { name: 'Curb angle' });
      await curb.locator('[data-cell="0:0"]').click();
      await page.keyboard.press('Space');
      await curb.locator('[data-cell="0:1"]').dblclick();
      await expect(curb.getByRole('option').first()).toBeVisible();
      await page.waitForTimeout(2200); // the change highlight has faded
      await page.screenshot({ path: `screenshots/m9-3-section-list-${width}x${height}-${theme}.png` });
    });

    test(`hollow legs ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await newProject(page, 'Hollow legs');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      const dialog = await openQuickStart(page, null, 'V-1');
      await dialog.getByRole('combobox', { name: 'Support' }).selectOption({ label: 'Legs' });
      await create(page, dialog);
      await page.getByRole('tab', { name: 'Supports' }).click();
      const sheet = page.getByTestId('support-sheet');
      await sheet.getByRole('button', { name: 'Hollow section' }).click();
      await expect(sheet.getByRole('combobox', { name: 'Steel section' })).toHaveValue(/^SHS /);
      await page.waitForTimeout(2200);
      await page.screenshot({ path: `screenshots/m9-3-hollow-legs-${width}x${height}-${theme}.png` });
    });
  }
