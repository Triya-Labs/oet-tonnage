// M3.1: the shared EditableTable in the component lab (lab.html), driven like a user would:
// keyboard-only editing, a 300-row paste from Excel through the column-mapping dialog, and an
// accessibility scan in both themes.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

const grid = (page: Page) => page.getByRole('grid', { name: 'Sample nozzles' });
const cell = (page: Page, row: number, col: number) => grid(page).locator(`[data-cell="${row}:${col}"]`);
// Column order in sample.ts: mark qty nps rating type schedule projection blind projectionIn
const MARK = 0;
const NPS = 2;
const PROJECTION = 6;

async function paste(page: Page, text: string) {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press('ControlOrMeta+V');
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('edit-nozzles-with-keyboard-only', async ({ page }) => {
  const problems = watch(page);
  await page.goto('/lab.html');
  await expect(grid(page)).toBeVisible();
  // Tab from the page lands on the grid's one tabbable cell.
  await page.getByRole('checkbox', { name: 'Comfortable rows' }).focus();
  await page.keyboard.press('Tab');
  await expect(cell(page, 0, MARK)).toBeFocused();

  // Type over a cell, Tab commits and moves on.
  await page.keyboard.type('N10');
  await page.keyboard.press('Tab');
  await expect(cell(page, 0, MARK)).toHaveText('N10');
  await expect(cell(page, 0, 1)).toBeFocused();

  // Type-ahead select.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.type('8"');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, NPS)).toHaveText('8');
  await expect(cell(page, 1, NPS)).toBeFocused();

  // An explicit unit converts through core units: 10 in = 254 mm.
  for (let i = 0; i < PROJECTION - NPS; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('10 in');
  await page.keyboard.press('Enter');
  await expect(cell(page, 1, PROJECTION)).toHaveText('254');

  // Inline validation: a duplicate mark is flagged on the cell and counted.
  // Enter moved down to row 3; back to row 1's mark and give it row 2's mark.
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('N2');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, MARK)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('2 errors')).toBeVisible();

  // Ctrl+Enter adds a row; Ctrl+D duplicates; Ctrl+Delete deletes.
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('4 rows')).toBeVisible();
  await expect(cell(page, 2, MARK)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+D');
  await expect(page.getByText('5 rows')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Delete');
  await page.keyboard.press('ControlOrMeta+Delete');
  await expect(page.getByText('3 rows')).toBeVisible();
  expect(problems).toEqual([]);
});

test('paste-300-nozzles', async ({ page }) => {
  const problems = watch(page);
  await page.goto('/lab.html');
  await cell(page, 0, MARK).click();
  const header = 'Mark\tQty\tNPS\tClass\tType\tSch\tProjection (mm)\tBlind';
  const lines = Array.from(
    { length: 300 },
    (_, i) => `N${i + 1}\t1\t${['2', '3', '4', '6', '8'][i % 5]}\t300\tWN\t40\t${200 + (i % 3) * 50}\tN`,
  );
  await paste(page, [header, ...lines].join('\r\n') + '\r\n');

  const dialog = page.getByRole('dialog', { name: 'Map pasted columns' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('300 rows and 8 columns on the clipboard.')).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'First row is a header' })).toBeChecked();
  const started = Date.now();
  await dialog.getByRole('button', { name: 'Paste rows' }).click();
  await expect(page.getByText('300 rows', { exact: true })).toBeVisible();
  const elapsed = Date.now() - started;
  console.log(`paste-300-nozzles: dialog confirm → 300 rows rendered in ${elapsed} ms`);
  expect(elapsed).toBeLessThan(2000);
  await expect(page.getByText('Pasted 300 rows.')).toBeVisible();
  await expect(cell(page, 299, MARK)).toHaveText('N300');
  // line 300: i = 299, 299 mod 3 = 2 → 200 + 2 × 50 = 300 mm
  await expect(cell(page, 299, PROJECTION)).toHaveText('300');

  // The mapping is remembered: the same shape pastes without the dialog.
  await cell(page, 0, MARK).click();
  await paste(page, `${header}\r\nA1\t2\t10\t150\tSO\t80\t300\tY\r\n`);
  await expect(dialog).toBeHidden();
  await expect(cell(page, 0, MARK)).toHaveText('A1');
  await expect(page.getByText(/Used the saved column mapping/)).toBeVisible();
  expect(problems).toEqual([]);
});

test('copy-a-cell-to-the-clipboard', async ({ page }) => {
  await page.goto('/lab.html');
  await cell(page, 1, PROJECTION).click();
  await page.keyboard.press('ControlOrMeta+C');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('150');
});

for (const theme of ['light', 'dark'] as const) {
  test(`editable-table-no-axe-violations-${theme}`, async ({ page }) => {
    await page.goto('/lab.html');
    if (theme === 'dark') await page.getByRole('checkbox', { name: 'Dark theme' }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // An invalid cell with its message showing, and the type-ahead list open.
    await cell(page, 1, MARK).dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('N1');
    await page.keyboard.press('Enter');
    await cell(page, 0, NPS).click();
    await page.keyboard.type('1');
    await expect(page.getByRole('listbox')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
      [],
    );
  });
}
