// `pnpm screenshots`: the part authoring screen (M4.1a, ADR-0050) with the built-in lifting lugs opened as an
// editable copy and tried at a 3000 mm OD shell. Writes apps/web/screenshots/part-authoring-*.png.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`part-authoring ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-401');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2976');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
      // Create is enabled once the datasets have loaded; Enter before that does nothing.
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('tab', { name: 'Attachments' }).click();
      await page
        .getByRole('combobox', { name: 'Edit part…' })
        .selectOption({ label: 'Lifting lugs · v1.0.0 · built-in' });
      const editor = page.getByTestId('part-editor');
      await expect(editor.getByTestId('part-total')).toHaveText(/\d/);
      // Select the lug plate so the inspector shows its parameters.
      await editor.getByRole('grid', { name: 'Primitives' }).locator('[data-cell="0:0"]').click();
      await expect(editor.getByTestId('part-inspector')).toBeVisible();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/part-authoring-${size.width}x${size.height}-${theme}.png` });
      if (size.width === 1920) {
        await editor.getByRole('radio', { name: 'Plan' }).click();
        await page.mouse.move(0, 0);
        await page.screenshot({
          path: `screenshots/part-authoring-plan-${size.width}x${size.height}-${theme}.png`,
        });
      }
    });
  }
}
