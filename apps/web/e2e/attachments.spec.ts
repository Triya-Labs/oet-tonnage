// M3.5 Attachments tab: a library lifting lug and a loose weight, weighed by the kernel on every edit.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

async function drum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-301');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('4000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  // Create is enabled once the datasets have loaded; Enter before that does nothing.
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Attachments' }).click();
}

// The weight cell also holds the basis tooltip; the weight is the leading number.
async function weightOf(loc: Locator): Promise<number> {
  await expect(loc).toHaveText(/^\s*\d/);
  return parseFloat((await loc.textContent())!.match(/^\s*[\d,. ]+/)![0].replace(/[, ]/g, ''));
}

// Column indexes of the Attachments grid (ATTACHMENT_COLUMN_ORDER in builders/attachments.ts).
const C = { kind: 0, part: 1, description: 2, qty: 3, kg: 7, bucket: 8, weight: 9 };

test('attachments-lug-and-loose-weight', async ({ page }) => {
  await drum(page);
  const grid = page.getByRole('grid', { name: 'Attachments and loose weights' });
  await expect(page.getByText('No attachments')).toBeVisible();
  const fab = page.getByTestId('weight-fabrication').locator('dd span').first();
  const fabBefore = await fab.textContent();
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const cell = (r: number, c: number) => grid.locator(`[data-cell="${r}:${c}"]`);
  // A new row is a library lifting lug already weighed by the kernel and counted in the fabrication weight.
  await expect(cell(0, C.kind)).toHaveText('Library part');
  const lug = await weightOf(cell(0, C.weight));
  expect(lug).toBeGreaterThan(0);
  await expect(fab).not.toHaveText(fabBefore!);

  // Two sets double the weight.
  await cell(0, C.qty).click();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect.poll(() => weightOf(cell(0, C.weight))).toBeGreaterThan(lug * 1.5);

  // A loose weight of 500 kg: kind by type-ahead, then the weight.
  await page.getByRole('button', { name: 'Add row' }).first().click();
  await cell(1, C.kind).click();
  await page.keyboard.type('loose');
  await page.keyboard.press('Enter');
  await expect(cell(1, C.kind)).toHaveText('Loose weight');
  await cell(1, C.kg).click();
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  expect(await weightOf(cell(1, C.weight))).toBe(500);

  // Undo steps back one table action at a time.
  await page.getByRole('tab', { name: 'Attachments' }).focus();
  await page.keyboard.press('Control+z');
  await expect(cell(1, C.kg)).not.toHaveText('500');

  const axe = await new AxeBuilder({ page }).include('[role="tabpanel"]').analyze();
  expect(axe.violations).toEqual([]);
});
