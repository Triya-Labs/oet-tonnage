// M3.3: quick-start → Elements tab → sketch → live weights. A datasheet's main data becomes a complete vessel
// in one dialog; the Elements grid edits it from the keyboard and every number on screen is the kernel's.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function quickStartDrum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await expect(dialog).toBeVisible();
  // Keyboard first: the tag field has focus.
  await expect(dialog.getByRole('textbox', { name: 'Tag' })).toBeFocused();
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await expect(dialog.getByRole('combobox', { name: 'Support' })).toHaveValue('saddles');
  await dialog.getByRole('textbox', { name: /Insulation thickness/ }).fill('50');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
}

test('quick-start-to-five-weights', async ({ page }) => {
  await quickStartDrum(page);
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('D-101');
  const grid = page.getByRole('grid', { name: 'Elements' });
  // Head, shell (6000 − 2 × 50), head.
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect(grid.locator('[data-cell="1:4"]')).toHaveText('5900');
  // Five weights, live and non-zero; operating includes the insulation, hydrotest the water.
  for (const w of ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro']) {
    const dd = page.getByTestId(`weight-${w}`).locator('dd');
    await expect(dd).toHaveAttribute('data-live', 'true');
    await expect(dd.locator('span').first()).not.toHaveText(/^0\.00/);
  }
  await expect(page.getByRole('img', { name: 'Elevation sketch of D-101' })).toBeVisible();
  await expect(page.locator('figcaption').getByText('TL–TL 6000 mm', { exact: false })).toBeVisible();

  // Keyboard edit in the grid: shell thickness 12 → 16; the shell's weight and the fabrication total change.
  const fab = page.getByTestId('weight-fabrication').locator('dd span').first();
  const before = await fab.textContent();
  const shellWeight = grid.locator('[data-cell="1:11"]');
  const weightBefore = await shellWeight.textContent();
  await grid.locator('[data-cell="1:3"]').click();
  await page.keyboard.type('16');
  await page.keyboard.press('Enter');
  await expect(grid.locator('[data-cell="1:3"]')).toHaveText('16.0');
  await expect(shellWeight).not.toHaveText(weightBefore!);
  await expect(fab).not.toHaveText(before!);

  // Hovering an element in the sketch highlights its row; Ctrl+Z (outside a text field) undoes the edit.
  await page.locator('[data-testid="vessel-sketch"] path[data-element-id]').nth(1).hover();
  await expect(page.locator('[data-testid="vessel-sketch"] path[data-hovered="true"]')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Elements' }).focus();
  await page.keyboard.press('Control+z');
  await expect(grid.locator('[data-cell="1:3"]')).toHaveText('12.0');
  await expect(fab).toHaveText(before!);
});

test('elements-grid-adds-a-cone-by-keyboard', async ({ page }) => {
  await quickStartDrum(page);
  const grid = page.getByRole('grid', { name: 'Elements' });
  // Ctrl+Enter on the shell adds a shell below it, sized like the shell; type changes to cone with Enter.
  await grid.locator('[data-cell="1:0"]').click();
  await page.keyboard.press('Control+Enter');
  await expect(grid.getByRole('row')).toHaveCount(5);
  await page.keyboard.type('cone');
  await page.keyboard.press('Enter');
  await expect(grid.locator('[data-cell="2:0"]')).toHaveText('Cone');
  // A cone gets a small end equal to its diameter; a horizontal stack holds a concentric cone (ADR-0099), so no error.
  await expect(grid.locator('[data-cell="2:6"]')).toHaveText('2000');
  await expect(page.getByRole('main').getByText(/^0 errors/)).toBeVisible();
});

test('no-axe-violations-quick-start-and-elements', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Create' })).toBeEnabled();
  const axe = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  let { violations } = await axe();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('grid', { name: 'Elements' })).toBeVisible();
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  ({ violations } = await axe());
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});
