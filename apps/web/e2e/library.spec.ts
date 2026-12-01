// M4 item 2: "promote-imported-part-to-library". A package's parts land project-scoped (PRD §18); the Library
// dialog lists the three scopes, promotes the project's part into the user library, the library survives a
// reload, and the danger zone resets it (PRD §12.4, §21, ADR-0049).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { vendorPackage } from './library-fixture';

const row = (page: Page, text: string) =>
  page
    .getByRole('grid', { name: /by scope/ })
    .getByRole('row')
    .filter({ hasText: text });

test('promote-imported-part-to-library', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Import package' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import package' });
  await importDialog.getByLabel('Package file (.tonnage.zip)').setInputFiles(await vendorPackage());
  await importDialog.getByRole('button', { name: 'Import' }).click();
  await expect(importDialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('A-451');

  await page.getByRole('button', { name: /^Library/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Library' });
  await expect(dialog).toBeVisible();
  await expect(row(page, 'builtin.lifting-lug')).toContainText('Built-in');
  await expect(row(page, 'acme.lug')).toContainText('Project only');
  await expect(row(page, 'acme.sa516-70')).toContainText('Project only');
  const axe = await new AxeBuilder({ page }).include('dialog').analyze();
  expect(axe.violations).toEqual([]);

  // Tick the lug with the keyboard (Space on the Select cell) and promote it.
  await row(page, 'acme.lug').getByRole('gridcell').first().click();
  await page.keyboard.press('Space');
  await dialog.getByRole('button', { name: 'Promote to library (1)' }).click();
  await expect(dialog.getByText('Promoted: 1 new, 0 replaced, 0 already in the library.')).toBeVisible();
  await expect(row(page, 'acme.lug')).toHaveCount(2);
  await expect(row(page, 'acme.lug').first()).toContainText('Library');
  await expect(row(page, 'acme.lug').last()).toContainText('Also in library');
  await expect(dialog.getByTestId('library-counts')).toHaveText(
    'Parts 1 · Materials 0 · Dataset overrides 0',
  );
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  // The library is kept in this browser.
  await page.reload();
  await page.getByRole('button', { name: /^Library/ }).click();
  await expect(page.getByRole('dialog', { name: 'Library' }).getByTestId('library-counts')).toHaveText(
    'Parts 1 · Materials 0 · Dataset overrides 0',
  );
  await page.getByRole('dialog', { name: 'Library' }).getByRole('button', { name: 'Close' }).click();

  // Danger zone: reset library behind the typed phrase.
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Reset library' }).click();
  await settings.getByLabel(/exported the library/).check();
  await settings.getByLabel(/Type/).last().fill('reset library');
  await settings.getByTestId('reset-library').getByRole('button', { name: 'Reset library' }).click();
  await expect(settings.getByTestId('settings-library-counts')).toHaveText(
    'Parts 0 · Materials 0 · Dataset overrides 0',
  );
});
