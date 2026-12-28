// `pnpm screenshots` for M4 item 5 (ADR-0054): the reactor-internals reference case opened from its package, the
// Internals tab with its three parts, and two of them on the custom part sheet (M9 step 7).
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
      await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
      const dialog = page.getByRole('dialog', { name: 'Open a project file' });
      await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await reactorPackage());
      await dialog.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('tab', { name: 'Internals' }).click();
      const grid = page.getByRole('grid', { name: 'Internals' });
      await expect(grid.locator('tbody tr')).toHaveCount(3);
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveText(/^41\.02\s*t/);
      await page.screenshot({
        path: `screenshots/internals-parts-${size.width}x${size.height}-${theme}.png`,
      });

      // Two parts drawn with release 1.0, on the sheet of today: sizes from a table, and an outline turned round the axis.
      for (const [label, name] of [
        ['Packing support ring and beams', 'packing'],
        ['Internal dome with central hole', 'dome'],
      ] as const) {
        await page.getByRole('combobox', { name: 'Open my parts…' }).selectOption({ label });
        await expect(page.getByTestId('custom-part').getByTestId('part-kg')).toHaveText(/[1-9]/);
        await page.screenshot({
          path: `screenshots/reactor-${name}-${size.width}x${size.height}-${theme}.png`,
        });
        await page.getByRole('button', { name: 'Done' }).click();
      }
    });
  }
}
