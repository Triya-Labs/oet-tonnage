// One list of attachments and internals, and the usual items nobody has decided on (M9 step 5, ADR-0137).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function column(page: Page) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2400');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('24000');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

test('add-an-item-from-the-list-and-open-its-sizes', async ({ page }) => {
  await column(page);
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await page.getByRole('button', { name: 'Add an item' }).click();
  const list = page.getByTestId('catalogue');
  await expect(list.getByRole('button', { name: 'Column', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await list.getByRole('searchbox').fill('davit');
  await list.getByRole('button', { name: /^Top davit/ }).click();
  await list.getByRole('button', { name: /^Add top davit/ }).click();
  await expect(list.getByRole('status')).toHaveText('Top davit for lifting internals added to C-101.');
  await expect(list.getByRole('button', { name: /^Top davit/ })).toContainText('Included');
  await list.getByRole('button', { name: 'Open its sizes' }).click();
  await expect(list).toBeHidden();
  // Its row is there with a weight, and its sizes are open under the table.
  const grid = page.getByRole('grid', { name: 'Attachments' });
  await expect(grid.locator('[data-cell="0:1"]')).toHaveText('Top davit');
  await expect(grid.locator('[data-cell="0:8"]')).toHaveText(/[1-9]/);
  await expect(page.getByRole('heading', { name: 'Top davit: sizes' })).toBeVisible();
});

test('settle-the-usual-items-from-the-list-of-checks', async ({ page }) => {
  await column(page);
  await page.getByRole('button', { name: /not entered/ }).click();
  await page.getByRole('button', { name: /Usual items not settled/ }).click();
  const list = page.getByTestId('catalogue');
  const summary = list.getByTestId('catalogue-summary');
  await expect(list.getByRole('checkbox', { name: 'Only what is still open' })).toBeChecked();
  const open = Number(/^(\d+) of/.exec((await summary.textContent())!)![1]);
  expect(open).toBeGreaterThan(3);
  await expect(list.locator('li')).toHaveCount(open);

  await list.getByRole('button', { name: /^Tailing lug/ }).click();
  await list.getByRole('button', { name: 'Not needed on C-101' }).click();
  await expect(summary).toHaveText(new RegExp(`^${open - 1} of`));
  await expect(list.getByText('You marked it as not needed.')).toBeVisible();
  await list.getByRole('button', { name: 'Ask again' }).click();
  await expect(summary).toHaveText(new RegExp(`^${open} of`));
  await list.getByRole('button', { name: 'Counted another way' }).click();
  await expect(summary).toHaveText(new RegExp(`^${open - 1} of`));
  // Escape closes it, and the answer is one step to undo.
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
});

test('a-tank-keeps-its-internals-with-the-attachments', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: /Tank/ }).click({ force: true });
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await page.getByRole('button', { name: 'Add an item' }).click();
  const list = page.getByTestId('catalogue');
  await list.getByRole('button', { name: /^Stilling well/ }).click();
  await list.getByRole('button', { name: /^Add stilling well/ }).click();
  await list.getByRole('button', { name: 'Open its sizes' }).click();
  await expect(page.getByRole('grid', { name: 'Attachments' }).locator('[data-cell="0:1"]')).toHaveText(
    /Stilling well/,
  );
});

for (const dark of [false, true])
  test(`no-axe-violations-catalogue-${dark ? 'dark' : 'light'}`, async ({ page }) => {
    await column(page);
    if (dark) await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await page.getByRole('tab', { name: 'Attachments' }).click();
    await page.getByRole('button', { name: 'Add an item' }).click();
    await page
      .getByTestId('catalogue')
      .getByRole('button', { name: /^Lifting lugs/ })
      .click();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
