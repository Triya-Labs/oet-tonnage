// Steps shared by the M9 step 1b/1c spec and its screenshots.
import { expect, type Page } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';

export async function mainMaterialColumn(page: Page) {
  await newProject(page);
  const dialog = await openQuickStart(page, null, 'C-101');
  await dialog.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'SA-240 316/316L' });
  await create(page, dialog);
}

/** A list as copied from a datasheet: sizes in NB, one of them a size that does not exist. */
export async function pasteNozzles(page: Page) {
  await page.getByRole('tab', { name: /^Nozzles/ }).click();
  await page.getByRole('button', { name: 'Add row' }).click();
  const grid = page.getByRole('grid', { name: 'Nozzles' });
  await grid.locator('[data-cell="0:0"]').click();
  const list = ['Mark\tNB\tClass', 'N1\t150\t300#', 'N2\t50\tCL 150', 'N3\t40\t150', 'N4\t175 NB\t150'].join(
    '\r\n',
  );
  await page.evaluate((t) => navigator.clipboard.writeText(t), list);
  await page.keyboard.press('ControlOrMeta+V');
  await page
    .getByRole('dialog', { name: 'Map pasted columns' })
    .getByRole('button', { name: 'Paste rows' })
    .click();
  await expect(grid.locator('[data-cell="3:0"]')).toHaveText('N4');
  return grid;
}
