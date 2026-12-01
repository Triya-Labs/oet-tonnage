// `pnpm screenshots` for M5 item 10 (ADR-0064): the kettle reboiler quick-start and the kettle it creates — the
// Elements tab with the port shell, cone and kettle shell, and the shell-side operating liquid at the weir.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`kettle ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Debutaniser revamp');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Kettle reboiler' }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('E-201');
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/kettle-quick-start-${size.width}x${size.height}-${theme}.png`,
      });
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(dialog).toBeHidden();

      await expect(page.getByTestId('weight-operating').locator('dd')).toHaveAttribute('data-live', 'true');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/kettle-elements-${size.width}x${size.height}-${theme}.png`,
      });

      await page.getByRole('grid', { name: 'Operating liquids' }).scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.screenshot({ path: `screenshots/kettle-liquids-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
