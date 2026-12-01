// `pnpm screenshots` for M4 item 5 (ADR-0054): the reactor-internals reference case opened from its package —
// the Internals tab with three part rows (dome, packing support, vortex breaker) and the dome part in the editor
// with its revolve profile drawn.
import { expect, test } from '@playwright/test';
import { reactorPackage } from './reactor-internals-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`reactor internals ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Import package' }).click();
      const dialog = page.getByRole('dialog', { name: 'Import package' });
      await dialog.getByLabel('Package file (.tonnage.zip)').setInputFiles(await reactorPackage());
      await dialog.getByRole('button', { name: 'Import' }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('tab', { name: 'Internals' }).click();
      const grid = page.getByRole('grid', { name: 'Internals' });
      await expect(grid.locator('tbody tr')).toHaveCount(3);
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveText(/^41\.02\s*t/);
      await page.screenshot({
        path: `screenshots/internals-parts-${size.width}x${size.height}-${theme}.png`,
      });

      await page
        .getByRole('combobox', { name: 'Edit part…' })
        .selectOption({ label: 'Internal dome with central hole · v1.0.0 · project' });
      const editor = page.getByTestId('part-editor');
      await editor.getByRole('grid', { name: 'Primitives' }).locator('[data-cell="0:0"]').click();
      await expect(editor.getByTestId('profile-editor')).toBeVisible();
      await page.screenshot({
        path: `screenshots/part-editor-reactor-dome-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
