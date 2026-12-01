// M3.6: operating liquids, hydrotest and displacement under the Elements table. Horizontal drum Ø2000 ID:
// a liquid at 50 % level fills exactly half of the cylinder part; every number is the kernel's.
import { expect, test, type Page } from '@playwright/test';

async function drum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-201');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  // Create is enabled once the datasets have loaded; Enter before that does nothing.
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

test('liquid-level-hydrotest-and-undo', async ({ page }) => {
  await drum(page);
  const panel = page.getByTestId('liquids-panel');
  await expect(panel.getByTestId('liquids-full-volume')).toContainText(/\d/);
  const hydro = panel.getByRole('grid', { name: 'Hydrotest' });
  const siteWater = hydro.locator('[data-cell="0:6"]');
  await expect(siteWater).not.toHaveText('—');
  const fullSite = await siteWater.textContent();

  // Add an operating liquid from the keyboard: density 800, level 50 %.
  const grid = panel.getByRole('grid', { name: 'Operating liquids' });
  await expect(grid.getByRole('row')).toHaveCount(1); // header only
  await panel.getByRole('button', { name: 'Add row' }).first().click();
  await expect(grid.getByRole('row')).toHaveCount(2);
  await expect(grid.locator('[data-cell="0:3"]')).toHaveText('1000');
  await grid.locator('[data-cell="0:3"]').click();
  await page.keyboard.type('800');
  await page.keyboard.press('Enter');
  await grid.locator('[data-cell="0:2"]').click();
  await page.keyboard.type('50');
  await page.keyboard.press('Enter');
  // Level in mm is empty, % is set; the kernel's mass appears in the last column.
  await expect(grid.locator('[data-cell="0:1"]')).toHaveText('—');
  await expect(grid.locator('[data-cell="0:5"]')).not.toHaveText('—');
  await expect(page.getByTestId('weight-operating').locator('dd[data-live="true"]')).toBeVisible();

  // Site test to a level: needs the "to level" choice; water drops.
  await hydro.locator('[data-cell="0:1"]').click();
  await page.keyboard.type('To level');
  await page.keyboard.press('Enter');
  await hydro.locator('[data-cell="0:2"]').click();
  await page.keyboard.type('1000');
  await page.keyboard.press('Enter');
  await expect(siteWater).not.toHaveText(fullSite!);

  // Undo steps back through the three edits.
  await page.getByRole('tab', { name: 'Elements' }).focus();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(siteWater).toHaveText(fullSite!);
});
