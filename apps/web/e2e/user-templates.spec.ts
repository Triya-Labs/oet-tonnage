// M7 item 13 (ADR-0095): save an equipment as a template, start new equipment from it, keep it across a reload.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function drum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

const fabrication = (page: Page) => page.getByTestId('weight-fabrication').locator('dd span').first();

test('save a drum as a template and start another from it', async ({ page }) => {
  await drum(page);
  const sourceFab = await fabrication(page).textContent();

  await page.getByRole('button', { name: 'Save as template' }).click();
  const save = page.getByRole('dialog', { name: 'Save as template' });
  await expect(save.getByRole('textbox', { name: 'Template name' })).toBeFocused();
  await save.getByRole('textbox', { name: 'Template name' }).fill('Horizontal drum 2 m');
  await save.getByRole('textbox', { name: 'Description' }).fill('2000 ID × 6000 TL–TL, 12 mm');
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(save).toBeHidden();

  // A saved template survives a reload (IndexedDB), and starts a new equipment of the same model.
  await page.reload();
  await page
    .getByRole('button', { name: /Add an equipment to/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'My templates' }).check({ force: true });
  await expect(dialog.getByRole('radio', { name: 'Horizontal drum 2 m' })).toBeChecked();
  await expect(dialog.getByText(/Horizontal vessel, Datasheet/)).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-102');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('D-102');
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await expect(fabrication(page)).toHaveText(sourceFab!);
  await expect(page.getByRole('grid', { name: 'Elements' }).getByRole('row')).toHaveCount(4);

  // Delete needs a confirmation.
  await page
    .getByRole('button', { name: /Add an equipment to/ })
    .first()
    .click();
  await dialog.getByRole('radio', { name: 'My templates' }).check({ force: true });
  await dialog.getByRole('button', { name: 'Delete template' }).click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog.getByText(/No templates yet/)).toBeVisible();
});
