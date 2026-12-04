// `pnpm screenshots -g "themes "` (ADR-0113): every style, light and dark, at 1366×768 and 1920×1080, on a
// representative workbench screen (the sample project's drum, Elements tab, live panel showing) and on Settings with
// the style picker. Writes to screenshots/themes/ (copy the folder to the project's shared screenshots folder).
import { expect, test, type Page } from '@playwright/test';
import { STYLES, expectStyle, withStyle } from './style-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
}

for (const style of STYLES) {
  for (const size of SIZES) {
    for (const theme of ['light', 'dark'] as const) {
      test(`themes ${style} ${size.width}x${size.height} ${theme}`, async ({ page }) => {
        const shot = async (name: string) => {
          await settle(page);
          await page.screenshot({
            path: `screenshots/themes/${style}-${name}-${size.width}x${size.height}-${theme}.png`,
          });
        };
        await page.setViewportSize(size);
        await withStyle(page, style, theme);
        await page.goto('/');
        await expectStyle(page, style);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        await page
          .getByRole('main')
          .getByRole('button', { name: 'Open sample project', exact: true })
          .click();
        await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
        await page
          .getByRole('button', { name: 'Dismiss' })
          .click({ timeout: 2000 })
          .catch(() => undefined);
        const drawer = size.width <= 1366;
        const tree = page.getByRole('navigation', { name: 'Project tree' });
        if (drawer) await page.locator('button[aria-controls="project-tree"]').click();
        await tree.getByRole('button', { name: /\bV-101\b/ }).click();
        if (drawer) await page.keyboard.press('Escape');
        await page.getByRole('tab', { name: 'Elements', exact: true }).click();
        await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
        await page.waitForTimeout(900); // the sketch draw-in (styles that have one) has finished
        await shot('workbench');

        if (drawer) {
          await page.getByRole('button', { name: 'Show live panel' }).click();
          await page.waitForTimeout(900);
          await shot('live-panel');
          await page.getByRole('button', { name: 'Hide live panel' }).click();
        }

        await page.getByRole('button', { name: 'Settings' }).click();
        await expect(
          page.getByRole('group', { name: 'Style' }).getByRole('radio', { checked: true }),
        ).toHaveValue(style);
        await shot('settings');
      });
    }
  }
}
