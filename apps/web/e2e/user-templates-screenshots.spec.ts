// `pnpm screenshots` for M7 item 13 (ADR-0095): the Save as template dialog and the My templates form.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`user templates ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Gas plant');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
      await dialog.getByRole('radio', { name: 'Horizontal' }).check();
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');

      await page.getByRole('button', { name: 'Save as template' }).click();
      const save = page.getByRole('dialog', { name: 'Save as template' });
      await save.getByRole('textbox', { name: 'Template name' }).fill('Horizontal drum 2 m');
      await save.getByRole('textbox', { name: 'Description' }).fill('2000 ID × 6000 TL–TL, 12 mm');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-save-template-${size.width}x${size.height}-${theme}.png`,
      });
      await save.getByRole('button', { name: 'Save template' }).click();
      await expect(save).toBeHidden();

      // At ≤1366 px the project tree is a drawer behind its icon.
      const add = page.getByRole('button', { name: /Add an equipment to/ }).first();
      if (!(await add.isVisible())) await page.getByRole('button', { name: 'Show project tree' }).click();
      await add.click();
      const form = page.getByRole('dialog', { name: 'New equipment' });
      await form.getByRole('radio', { name: 'My templates' }).check({ force: true });
      await expect(form.getByRole('radio', { name: 'Horizontal drum 2 m' })).toBeChecked();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-my-templates-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
