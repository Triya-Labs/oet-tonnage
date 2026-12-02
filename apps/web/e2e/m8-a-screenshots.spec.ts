// `pnpm screenshots` for M8 A (ADR-0108): the screens the accessibility pass changed to the eye: dialog field names
// in sentence case (Export, Settings, quick-start) and the Home register row. Drafting at 1366×768 and 1920×1080, the
// other two styles at 1920×1080, light and dark. Writes to screenshots/m8/a/.
import { expect, test } from '@playwright/test';
import { STYLES, expectStyle, withStyle } from './style-fixture';

const CASES = STYLES.flatMap((style) =>
  (style === 'drafting'
    ? [
        { width: 1366, height: 768 },
        { width: 1920, height: 1080 },
      ]
    : [{ width: 1920, height: 1080 }]
  ).flatMap((size) => (['light', 'dark'] as const).map((theme) => ({ style, size, theme }))),
);

for (const { style, size, theme } of CASES) {
  test(`m8-a ${style} ${size.width}x${size.height} ${theme}`, async ({ page }) => {
    const shot = (name: string) =>
      `screenshots/m8/a/${style}-${name}-${size.width}x${size.height}-${theme}.png`;
    await page.setViewportSize(size);
    await withStyle(page, style, theme);
    await page.goto('/');
    await expectStyle(page, style);
    await page
      .getByRole('main', { name: 'Home' })
      .getByRole('button', { name: 'Open sample project', exact: true })
      .click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');

    await page.getByTestId('home-toggle').click();
    const home = page.getByRole('main', { name: 'Home' });
    await expect(home.getByRole('button', { name: /^Open Sample project/ })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: shot('home') });
    await page.getByTestId('home-toggle').click();

    await page.getByRole('button', { name: 'Package', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Export package…' }).click();
    const exportDialog = page.getByRole('dialog', { name: /Export package/ });
    await expect(exportDialog).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: shot('dialog-export') });
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^Settings/ }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: shot('dialog-settings') });
    await page.keyboard.press('Escape');

    // Below 1500 px the project tree is a drawer behind its button.
    const showTree = page.getByRole('button', { name: 'Show project tree' });
    if (await showTree.isVisible()) await showTree.click();
    await page
      .getByRole('button', { name: /^Add an equipment to/ })
      .first()
      .click();
    await expect(page.getByRole('dialog', { name: 'New equipment' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: shot('dialog-quick-start') });
  });
}
