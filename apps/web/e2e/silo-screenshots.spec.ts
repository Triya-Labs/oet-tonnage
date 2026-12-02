// `pnpm screenshots` for M7 item 2 (ADR-0084): the silo / hopper quick-start and the silo's body tab (elements,
// sketch, stored material).
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`silo ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Cement terminal');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Silo / hopper', exact: true }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('S-401');
      await dialog.getByRole('textbox', { name: 'Stored material' }).fill('Cement');
      await dialog.getByRole('textbox', { name: /^Bulk density/ }).fill('1200');
      await dialog.getByRole('combobox', { name: 'Support' }).selectOption('skirt');
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-silo-quick-start-${size.width}x${size.height}-${theme}.png`,
      });

      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId('weight-operating').locator('dd')).toHaveAttribute('data-live', 'true');
      await expect(
        page.getByTestId('liquids-panel').getByRole('grid', { name: 'Stored material' }),
      ).toBeVisible();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m7-silo-body-${size.width}x${size.height}-${theme}.png` });
      await page.getByTestId('liquids-panel').scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m7-silo-stored-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
