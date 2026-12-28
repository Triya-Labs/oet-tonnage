// The size sheet of attachments and internals (M9 step 5, ADR-0135) and their tables in the data book (ADR-0136). The
// kernel weighs; hand values are in the comments.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';

async function vessel(page: Page, tab = 'Attachments') {
  await newProject(page);
  const dialog = await openQuickStart(page, null, 'V-301');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await create(page, dialog);
  await page.getByRole('tab', { name: tab }).click();
}
const sheetOf = (page: Page) => page.getByTestId('item-sheet');
const size = (page: Page, name: string) => sheetOf(page).getByRole('textbox', { name, exact: true });
async function typeSize(page: Page, name: string, value: string) {
  await size(page, name).fill(value);
  await size(page, name).press('Enter');
}
async function addItem(page: Page, item: string, row = 0) {
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const cell = page
    .getByRole('grid', { name: 'Attachments and loose weights' })
    .locator(`[data-cell="${row}:1"]`);
  await cell.click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(item);
  await page.keyboard.press('Enter');
  await expect(cell).toHaveText(item);
}

test('sizes-of-a-lifting-lug-match-the-hand-calculation', async ({ page }) => {
  await vessel(page);
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const sheet = sheetOf(page);
  await expect(sheet.getByRole('heading', { name: 'Lifting lugs: sizes' })).toBeVisible();
  await expect(sheet.getByTestId('item-piece')).toHaveCount(4);
  await typeSize(page, 'Hole dia', '50');
  // A formula over another size of the item: 4 x 50 = 200.
  await typeSize(page, 'Lug width', '=Hole dia*4');
  await typeSize(page, 'Lug height', '250');
  await typeSize(page, 'Lug thickness', '20');
  await typeSize(page, 'Pad width', '300');
  await typeSize(page, 'Pad height', '250');
  await typeSize(page, 'Pad thickness', '12');
  // Two lugs at 7850 kg/m3: plates 2 x 0.200 x (0.250 - 0.100) x 0.020 = 9.420 kg; half discs, one whole disc of
  // 0.200 = 4.932; holes 2 x disc 0.050 = -0.617; pads 2 x 0.300 x 0.250 x 0.012 = 14.130. Sum 27.87 kg.
  await expect(sheet.getByTestId('item-weight')).toHaveText('27.9 kg in all');
  // Twice around the shell and back.
  await size(page, 'Around the shell').fill('2');
  await size(page, 'Around the shell').press('Enter');
  await expect(sheet.getByTestId('item-weight')).toHaveText('55.7 kg in all');
  await sheet.getByRole('button', { name: /^Undo Lug thickness, back to/ }).click();
  await expect(sheet.getByTestId('item-weight')).not.toHaveText('55.7 kg in all');
  await sheet.getByRole('button', { name: 'Undo all typed sizes' }).click();
  await expect(sheet.getByRole('button', { name: /^Undo / })).toHaveCount(0);
});

test('a-bracket-takes-its-size-from-the-table-in-the-data-book', async ({ page }) => {
  await vessel(page);
  await addItem(page, 'Pipe support brackets');
  const sheet = sheetOf(page);
  // NPS 6 pipe, 300 mm from the shell: the light bracket of 14.97 kg.
  await expect(sheet.getByTestId('item-weight')).toHaveText('15.0 kg in all');
  await expect(sheet.getByTestId('sized-by')).toContainText('bracket for NPS 6 pipe full of water');
  await sheet.getByRole('button', { name: 'See or change the whole size table' }).click();
  await expect(page.getByRole('heading', { name: 'Pipe support brackets by pipe size' })).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test('pieces-of-a-built-in-item-open-as-a-copy-of-your-own', async ({ page }) => {
  await vessel(page);
  await addItem(page, 'Pipe support brackets');
  await sheetOf(page).getByRole('button', { name: 'Change its pieces' }).click();
  const own = page.getByTestId('custom-part');
  await expect(own).toBeVisible();
  // The copy starts with what the table gave: 14.97 kg.
  await expect(own.getByTestId('part-kg')).toHaveText(/15\.0/);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(sheetOf(page).getByTestId('item-weight')).toHaveText('15.0 kg in all');
});

test('the-sheet-has-no-axe-violations-in-either-theme', async ({ page }) => {
  await vessel(page);
  await addItem(page, 'Insulation support rings');
  await typeSize(page, 'Ring width', '60');
  await page.getByText('More sizes').click();
  await page.getByText('Sizes for a formula').click();
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await page.waitForTimeout(400);
    const axe = await new AxeBuilder({ page })
      .include('[role="tabpanel"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations.map((v) => `${theme} ${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  }
});

test('imperial-shows-no-metric-sizes', async ({ page }) => {
  await vessel(page);
  await addItem(page, 'Skirt openings and vents');
  await page.getByRole('button', { name: 'Imperial' }).click();
  await expect(sheetOf(page)).toContainText('Sizes from the size table: skirt OD');
  expect(await sheetOf(page).textContent()).not.toMatch(/\d ?(mm|kg|m)\b/);
  await typeSize(page, 'Opening width', '24');
  await expect(size(page, 'Opening width')).toHaveValue('24');
});
