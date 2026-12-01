// `pnpm screenshots` for M4 item 2 (ADR-0049): the Library dialog over an imported vendor project, with a
// library file imported, built-in, library and project rows, two project rows ticked for promotion.
import { expect, test } from '@playwright/test';
import { libraryFile, vendorPackage } from './library-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`library dialog ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Import package' }).click();
      const importDialog = page.getByRole('dialog', { name: 'Import package' });
      // The vendor's lug is 60 kg where the library's is 50 kg: that row reads "Differs from library".
      await importDialog
        .getByLabel('Package file (.tonnage.zip)')
        .setInputFiles(await vendorPackage({ lugKg: 60 }));
      await importDialog.getByRole('button', { name: 'Import' }).click();
      await expect(importDialog).toBeHidden();

      await page.getByRole('button', { name: /^Library/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Library' });
      await dialog.getByTestId('library-import-input').setInputFiles(libraryFile());
      await expect(dialog.getByText(/Imported: 4 new/)).toBeVisible();
      await dialog.getByRole('combobox', { name: 'Scope' }).selectOption('all');
      const grid = dialog.getByRole('grid', { name: /by scope/ });
      for (const id of ['acme.pad', 'acme.lug']) {
        await grid.getByRole('row').filter({ hasText: id }).last().getByRole('gridcell').first().click();
        await page.keyboard.press('Space');
      }
      await expect(dialog.getByRole('button', { name: 'Promote to library (2)' })).toBeEnabled();
      // Scroll the table to the end so library and project rows are in view.
      await grid.getByRole('row').filter({ hasText: 'acme.pad' }).scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/library-${size.width}x${size.height}-${theme}.png` });

      await dialog.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Settings' }).click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await settings.getByRole('heading', { name: 'Library' }).scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/settings-library-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
