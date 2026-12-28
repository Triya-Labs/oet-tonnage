// The data book (M9 step 3, ADR-0124). ROADMAP acceptance: one flange weight and a whole saddle table can be changed
// without leaving the data book, and the weights of the equipment follow.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';

async function drumWithNozzle(page: Page) {
  await newProject(page, 'Data book');
  const dialog = await openQuickStart(page, null, 'D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('5000');
  await create(page, dialog);
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(page.getByRole('grid', { name: 'Nozzles' }).locator('[data-cell="0:2"]')).toHaveText('2');
}
const number = (text: string | null) => Number(text!.replace(/,/g, '').match(/[\d.]+/)![0]);
const nozzleKg = async (page: Page) =>
  number(await page.getByRole('grid', { name: 'Nozzles' }).locator('[data-cell="0:16"]').textContent());
const saddleKg = async (page: Page) => number(await page.getByTestId('support-sheet-weight').textContent());
const book = (page: Page) => page.getByTestId('data-book');
const cell = (page: Page, row: number, col: number) =>
  book(page).getByRole('grid').locator(`[data-cell="${row}:${col}"]`);
async function type(page: Page, row: number, col: number, text: string) {
  await cell(page, row, col).click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test('one-flange-weight-and-a-whole-saddle-table-in-one-visit', async ({ page }) => {
  await drumWithNozzle(page);
  await expect.poll(() => nozzleKg(page)).toBeGreaterThan(0);
  const nozzle = await nozzleKg(page);
  await page.getByRole('tab', { name: 'Supports' }).click();
  const saddles = await saddleKg(page);

  await page.getByTestId('data-book-open').click();
  await expect(book(page).getByLabel('My changes apply to')).toHaveValue('project');
  // Weld neck, 2", class 150: 6 lb = 2.722 kg in the catalogue.
  await expect(cell(page, 5, 0)).toHaveText('2"');
  await expect(cell(page, 5, 1)).toHaveText('2.722');
  await type(page, 5, 1, '12.722');
  await expect(cell(page, 5, 1)).toHaveText('was 2.72212.722');

  // The whole saddle table: started from the general sizes, own steps, every web 30 mm thick.
  await book(page).getByRole('button', { name: 'Supports', exact: true }).click();
  await book(page).getByRole('button', { name: 'Make my own table from these sizes' }).click();
  const grid = book(page).getByRole('grid', { name: 'Saddle sizes' });
  const rows = (await grid.locator('tbody tr').count()) as number;
  await expect(cell(page, 3, 0)).toHaveText('2438.4');
  await type(page, 3, 0, '2500');
  await expect(cell(page, 3, 0)).toHaveText('2500');
  for (let r = 0; r < rows; r++) await type(page, r, 3, '30');
  await expect(cell(page, rows - 1, 3)).toHaveText('30');
  await book(page).getByRole('button', { name: 'Close' }).click();
  await expect(book(page)).toBeHidden();

  await expect.poll(() => saddleKg(page)).toBeGreaterThan(1.3 * saddles);
  await expect(page.getByTestId('support-why')).toContainText('company table');
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  // 12.722 − 2.722 = 10 kg more.
  await expect.poll(async () => (await nozzleKg(page)) - nozzle).toBeCloseTo(10, 1);

  // Back from the support itself.
  await page.getByRole('tab', { name: 'Supports' }).click();
  await page.getByTestId('support-table').click();
  await book(page).getByRole('button', { name: 'Go back to the general sizes' }).click();
  await book(page).getByRole('button', { name: 'Yes, drop it' }).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => saddleKg(page)).toBe(saddles);
});

test('a-section-for-all-projects-stays-and-is-offered', async ({ page }) => {
  await newProject(page, 'First');
  await page.getByTestId('data-book-open').click();
  await book(page).getByLabel('My changes apply to').selectOption('all');
  await book(page).getByRole('searchbox', { name: 'Find a table or a row' }).fill('ismc');
  await book(page).getByRole('button', { name: 'Indian ISMC', exact: true }).click();
  const grid = book(page).getByRole('grid');
  const last = await grid.locator('tbody tr').count();
  await book(page).getByRole('button', { name: 'Add row' }).click();
  await type(page, last, 0, 'ISMC 999');
  await type(page, last, 1, '99.9');
  await expect(book(page).getByText('Fill in the marked cells to add this row.')).toBeHidden();
  await book(page).getByRole('button', { name: 'Close' }).click();

  // Another project: the legs offer it.
  await expect(page.getByText(/^Saved/)).toBeVisible();
  await page.getByTestId('home-toggle').click();
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  const dialog = await openQuickStart(page, null, 'V-1');
  await dialog.getByRole('combobox', { name: 'Support' }).selectOption({ label: 'Legs' });
  await create(page, dialog);
  await page.getByRole('tab', { name: 'Supports' }).click();
  const sheet = page.getByTestId('support-sheet');
  await sheet.getByRole('button', { name: 'Channel' }).click();
  await expect(sheet.locator('option', { hasText: 'ISMC 999' })).toHaveCount(1);
});

test('nozzle-projection-for-this-project-and-for-new-ones', async ({ page }) => {
  await drumWithNozzle(page);
  await expect.poll(() => nozzleKg(page)).toBeGreaterThan(0);
  const nozzle = await nozzleKg(page);
  await page.getByTestId('data-book-open').click();
  await book(page).getByRole('button', { name: 'Nozzle projection and allowances' }).click();
  await expect(cell(page, 0, 1)).toHaveText('200');
  await type(page, 0, 1, '400');
  await expect(cell(page, 0, 1)).toHaveText('was 200400');
  await book(page).getByRole('button', { name: 'Use them for new projects' }).click();
  await expect(book(page).getByText('New projects will start with these values.')).toBeVisible();

  await book(page).getByRole('button', { name: 'Cost rates' }).click();
  await book(page).getByRole('button', { name: 'Add row' }).click();
  // Material, form, grade (any), rate, currency; the row is kept once it has them.
  for (const [col, text] of [
    [0, 'Carbon steel'],
    [1, 'Plate'],
    [3, '95'],
    [4, 'INR'],
  ] as const)
    await type(page, 0, col, text);
  await expect(cell(page, 0, 0)).toHaveText('Carbon steel');
  await expect(cell(page, 0, 2)).toHaveText('any grade');
  await expect(book(page).getByText('Fill in the marked cells to add this row.')).toBeHidden();
  await book(page).getByRole('button', { name: 'Close' }).click();
  await expect.poll(() => nozzleKg(page)).toBeGreaterThan(nozzle);

  await expect(page.getByText(/^Saved/)).toBeVisible();
  await page.getByTestId('home-toggle').click();
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByTestId('data-book-open').click();
  await book(page).getByRole('button', { name: 'Nozzle projection and allowances' }).click();
  await expect(cell(page, 0, 1)).toHaveText('was 200400');
});

for (const theme of ['light', 'dark'] as const)
  test(`data-book-is-accessible-${theme}`, async ({ page }) => {
    await newProject(page, 'Data book');
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    const opener = page.getByTestId('data-book-open');
    await opener.focus();
    await page.keyboard.press('Enter');
    await type(page, 0, 1, '1.1');
    const axe = async () =>
      (await new AxeBuilder({ page }).include('[data-testid="data-book"]').analyze()).violations.map(
        (v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(', ')}`,
      );
    expect(await axe()).toEqual([]);
    await book(page).getByRole('button', { name: 'Supports', exact: true }).click();
    await book(page).getByRole('button', { name: 'Make a blank table to fill in' }).click();
    expect(await axe()).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(book(page)).toBeHidden();
    await expect(opener).toBeFocused();
  });
