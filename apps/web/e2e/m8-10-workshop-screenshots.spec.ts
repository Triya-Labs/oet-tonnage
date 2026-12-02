// `pnpm screenshots` for M8 item 10 (ADR-0112): the Workshop ticket skin on the sample project, 1366×768 and
// 1920×1080, light and dark: Home, the workbench (vessel V-101), the Elements table, the live panel (the weight
// ticket), the Settings dialog and the New equipment dialog. Writes to screenshots/m8/10/ (the gallery path is
// owned by item Q).
import { expect, test } from '@playwright/test';
import { withStyle, expectStyle } from './style-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-10 workshop ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      const shot = (name: string) =>
        `screenshots/m8/10/workshop-${name}-${size.width}x${size.height}-${theme}.png`;
      await page.setViewportSize(size);
      await withStyle(page, 'workshop', theme);
      await page.goto('/');
      await expectStyle(page, 'workshop');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: shot('home') });

      await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
      await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
      if (size.width <= 1366) await page.getByRole('button', { name: 'Show project tree' }).click();
      await page
        .getByRole('navigation', { name: 'Project tree' })
        .getByRole('button', { name: /\bV-101\b/ })
        .click();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: shot('workbench') });
      await page.getByRole('grid', { name: 'Elements' }).screenshot({ path: shot('table-elements') });

      const toggle = page.getByRole('button', { name: 'Show live panel' });
      const drawer = await toggle.isVisible();
      if (drawer) await toggle.click();
      await page.getByRole('complementary', { name: 'Live panel' }).screenshot({ path: shot('live-panel') });
      if (drawer) await page.getByRole('button', { name: 'Hide live panel' }).click();

      await page.getByRole('button', { name: 'Settings' }).click();
      await expect(page.getByRole('combobox', { name: 'Style' })).toHaveValue('workshop');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: shot('dialog-settings') });
    });
  }
}
