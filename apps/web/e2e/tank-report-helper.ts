// A tank with a supported cone roof from the quick-start, evaluated (shared by the tank report specs).
import { expect, type Page } from '@playwright/test';

export async function tankWithSupportedRoof(page: Page, tag = 'T-201') {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Tank' }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await dialog.getByRole('combobox', { name: 'Roof' }).selectOption('cone-supported');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}
