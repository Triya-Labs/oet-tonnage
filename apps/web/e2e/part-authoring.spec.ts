// M4.1a Part authoring (PRD §12.6, ADR-0050): author a parametric part, try it at the vessel's shell in the test
// harness, save it to the project and use it on the Attachments tab. Weights are the kernel's.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

async function drum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-401');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2976');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  // Create is enabled once the datasets have loaded; Enter before that does nothing.
  const create = dialog.getByRole('button', { name: 'Create' });
  await expect(create).toBeEnabled();
  await create.click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Attachments' }).click();
}

async function kg(loc: Locator): Promise<number> {
  await expect(loc).toHaveText(/\d/);
  return parseFloat((await loc.textContent())!.replace(/[^\d.]/g, ''));
}

async function typeInCell(page: Page, cell: Locator, text: string) {
  await cell.click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test('author-a-part-and-use-it', async ({ page }) => {
  await drum(page);
  await page.getByRole('button', { name: 'New part' }).click();
  const editor = page.getByTestId('part-editor');
  await expect(editor).toBeVisible();
  // A new part is one 200 × 100 × 10 plate: 0.0002 m³ × 7850 = 1.57 kg.
  const total = editor.getByTestId('part-total');
  expect(await kg(total)).toBeCloseTo(1.57, 2);

  await editor.getByRole('textbox', { name: 'Name' }).fill('Davit bracket');

  // An input bound to the shell OD: rename x1 → D, bind it.
  const inputs = editor.getByRole('grid', { name: 'Inputs' });
  await editor.getByRole('button', { name: 'Add row' }).first().click();
  await typeInCell(page, inputs.locator('[data-cell="0:0"]'), 'D');
  await typeInCell(page, inputs.locator('[data-cell="0:3"]'), 'shell.OD');
  await expect(inputs.locator('[data-cell="0:3"]')).toHaveText('shell.OD');
  // The harness starts at the vessel's shell: OD = 2976 + 2·12 = 3000 (binding).
  await expect(inputs.locator('[data-cell="0:4"]')).toContainText('3000');

  // The plate width follows the shell: w = 0.1*D = 300 → 300 × 100 × 10 = 0.0003 m³ × 7850 = 2.355 kg, shown 2.36.
  const prims = editor.getByRole('grid', { name: 'Primitives' });
  await typeInCell(page, prims.locator('[data-cell="0:3"]'), 'w=0.1*D; h=100; t=10');
  await expect.poll(() => kg(total)).toBe(2.36);
  // A typo is caught on the cell before saving.
  await typeInCell(page, prims.locator('[data-cell="0:2"]'), 'nn');
  await expect(editor.getByTestId('part-diagnostics')).toContainText('nn');
  await typeInCell(page, prims.locator('[data-cell="0:2"]'), '2');
  // Two plates: 4.71 kg.
  await expect.poll(() => kg(total)).toBeCloseTo(4.71, 2);

  // Test harness: evaluate at shell OD = 4000 → w = 400: 0.0004 × 7850 × 2 = 6.28 kg.
  await editor
    .getByTestId('part-harness')
    .getByRole('textbox', { name: /shell\.OD/ })
    .fill('4000');
  await expect.poll(() => kg(total)).toBeCloseTo(6.28, 2);

  // The preview draws both views.
  await expect(editor.getByTestId('part-preview').locator('rect').first()).toBeVisible();
  await editor.getByRole('radio', { name: 'Plan' }).click();
  await expect(editor.getByRole('radio', { name: 'Plan' })).toHaveAttribute('aria-checked', 'true');

  const axe = await new AxeBuilder({ page }).include('[data-testid="part-editor"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  await editor.getByRole('button', { name: 'Save to project' }).click();
  await expect(editor.getByRole('status')).toContainText('Saved to this project');
  await editor.getByRole('button', { name: 'Close' }).click();
  await expect(editor).toBeHidden();

  // Use it: an attachment row with the new part, weighed by the kernel at this vessel (D = 3000): 4.71 kg,
  // shown at the project's item rounding (1 kg) as 5.
  const grid = page.getByRole('grid', { name: 'Attachments and loose weights' });
  await page.getByRole('button', { name: 'Add row' }).first().click();
  await grid.locator('[data-cell="0:1"]').click();
  await page.keyboard.type('Davit bracket');
  await page.keyboard.press('Enter');
  await expect(grid.locator('[data-cell="0:1"]')).toContainText('Davit bracket');
  // The weight cell also holds the basis tooltip; the weight is the leading number.
  const weight = grid.locator('[data-cell="0:9"]');
  await expect
    .poll(async () => parseFloat(((await weight.textContent()) ?? '').match(/^\s*[\d.]+/)?.[0] ?? 'NaN'))
    .toBe(5);
});

test('part-editor-close-asks-before-discarding', async ({ page }) => {
  await drum(page);
  await page.getByRole('button', { name: 'New part' }).click();
  const editor = page.getByTestId('part-editor');
  await editor.getByRole('textbox', { name: 'Name' }).fill('Scratch');
  await page.keyboard.press('Escape');
  await expect(editor.getByRole('alertdialog')).toBeVisible();
  await editor.getByRole('button', { name: 'Keep editing' }).click();
  await expect(editor.getByRole('textbox', { name: 'Name' })).toHaveValue('Scratch');
  await editor.getByRole('button', { name: 'Close' }).click();
  await editor.getByRole('button', { name: 'Discard' }).click();
  await expect(editor).toBeHidden();
});
