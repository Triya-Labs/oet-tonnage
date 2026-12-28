// The equipment list (M9 step 6, ADR-0140): a register of 20 items goes in by paste with every size right, an item is
// copied, compared with its datasheet and opened; the page passes the accessibility rules in both themes.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { TWENTY, twentyText } from '../src/list/twenty';

test.use({ actionTimeout: 10_000, viewport: { width: 1366, height: 768 } });

const grid = (page: Page) => page.getByRole('grid', { name: 'Equipment list' });
const cell = (page: Page, row: number, col: number) => grid(page).locator(`[data-cell="${row}:${col}"]`);

async function pasteTwenty(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await expect(page.getByRole('heading', { name: 'Equipment list' })).toBeVisible();
  await page.getByRole('button', { name: 'Paste from Excel' }).click();
  await page.getByLabel('Rows from Excel').fill(twentyText());
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Paste rows' }).click();
  await expect(grid(page).locator('tbody tr')).toHaveCount(20);
}

test('twenty-items-by-paste-with-every-size-right', async ({ page }) => {
  await pasteTwenty(page);
  await expect(page.getByLabel('Pressure in')).toHaveValue('kgcm2');
  for (const [i, [cells, diameter, length]] of TWENTY.entries()) {
    await expect(cell(page, i, 0)).toContainText(cells[0]);
    await expect(cell(page, i, 4)).toHaveText(String(diameter));
    await expect(cell(page, i, 5)).toHaveText(String(length));
    // A preliminary thickness and a weight for each.
    await expect(cell(page, i, 9)).toHaveText(/^[1-9][\d.–]*\* preliminary/);
    await expect(cell(page, i, 11)).toHaveText(/\d+\.\d\d/);
  }
  await expect(cell(page, 0, 6)).toHaveText('3.5 / FV');
  await expect(cell(page, 12, 6)).toHaveText('10 / 15');
  // 18 rows of one and two of two.
  await expect(page.getByTestId('list-total')).toContainText('t for 22 items');
  // The whole paste is one step.
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect(grid(page).locator('tbody tr')).toHaveCount(0);
});

test('type-a-thickness-copy-an-item-and-open-it', async ({ page }) => {
  await pasteTwenty(page);
  await cell(page, 2, 9).click();
  await page.keyboard.type('16');
  await page.keyboard.press('Enter');
  await expect(cell(page, 2, 9)).toHaveText('16.0');
  await expect(cell(page, 2, 9)).toHaveAttribute('data-own', 'true');
  // Cleared, it is worked out again.
  await cell(page, 2, 9).click();
  await page.keyboard.press('Delete');
  await expect(cell(page, 2, 9)).toHaveText(/\* preliminary/);

  await cell(page, 2, 0).click();
  await page.keyboard.press('Control+d');
  await expect(cell(page, 3, 0)).toContainText('V-103 (2)');
  await expect(grid(page).locator('tbody tr')).toHaveCount(21);

  await cell(page, 3, 0).getByRole('button', { name: 'Open this item' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-103 (2)');
  await expect(page.getByRole('grid', { name: 'Elements' })).toBeVisible();
  // Back by the tree, a drawer at this width.
  await page.getByRole('button', { name: 'Show project tree' }).click();
  await page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: 'Equipment list' })
    .click();
  await expect(page.getByRole('heading', { name: 'Equipment list' })).toBeVisible();
});

test('datasheet-and-bid-weights-beside-ours', async ({ page }) => {
  await pasteTwenty(page);
  await page.getByRole('button', { name: 'Weights and comparison' }).click();
  // 9.5 t in the datasheet of V-101, read as kg; ours is close to it with full vacuum in the thickness.
  await expect(cell(page, 0, 9)).toHaveText('9500');
  await expect(cell(page, 0, 10)).toHaveText(/^−2Basis/);
  await cell(page, 0, 11).click();
  await page.keyboard.type('10.4 t');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 11)).toHaveText('10400');
  await expect(cell(page, 0, 12)).toHaveText(/^\+7Basis/);
  const totals = page.getByRole('region', { name: 'Totals by group' });
  await expect(totals.getByRole('row', { name: /^Exchangers 4/ })).toBeVisible();
  await expect(totals.getByRole('row', { name: /^Whole project 22/ })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe-equipment-list-${theme}`, async ({ page }) => {
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => [where, v.id, v.nodes.map((n) => n.html.slice(0, 160))])).toEqual([]);
    };
    await page.goto('/');
    if (theme === 'dark') await page.getByTestId('theme-toggle').click();
    await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
    await expect(page.getByRole('heading', { name: 'Equipment list' })).toBeVisible();
    await check('empty');
    await page.getByRole('button', { name: 'Paste from Excel' }).click();
    await check('paste box');
    await page.getByLabel('Rows from Excel').fill(twentyText());
    await page.getByRole('button', { name: 'Next' }).click();
    await check('columns');
    await page.getByRole('button', { name: 'Paste rows' }).click();
    await expect(grid(page).locator('tbody tr')).toHaveCount(20);
    await check('sizes');
    await page.getByRole('button', { name: 'Weights and comparison' }).click();
    await check('weights');
  });
}
