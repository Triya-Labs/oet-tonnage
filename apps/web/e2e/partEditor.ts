// The first-generation part editor opens from the Library window only (ADR-0132) until rebuild step 7 removes both.
// These helpers open it and close the window behind it, so the older tests keep covering saved parts.
import { expect, type Locator, type Page } from '@playwright/test';

async function openLibrary(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: /^Library/ }).click();
  const library = page.getByRole('dialog', { name: 'Library' });
  await expect(library).toBeVisible();
  return library;
}

/** Opens the editor on a new part. */
export async function openNewPart(page: Page): Promise<Locator> {
  const library = await openLibrary(page);
  await library.getByRole('button', { name: 'New part' }).click();
  const editor = page.getByTestId('part-editor');
  await expect(editor).toBeVisible();
  return editor;
}

/** Opens the editor on the part with this id. */
export async function openPart(
  page: Page,
  partId: string,
  scope: 'Built-in' | 'Project' | 'Library',
): Promise<Locator> {
  const library = await openLibrary(page);
  await library
    .getByRole('grid', { name: /by scope/ })
    .getByRole('row')
    .filter({ hasText: partId })
    .filter({ hasText: scope })
    .getByRole('gridcell')
    .first()
    .click();
  await page.keyboard.press('Space');
  await library.getByRole('button', { name: /^Edit part/ }).click();
  const editor = page.getByTestId('part-editor');
  await expect(editor).toBeVisible();
  return editor;
}

/** Closes the Library window left open behind the editor. */
export async function closeLibrary(page: Page) {
  const library = page.getByRole('dialog', { name: 'Library' });
  await library.getByRole('button', { name: 'Close' }).click();
  await expect(library).toBeHidden();
}
