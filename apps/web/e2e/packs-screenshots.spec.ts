// `pnpm screenshots` for M4 item 4 (ADR-0053): the Standard packs dialog with an installed pack the open project
// uses, an installed pack it does not use, and a referenced pack that is not installed in this browser.
import { expect, test } from '@playwright/test';
import { PACK, packFile } from './packs-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`packs dialog ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const qs = page.getByRole('dialog', { name: 'New equipment' });
      await qs.getByRole('textbox', { name: 'Tag' }).fill('D-101');
      await qs.getByRole('radio', { name: 'Horizontal' }).check();
      await qs.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
      await qs.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
      await qs.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
      await qs.getByRole('textbox', { name: /Head thickness/ }).fill('12');
      // Create is enabled once the datasets have loaded; Enter before that does nothing.
      await expect(qs.getByRole('button', { name: 'Create' })).toBeEnabled();
      await qs.getByRole('button', { name: 'Create' }).click();
      await expect(qs).toBeHidden();
      await page.getByRole('tab', { name: 'Supports' }).click();

      await page.getByRole('button', { name: 'Settings' }).click();
      await page
        .getByRole('dialog', { name: 'Settings' })
        .getByRole('button', { name: 'Manage packs…' })
        .click();
      const dialog = page.getByRole('dialog', { name: 'Standard packs' });
      // An older pack the project referenced, then uninstalled: it shows as "Not installed".
      const legacy = {
        ...PACK,
        id: 'legacy-clips',
        name: 'Legacy clip standard',
        tables: [],
        version: '0.9.0',
      };
      await dialog.getByTestId('packs-install-input').setInputFiles(packFile(legacy, 'legacy-clips.json'));
      await expect(dialog.getByTestId('packs-notice')).toContainText('Installed Legacy clip standard');
      const grid = dialog.getByRole('grid', { name: 'Installed standard packs' });
      await grid.getByRole('row').filter({ hasText: 'legacy-clips' }).getByRole('gridcell').nth(1).click();
      await page.keyboard.press('Space');
      await dialog.getByRole('button', { name: 'Remove (1)' }).click();
      await dialog.getByRole('button', { name: 'Confirm remove (1)' }).click();
      await expect(dialog.getByTestId('packs-notice')).toContainText('Removed 1');
      // Installed without use, then the standard the project follows.
      await dialog.getByLabel('Use newly installed packs in the open project').uncheck();
      const site = {
        ...PACK,
        id: 'site-insulation',
        name: 'Site insulation supports',
        parts: [],
        version: '2.1.0',
      };
      await dialog.getByTestId('packs-install-input').setInputFiles(packFile(site, 'site-insulation.json'));
      await expect(dialog.getByTestId('packs-notice')).toContainText('Installed Site insulation supports');
      await dialog.getByLabel('Use newly installed packs in the open project').check();
      await dialog.getByTestId('packs-install-input').setInputFiles(packFile());
      await expect(dialog.getByTestId('packs-notice')).toContainText('the open project now uses it');
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/packs-${size.width}x${size.height}-${theme}.png` });

      await dialog.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Settings' }).click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await settings.getByRole('heading', { name: 'Standard packs' }).scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/settings-packs-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
