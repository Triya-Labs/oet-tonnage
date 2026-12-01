// `pnpm screenshots` for M3.8: the export dialog, and the import dialog previewing an equipment package
// that collides with the open project (with the two-tab notice above the editor).
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`package dialogs ${size.width}x${size.height} ${theme}`, async ({ page, context }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const quickStart = page.getByRole('dialog', { name: 'New equipment' });
      await quickStart.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await quickStart.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('textbox', { name: 'Service' }).fill('Debutaniser');
      await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      await page.getByRole('button', { name: 'Package', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Export package…' }).click();
      const exportDialog = page.getByRole('dialog', { name: 'Export package' });
      await exportDialog.getByRole('radio', { name: 'Selected equipment' }).check();
      await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
      await exportDialog.getByRole('textbox', { name: 'Company' }).fill('EPC Ltd');
      await exportDialog.getByRole('checkbox', { name: 'Strip cost data' }).check();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/package-export-${size.width}x${size.height}-${theme}.png` });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        exportDialog.getByRole('button', { name: 'Export' }).click(),
      ]);
      const bytes = await readFile((await download.path())!);

      // A second tab on the same project shows the multi-tab notice.
      const second = await context.newPage();
      await second.goto('/');
      await expect(page.getByTestId('notice-other-tab')).toBeVisible();

      await page.getByRole('button', { name: 'Package', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Import package…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Import package' });
      await dialog.getByLabel('Package file (.tonnage.zip)').setInputFiles({
        name: download.suggestedFilename(),
        mimeType: 'application/zip',
        buffer: bytes,
      });
      await expect(dialog.getByTestId('import-equipment')).toContainText('already in this project');
      await page.mouse.move(0, size.height - 1);
      await page.screenshot({ path: `screenshots/package-import-${size.width}x${size.height}-${theme}.png` });
      await second.close();
    });
  }
}
