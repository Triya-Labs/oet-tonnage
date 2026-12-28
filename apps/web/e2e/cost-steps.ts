// Cost rates typed in the data book (made-up rates and currency), for the specs that need a priced project.
import { expect, type Page } from '@playwright/test';

type Row = Readonly<Record<number, string>>;

/** Types a row at the end of the table that is open in the data book, a cell at a time. */
async function addRow(page: Page, row: Row) {
  const book = page.getByTestId('data-book');
  const grid = book.getByRole('grid');
  const last = await grid.locator('tbody tr').count();
  await book.getByRole('button', { name: 'Add row' }).click();
  for (const [col, text] of Object.entries(row)) {
    await grid.locator(`[data-cell="${last}:${col}"]`).click();
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  }
  await expect(book.getByText('Fill in the marked cells to add this row.')).toBeHidden();
}

const chapter = async (page: Page, name: string) => {
  // The number of changes is part of the name once there are some.
  await page
    .getByTestId('data-book')
    .getByRole('navigation')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
};

export async function addRates(page: Page) {
  await page.getByTestId('data-book-open').click();
  await chapter(page, 'Cost rates');
  // Material, form, any grade, rate, currency.
  await addRow(page, { 0: 'Carbon steel', 1: 'Plate', 3: '2', 4: 'XC' });
  await addRow(page, { 0: 'Carbon steel', 1: 'Pipe', 3: '2.5' });
  await addRow(page, { 0: 'Carbon steel', 1: 'Forging', 3: '4' });
  await chapter(page, 'Fabrication');
  await addRow(page, { 0: 'Vertical vessel', 1: 'Carbon steel', 2: '3' });
  await chapter(page, 'Extras');
  await addRow(page, { 0: 'Painting', 1: 'Percentage', 2: '10', 3: 'Each item' });
  await addRow(page, { 0: 'Transport', 1: 'Amount', 2: '5000', 3: 'The project once' });
  await page.getByTestId('data-book').getByRole('button', { name: 'Close' }).click();
}

/** Takes every rate out again: the project has no costs then. */
export async function removeRates(page: Page) {
  await page.getByTestId('data-book-open').click();
  for (const name of ['Cost rates', 'Fabrication', 'Extras']) {
    await chapter(page, name);
    const rows = page.getByTestId('data-book').getByRole('grid').locator('tbody tr');
    while ((await rows.count()) > 0) {
      const before = await rows.count();
      await rows.first().locator('[data-cell="0:0"]').click();
      await page.keyboard.press('ControlOrMeta+Delete');
      await expect(rows).toHaveCount(before - 1);
    }
  }
  await page.getByTestId('data-book').getByRole('button', { name: 'Close' }).click();
}
