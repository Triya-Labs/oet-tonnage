// M3.5 Insulation/lining tab: the quick-start layer edited from the keyboard, a lining added, every weight
// the kernel's, and the layer drawn in the sketch.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

async function vessel(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('R-201');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('4000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Insulation thickness/ }).fill('50');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Insulation/lining' }).click();
}

async function numberOf(loc: Locator): Promise<number> {
  await expect(loc).not.toHaveText('—');
  return parseFloat((await loc.textContent())!.replace(/[, ]/g, ''));
}

// Insulation grid columns: applies 0, kind 1, material 2, thickness 3, density 4, cladding 5, claddingKg 6,
// extra 7, area 8, weight 9. Lining: applies 0, thickness 1, density 2, kg/m² 3, material 4, area 5, weight 6.
test('insulation-and-lining-by-keyboard', async ({ page }) => {
  await vessel(page);
  const ins = page.getByRole('grid', { name: 'Insulation', exact: true });
  const lin = page.getByRole('grid', { name: 'Lining', exact: true });
  const cell = (g: Locator, r: number, c: number) => g.locator(`[data-cell="${r}:${c}"]`);

  // The quick-start layer: whole body, hot, preset material, 50 mm, weighed by the kernel.
  await expect(cell(ins, 0, 0)).toHaveText('Whole vessel');
  await expect(cell(ins, 0, 1)).toHaveText('Hot');
  await expect(cell(ins, 0, 2)).toHaveText('MINERAL WOOL WIRED MAT');
  await expect(cell(ins, 0, 3)).toHaveText('50.0');
  const w50 = await numberOf(cell(ins, 0, 9));
  expect(w50).toBeGreaterThan(0);
  // …and drawn in the sketch.
  await expect(page.getByTestId('insulation-band').first()).toBeVisible();

  // Thickness 100 roughly doubles the insulation part; picking another material changes the density.
  await cell(ins, 0, 3).click();
  await page.keyboard.type('100');
  await page.keyboard.press('Enter');
  await expect.poll(async () => numberOf(cell(ins, 0, 9))).toBeGreaterThan(w50);
  await cell(ins, 0, 2).click();
  await page.keyboard.type('calcium');
  await page.keyboard.press('Enter');
  await expect(cell(ins, 0, 2)).toHaveText(/CALCIUM SILICATE/);
  await expect(cell(ins, 0, 4)).not.toHaveText('—');

  // Restrict it to the shells (type name); the area shrinks.
  const areaAll = await numberOf(cell(ins, 0, 8));
  await cell(ins, 0, 0).click();
  await page.keyboard.type('shells');
  await page.keyboard.press('Enter');
  await expect(cell(ins, 0, 0)).toHaveText(/^Shell \d/);
  await expect.poll(async () => numberOf(cell(ins, 0, 8))).toBeLessThan(areaAll);

  // An unknown element is refused in the cell.
  await cell(ins, 0, 0).click();
  await page.keyboard.type('tank');
  await page.keyboard.press('Enter');
  await expect(cell(ins, 0, 0)).toHaveAttribute('data-editing', 'true');
  await page.keyboard.press('Escape');

  // Lining: a new layer has no rate yet (error), then 20 kg/m² on the whole body weighs something.
  await lin
    .getByRole('button', { name: 'Add row' })
    .or(page.getByTestId('lining-table').getByRole('button', { name: 'Add row' }))
    .first()
    .click();
  await expect(cell(lin, 0, 1)).toHaveAttribute('aria-invalid', 'true');
  await cell(lin, 0, 3).click();
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await expect(cell(lin, 0, 1)).not.toHaveAttribute('aria-invalid', 'true');
  expect(await numberOf(cell(lin, 0, 6))).toBeGreaterThan(0);
  expect(await numberOf(cell(lin, 0, 5))).toBeGreaterThan(0);

  // Undo steps back one table action at a time.
  await page.getByRole('tab', { name: 'Insulation/lining' }).focus();
  await page.keyboard.press('Control+z');
  await expect(cell(lin, 0, 6)).toHaveText('—');
});

test('no-axe-violations-insulation-tab', async ({ page }) => {
  await vessel(page);
  await page.getByTestId('lining-table').getByRole('button', { name: 'Add row' }).first().click();
  const results = await new AxeBuilder({ page }).include('main').analyze();
  expect(results.violations).toEqual([]);
});
