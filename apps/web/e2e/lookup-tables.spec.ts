// M4 item 3: "company-table-from-csv-changes-weight". A company standard arrives as a CSV table; it replaces a
// built-in part's lookup table in a project copy and the kernel re-weighs the attachment (PRD §12.3, ADR-0051).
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
}

async function openTables(page: Page, partId: string, scope: 'Built-in' | 'Project') {
  await page.getByRole('button', { name: /^Library/ }).click();
  const library = page.getByRole('dialog', { name: 'Library' });
  const row = library
    .getByRole('grid', { name: /by scope/ })
    .getByRole('row')
    .filter({ hasText: partId })
    .filter({ hasText: scope });
  await row.getByRole('gridcell').first().click();
  await page.keyboard.press('Space');
  await library.getByRole('button', { name: 'Edit lookup tables…' }).click();
  const tables = page.getByRole('dialog', { name: /^Lookup tables/ });
  await expect(tables).toBeVisible();
  return { library, tables };
}

async function weightOf(loc: Locator): Promise<number> {
  await expect(loc).toHaveText(/^\s*\d/);
  return parseFloat((await loc.textContent())!.match(/^\s*[\d,. ]+/)![0].replace(/[, ]/g, ''));
}

const C = { part: 1, weight: 9 };

test('company-table-from-csv-changes-weight', async ({ page }) => {
  await drum(page);

  // 1. A project copy of the built-in anchor chairs, unchanged: shell OD 2024 mm picks the 2000.001 row → 12.
  let { library, tables } = await openTables(page, 'builtin.anchor-chairs', 'Built-in');
  await expect(tables.getByText('Built-in parts are read-only', { exact: false })).toBeVisible();
  await tables.getByLabel('Try a key').fill('2024');
  await expect(tables.getByTestId('tables-try-result')).toHaveText('Row 2000.001: n_chairs = 12');
  const axe = await new AxeBuilder({ page }).include('[data-testid="part-tables-dialog"]').analyze();
  expect(axe.violations).toEqual([]);
  await tables.getByRole('button', { name: 'Save to project' }).click();
  await expect(tables.getByText('Saved builtin.anchor-chairs 1.0.0 to the project.')).toBeVisible();
  await tables.getByRole('button', { name: 'Close' }).click();
  await library.getByRole('button', { name: 'Close' }).click();

  // 2. Use it as an attachment: a project-scoped part is offered in the Part column.
  await page.getByRole('tab', { name: 'Attachments' }).click();
  const grid = page.getByRole('grid', { name: 'Attachments and loose weights' });
  const cell = (r: number, c: number) => grid.locator(`[data-cell="${r}:${c}"]`);
  await page.getByRole('button', { name: 'Add row' }).first().click();
  await cell(0, C.part).click();
  await page.keyboard.type('anchor');
  await page.keyboard.press('Enter');
  await expect(cell(0, C.part)).toContainText(/anchor/i);
  const twelve = await weightOf(cell(0, C.weight));
  expect(twelve).toBeGreaterThan(0);

  // 3. The company standard says 24 chairs from 1000 mm: import it over the project copy's table.
  ({ library, tables } = await openTables(page, 'builtin.anchor-chairs', 'Project'));
  await tables.getByTestId('tables-csv-input').setInputFiles({
    name: 'company-chairs.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('# Company std SUP-12, table 3\nD (mm),n_chairs,Remarks\n0,4,small\n1000,24,large\n'),
  });
  const csv = tables.getByTestId('csv-import');
  await expect(csv.getByTestId('csv-summary')).toHaveText(/^2 rows; drives n_chairs\./);
  await csv.getByRole('button', { name: 'Import' }).click();
  await expect(tables.getByText('Imported 2 rows into chairs.')).toBeVisible();
  await tables.getByLabel('Try a key').fill('2024');
  await expect(tables.getByTestId('tables-try-result')).toHaveText('Row 1000: n_chairs = 24');
  await tables.getByRole('button', { name: 'Save to project' }).click();
  await tables.getByRole('button', { name: 'Close' }).click();
  await library.getByRole('button', { name: 'Close' }).click();

  // Every primitive's qty is a multiple of n_chairs, so 12 → 24 chairs doubles the weight.
  await expect.poll(() => weightOf(cell(0, C.weight))).toBeCloseTo(twelve * 2, -1);
});

// The same editor inside the part editor (ADR-0050/0051): a CSV table drives an input in the test harness.
test('part-editor-table-drives-input', async ({ page }) => {
  await drum(page);
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await page
    .getByRole('combobox', { name: 'Edit part…' })
    .selectOption({ label: 'Lifting lugs · v1.0.0 · built-in' });
  const editor = page.getByTestId('part-editor');
  const total = editor.getByTestId('part-total');
  await expect(total).toHaveText(/\d/);
  const before = await total.textContent();
  const tables = editor.getByTestId('part-tables');
  await tables.getByTestId('tables-csv-input').setInputFiles({
    name: 'lug-thickness.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('t_shell (mm),t (mm)\n0,20\n10,30\n'),
  });
  await expect(tables.getByTestId('csv-summary')).toHaveText(/^2 rows; drives t\./);
  await tables.getByRole('button', { name: 'Import', exact: true }).click();
  // Shell t = 12 mm picks the 10 row, so the lug plate is 30 mm thick, from the table.
  const inputs = editor.getByRole('grid', { name: 'Inputs' });
  await expect(inputs.getByRole('row').filter({ hasText: /^t\s*mm/ })).toContainText('30 · table');
  await expect(total).not.toHaveText(before!);
  // Undo in the editor removes the table again.
  await editor.getByRole('button', { name: 'Undo' }).click();
  await expect(inputs.getByRole('row').filter({ hasText: /^t\s*mm/ })).toContainText('25 · default');
});
