// M3.5 (ADR-0045): Platforms tab. A row added with the keyboard is weighed by the kernel at once and an edit
// of its span changes the weight.
import { expect, test, type Page } from '@playwright/test';

async function quickStartColumn(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('12000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  // Create is enabled once the datasets have loaded; Enter before that does nothing.
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

test('add-platform-to-a-column', async ({ page }) => {
  await quickStartColumn(page);
  await page.getByRole('tab', { name: 'Platforms' }).click();
  const platforms = page.getByRole('grid', { name: 'Platforms' });
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const weight = platforms.locator('[data-cell="0:10"]');
  await expect(weight).not.toHaveText('—');
  const before = await weight.textContent();
  await platforms.locator('[data-cell="0:1"]').click();
  await page.keyboard.type('180');
  await page.keyboard.press('Enter');
  await expect(weight).not.toHaveText(before!);
  await expect(platforms.locator('[data-cell="0:1"]')).toHaveText('180');
});
