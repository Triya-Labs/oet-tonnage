// `pnpm screenshots` for M8 9a (ADR-0100): the workbench, one tab table, a dialog (Settings) and the live panel in each
// of the three styles, light and dark, at 1366×768 and 1920×1080. Until 9b and 10 fill the Instrument and Workshop
// token sets, those two look like Drafting sheet; the spec is the harness they reuse. Writes to
// screenshots/m8/9a/ (the M8 gallery path is owned by item Q).
import { expect, test } from '@playwright/test';
import { withStyle, expectStyle, STYLES } from './style-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const style of STYLES) {
  for (const size of SIZES) {
    for (const theme of ['light', 'dark'] as const) {
      test(`m8-9a ${style} ${size.width}x${size.height} ${theme}`, async ({ page }) => {
        const shot = (name: string) =>
          `screenshots/m8/9a/${style}-${name}-${size.width}x${size.height}-${theme}.png`;
        await page.setViewportSize(size);
        await withStyle(page, style, theme);
        await page.goto('/');
        await expectStyle(page, style);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
        await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
        await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
        const dialog = page.getByRole('dialog', { name: 'New equipment' });
        await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
        await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('1800');
        await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('24000');
        await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('14');
        await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
        await dialog.getByRole('textbox', { name: /Insulation thickness/ }).fill('50');
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: shot('dialog-quick-start') });
        await dialog.getByRole('button', { name: 'Create' }).click();

        await page.getByRole('textbox', { name: 'Service' }).fill('Debutaniser');
        await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
        await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="2:2"]').hover();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: shot('workbench') });

        // Tab table, then the live panel (below 1500 px it is a drawer behind its button).
        await page.mouse.move(0, 0);
        await page.getByRole('grid', { name: 'Elements' }).screenshot({ path: shot('table-elements') });
        const toggle = page.getByRole('button', { name: 'Show live panel' });
        const drawer = await toggle.isVisible();
        if (drawer) await toggle.click();
        await page
          .getByRole('complementary', { name: 'Live panel' })
          .screenshot({ path: shot('live-panel') });
        if (drawer) await page.getByRole('button', { name: 'Hide live panel' }).click();

        await page.getByRole('button', { name: 'Settings' }).click();
        await expect(page.getByRole('combobox', { name: 'Style' })).toHaveValue(style);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: shot('dialog-settings') });
      });
    }
  }
}
