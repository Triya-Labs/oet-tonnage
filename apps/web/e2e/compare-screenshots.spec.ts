// `pnpm screenshots` for M7 item 11 (ADR-0094): the compare dialog, EPC rev 0 package against the open project
// after a vendor-style change (trays added to the column), light and dark, two sizes.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`compare dialog ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const quickStart = page.getByRole('dialog', { name: 'New equipment' });
      await quickStart.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await quickStart.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
      await quickStart.getByRole('textbox', { name: /Length TL–TL/ }).fill('12000');
      await quickStart.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
      await quickStart.getByRole('textbox', { name: /Head thickness/ }).fill('12');
      await expect(quickStart.getByRole('button', { name: 'Create' })).toBeEnabled();
      await quickStart.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('textbox', { name: 'Service' }).fill('Debutaniser');
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      // EPC rev 0 goes out as a package …
      await page.getByRole('button', { name: 'File', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Save as a file…' }).click();
      const exportDialog = page.getByRole('dialog', { name: 'Save as a file' });
      await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        exportDialog.getByRole('button', { name: 'Save', exact: true }).click(),
      ]);
      const rev0 = {
        name: 'EPC rev 0.tonnage.zip',
        mimeType: 'application/zip',
        buffer: await readFile((await download.path())!),
      };
      await expect(exportDialog).toBeHidden();

      // … and comes back with ten trays and a second qty.
      await page.getByRole('tab', { name: 'Internals' }).click();
      const internals = page.getByRole('grid', { name: 'Internals' });
      await page.getByRole('button', { name: 'Add row' }).first().click();
      await internals.locator('[data-cell="0:6"]').click();
      await page.keyboard.type('5400');
      await page.keyboard.press('Enter');
      await expect(internals.locator('[data-cell="0:20"]')).not.toHaveText('—');

      await page.getByRole('button', { name: 'File', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Compare two files…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Compare two project files' });
      await dialog.getByRole('group', { name: 'From' }).getByLabel('Project file').setInputFiles(rev0);
      await dialog.getByRole('button', { name: 'Compare' }).click();
      await expect(dialog.getByTestId('compare-result')).toBeVisible();
      await dialog.getByRole('grid', { name: /^Changes by item/ }).scrollIntoViewIfNeeded();
      // Show the end of the results: the equipment table, its detail and the changed lines.
      await dialog.evaluate((d) => {
        const body = d.querySelector<HTMLElement>('[class*="body"]');
        if (body) body.scrollTop = body.scrollHeight;
      });
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/compare-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
