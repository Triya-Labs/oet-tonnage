// The data book out to Excel and back (ADR-0125). `fixtures/company-saddles.xlsx` is the blank saddle form saved from the
// app, filled in with four made-up size steps and saved by LibreOffice, as a colleague would send it.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';

const book = (page: Page) => page.getByTestId('data-book');

test('a-company-saddle-table-from-excel', async ({ page }) => {
  await newProject(page, 'Excel');
  const dialog = await openQuickStart(page, null, 'D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await create(page, dialog);
  await page.getByRole('tab', { name: 'Supports' }).click();
  await expect(page.getByRole('textbox', { name: 'Web and end rib thickness' })).toHaveValue('12.7');

  await page.getByTestId('data-book-open').click();
  await page.getByTestId('excel-input').setInputFiles('e2e/fixtures/company-saddles.xlsx');
  const review = page.getByTestId('excel-review');
  await expect(review).toContainText('Saddles: becomes your own table with 4 rows.');
  await expect(review).toContainText('will apply to this project');
  const axe = await new AxeBuilder({ page }).include('[data-testid="data-book"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await review.getByRole('button', { name: 'Use these values' }).click();
  await expect(book(page)).toContainText('The values of the file are in the data book.');
  // The same file again has nothing new.
  await page.getByTestId('excel-input').setInputFiles('e2e/fixtures/company-saddles.xlsx');
  await expect(review).toContainText('Every value in the file is already in the data book.');
  await review.getByRole('button', { name: 'Close' }).click();
  await book(page).getByRole('button', { name: 'Close' }).click();
  // Outside diameter 2020 mm: the step up to 2400 mm has a 14 mm web.
  await expect(page.getByRole('textbox', { name: 'Web and end rib thickness' })).toHaveValue('14');
  await expect(page.getByTestId('support-why')).toContainText('company table');
});

test('every-table-out-and-in-changes-nothing', async ({ page }, info) => {
  await newProject(page, 'Excel');
  await page.getByTestId('data-book-open').click();
  await book(page).getByRole('button', { name: 'Save to Excel' }).click();
  await expect(book(page).getByRole('button', { name: 'Only my changes' })).toBeDisabled();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    book(page).getByRole('button', { name: 'All tables' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('Tonnage data book.xlsx');
  const path = info.outputPath('book.xlsx');
  await file.saveAs(path);
  await page.getByTestId('excel-input').setInputFiles(path);
  await expect(page.getByTestId('excel-review')).toContainText(
    'Every value in the file is already in the data book.',
  );
});
