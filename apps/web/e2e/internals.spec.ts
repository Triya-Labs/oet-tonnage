// M3.5 (ADR-0034): Internals tab. A row added with the keyboard is weighed by the kernel at once,
// and a value that the row's kind does not use is refused on the cell.
import { expect, test, type Page } from '@playwright/test';

async function quickStartDrum(page: Page) {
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

test('add-trays-to-a-column', async ({ page }) => {
  await quickStartDrum(page);

  // Internals: one tray at the first tangent line is weighed as soon as the row exists.
  await page.getByRole('tab', { name: 'Internals' }).click();
  const internals = page.getByRole('grid', { name: 'Internals' });
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const weight = internals.locator('[data-cell="0:20"]');
  await expect(weight).not.toHaveText('—');
  const one = await weight.textContent();
  // Ten trays at 600 mm spacing (top 5400 mm): the count follows the range and the weight grows.
  await internals.locator('[data-cell="0:6"]').click();
  await page.keyboard.type('5400');
  await page.keyboard.press('Enter');
  await expect(weight).not.toHaveText(one!);
  // A bed height on a tray row is refused on its cell.
  await page.getByRole('button', { name: /^More columns/ }).click();
  await internals.locator('[data-cell="0:9"]').click();
  await page.keyboard.type('3000');
  await page.keyboard.press('Enter');
  await expect(internals.locator('[data-cell="0:9"]')).toHaveAttribute('aria-invalid', 'true');
});
