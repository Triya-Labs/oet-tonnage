// Steps shared by the nozzle paste spec and its screenshots (ADR-0141).
import { expect, type Locator, type Page } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';

/** A vertical vessel ID 2400, wall 12 mm (outside radius 1212), at its empty nozzle list. */
export async function drumWithNozzleTab(page: Page): Promise<Locator> {
  await newProject(page);
  const dialog = await openQuickStart(page, null, 'V-101');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2400');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('7200');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await create(page, dialog);
  await page.getByRole('tab', { name: /^Nozzles/ }).click();
  return page.getByRole('grid', { name: 'Nozzles' });
}

/** Puts a schedule in the "Paste from Excel" window; the dialog that maps the columns is left open. */
export async function pasteSchedule(page: Page, text: string): Promise<Locator> {
  await page.getByRole('button', { name: 'Paste from Excel' }).click();
  await page.getByLabel('Rows from Excel').fill(text);
  await page.getByRole('button', { name: 'Next' }).click();
  const dialog = page.getByRole('dialog', { name: 'Map pasted columns' });
  await expect(dialog).toBeVisible();
  return dialog;
}
