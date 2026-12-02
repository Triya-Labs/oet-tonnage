// `pnpm screenshots` for M7 T0 (ADR-0081): the template picker with the Custom form, and the Lump weights tab.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`templates ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Air coolers');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });

      // The picker on the default vessel form.
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-template-picker-${size.width}x${size.height}-${theme}.png`,
      });

      // The Custom form filled from a vendor quote.
      await dialog.getByRole('radio', { name: 'Custom', exact: true }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('AC-101');
      await dialog.getByRole('textbox', { name: 'Description' }).fill('Air cooler, 4 bays, 2 fans per bay');
      await dialog.getByRole('textbox', { name: /^Fabrication/ }).fill('14200');
      await dialog.getByRole('textbox', { name: /^Empty/ }).fill('14200');
      await dialog.getByRole('textbox', { name: /^Operating/ }).fill('15650');
      await dialog.getByRole('textbox', { name: /^Shop hydrotest/ }).fill('17100');
      await dialog.getByRole('textbox', { name: /^Site hydrotest/ }).fill('17100');
      await dialog.getByRole('textbox', { name: 'Notes' }).fill('Vendor budget quote rev 0');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-template-custom-${size.width}x${size.height}-${theme}.png`,
      });

      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await expect(page.getByTestId('custom-total-fabrication')).toContainText('16760');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m7-custom-tab-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
