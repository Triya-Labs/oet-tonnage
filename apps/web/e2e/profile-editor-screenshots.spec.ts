// `pnpm screenshots`: the profile editor (M4.1b, ADR-0052) with a crown-and-knuckle revolve bound to the shell
// ID, at a 2976 mm ID vessel. Writes apps/web/screenshots/profile-editor-*.png.
import { expect, test, type Locator, type Page } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function typeInCell(page: Page, cell: Locator, text: string) {
  await cell.click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`profile-editor ${size.width}x${size.height} ${theme}`, async ({ page }) => {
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
      const create = dialog.getByRole('button', { name: 'Create' });
      await expect(create).toBeEnabled();
      await create.click();
      await expect(dialog).toBeHidden();
      await page.getByRole('tab', { name: 'Attachments' }).click();
      await page.getByRole('button', { name: 'New part' }).click();
      const editor = page.getByTestId('part-editor');
      await editor.getByRole('textbox', { name: 'Name' }).fill('Internal crown');
      const inputs = editor.getByRole('grid', { name: 'Inputs' });
      await editor.getByRole('button', { name: 'Add row' }).first().click();
      await typeInCell(page, inputs.locator('[data-cell="0:0"]'), 'D');
      await typeInCell(page, inputs.locator('[data-cell="0:3"]'), 'shell.ID');
      const prims = editor.getByRole('grid', { name: 'Primitives' });
      await typeInCell(page, prims.locator('[data-cell="0:0"]'), 'crown');
      await typeInCell(page, prims.locator('[data-cell="0:1"]'), 'Revolve');
      await prims.locator('[data-cell="0:0"]').click();
      const profile = editor.getByTestId('profile-editor');
      await profile.getByRole('button', { name: 'Start from a template…' }).click();
      const tpl = profile.getByTestId('profile-template');
      await tpl.getByRole('combobox', { name: 'Template' }).selectOption({ label: 'Crown and knuckle' });
      await tpl.getByRole('textbox', { name: /^D/ }).fill('D');
      await tpl.getByRole('textbox', { name: 'Rc' }).fill('D');
      await tpl.getByRole('textbox', { name: 'rk' }).fill('0.1 * D');
      await tpl.getByRole('textbox', { name: 'n' }).fill('6');
      await tpl.getByRole('button', { name: 'Replace the profile' }).click();
      await expect(profile.getByRole('grid', { name: 'Profile points' }).locator('tbody tr')).toHaveCount(14);
      await expect(editor.getByTestId('part-total')).toHaveText(/\d/);
      // Pick point 8 (the knuckle–crown tangent) so the screenshot shows the point ↔ row link.
      await profile.getByTestId('profile-drawing').locator('g[class*="vertex"]').nth(7).click();
      await profile.getByRole('grid', { name: 'Profile points' }).scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/profile-editor-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
