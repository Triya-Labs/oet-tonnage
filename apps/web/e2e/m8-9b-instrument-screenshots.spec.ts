// `pnpm screenshots` for M8 9b (ADR-0100): the Instrument panel skin on the workbench, a tab table, the live panel,
// two dialogs, Home, and the sample project's exchanger and tank, at 1366×768 and 1920×1080, light and dark.
// Writes to screenshots/m8/9b/ (the M8 gallery path is owned by item Q).
import { expect, test, type Page } from '@playwright/test';
import { expectStyle, withStyle } from './style-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  // Let the sketch draw-in and any wash finish so the frame is the resting state.
  await page.waitForTimeout(700);
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-9b instrument ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      const shot = (name: string) => `screenshots/m8/9b/${name}-${size.width}x${size.height}-${theme}.png`;
      await page.setViewportSize(size);
      await page.addInitScript(() => {
        if (!localStorage.getItem('tonnage.ui'))
          localStorage.setItem(
            'tonnage.ui',
            JSON.stringify({ state: { tourDone: true, defaultUnitSystem: 'metric' }, version: 1 }),
          );
      });
      await withStyle(page, 'instrument', theme);
      await page.goto('/');
      await expectStyle(page, 'instrument');
      await settle(page);
      await page.screenshot({ path: shot('home') });

      await page
        .getByRole('main', { name: 'Home' })
        .getByRole('button', { name: 'Open sample project', exact: true })
        .click();
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      const tree = page.getByRole('navigation', { name: 'Project tree' });
      await settle(page);
      await page.screenshot({ path: shot('workbench-drum') });

      await page
        .getByRole('grid')
        .first()
        .screenshot({ path: shot('table-elements') });
      const toggle = page.getByRole('button', { name: 'Show live panel' });
      const drawer = await toggle.isVisible();
      if (drawer) await toggle.click();
      await settle(page);
      await page.getByRole('complementary', { name: 'Live panel' }).screenshot({ path: shot('live-panel') });
      if (drawer) await page.getByRole('button', { name: 'Hide live panel' }).click();

      for (const [tag, name] of [
        ['E-201', 'exchanger'],
        ['T-301', 'tank'],
      ] as const) {
        // At 1366 px the tree is an icon rail behind a button; open it, pick the equipment (it closes again).
        const rail = page.getByRole('button', { name: 'Show project tree' });
        if (await rail.isVisible()) await rail.click();
        await tree.getByRole('button', { name: new RegExp(`\\b${tag}\\b`) }).click();
        const hide = page.getByRole('button', { name: 'Hide project tree' });
        if (await hide.isVisible()) await hide.click();
        await settle(page);
        await page.screenshot({ path: shot(`workbench-${name}`) });
      }

      await page.getByRole('button', { name: 'Settings' }).click();
      await settle(page);
      await page.screenshot({ path: shot('dialog-settings') });
      await page.keyboard.press('Escape');
    });
  }
}
