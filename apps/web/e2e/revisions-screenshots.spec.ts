// `pnpm screenshots` for M3 item 9: the revisions dialog with two issued revisions and the compare view.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`revisions dialog ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const quickStart = page.getByRole('dialog', { name: 'New equipment' });
      await quickStart.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await quickStart.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('C-101');
      await page.getByRole('textbox', { name: 'Service' }).fill('Debutaniser');
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      await page.getByRole('button', { name: /^Revisions/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Revisions · C-101' });
      await dialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
      await dialog.getByRole('textbox', { name: 'Initials' }).fill('AE');
      await dialog.getByRole('textbox', { name: 'Company' }).fill('EPC Ltd');
      await dialog.getByRole('textbox', { name: 'Reason' }).fill('For enquiry');
      await dialog.getByRole('button', { name: 'Issue rev A' }).click();
      await expect(dialog.getByRole('status').first()).toContainText('Rev A issued');
      await page.keyboard.press('Escape');
      await page.getByRole('textbox', { name: 'Qty' }).fill('2');
      await page.getByRole('button', { name: /^Revisions/ }).click();
      await dialog.getByRole('textbox', { name: 'Reason' }).fill('Two off');
      await dialog.getByRole('button', { name: 'Issue rev B' }).click();
      await expect(dialog.getByRole('status').first()).toContainText('Rev B issued');
      await dialog.getByRole('combobox', { name: 'From', exact: true }).selectOption({ label: 'Rev A' });
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/revisions-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
