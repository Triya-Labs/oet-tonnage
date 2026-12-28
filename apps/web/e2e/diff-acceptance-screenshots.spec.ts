// `pnpm screenshots` for M7 item 12: the compare dialog on the PRD §18 scenario, the vendor's return (+2.3 t of
// internals on V-101) against the EPC's rev 0, light and dark, two sizes.
import { expect, test } from '@playwright/test';
import { epcAndVendor } from './diff-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`diff acceptance ${size.width}x${size.height} ${theme}`, async ({ page, browser }) => {
      const { epc, returned } = await epcAndVendor(page, browser);
      await page.setViewportSize(size);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('button', { name: 'File', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Compare two files…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Compare two project files' });
      await dialog.getByRole('group', { name: 'To' }).getByLabel('Source').selectOption('file');
      await dialog.getByRole('group', { name: 'From' }).getByLabel('Project file').setInputFiles(epc);
      await dialog
        .getByRole('group', { name: 'To' })
        .getByLabel('Project file')
        .setInputFiles({ ...returned, name: 'Vendor B return.tonnage.zip' });
      await dialog.getByRole('button', { name: 'Compare' }).click();
      await expect(dialog.getByTestId('compare-result')).toBeVisible();
      await dialog.getByRole('grid', { name: /^Changes by item/ }).scrollIntoViewIfNeeded();
      await dialog.evaluate((d) => {
        const body = d.querySelector<HTMLElement>('[class*="body"]');
        if (body) body.scrollTop = body.scrollHeight;
      });
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/diff-acceptance-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
