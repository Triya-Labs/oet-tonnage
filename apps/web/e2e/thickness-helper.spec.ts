// M7 item 6 (ADR-0089): the quick-thickness helper from the Elements thickness cell, the "from helper" flag,
// the maturity hint and the S table editor in the Settings tab. Every number is the kernel's.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function quickStartDrum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

const THICKNESS = 3;
const SHELL_ROW = 1; // head, shell, head (horizontal, left to right)

async function openHelper(page: Page) {
  const cell = page
    .getByRole('grid', { name: 'Elements' })
    .locator(`[data-cell="${SHELL_ROW}:${THICKNESS}"]`);
  await cell.click();
  await page.keyboard.press('Alt+Enter');
  const helper = page.getByRole('dialog', { name: 'Quick thickness (preliminary)' });
  await expect(helper).toBeVisible();
  return helper;
}

test('calculate-thickness-from-the-cell-and-apply', async ({ page }) => {
  await quickStartDrum(page);
  const cell = page
    .getByRole('grid', { name: 'Elements' })
    .locator(`[data-cell="${SHELL_ROW}:${THICKNESS}"]`);
  await expect(cell).toContainText('12');

  const helper = await openHelper(page);
  await expect(helper.getByTestId('helper-result')).toContainText('Enter the design conditions');
  // ID 2000, P 1.5 MPa, S 138 MPa, E 0.85, CA 3: t = 1.5 × 1003 / (138 × 0.85 − 0.9) = 12.925; + CA = 15.925 → 16.
  await helper.getByRole('textbox', { name: /Design pressure/ }).fill('1.5');
  await helper.getByRole('textbox', { name: /Design temperature/ }).fill('200');
  await helper.getByRole('radio', { name: 'Type S' }).check({ force: true });
  await helper.getByRole('textbox', { name: /^S ·/ }).fill('138');
  await expect(helper.getByTestId('helper-required')).toHaveText('15.9 mm');
  await expect(helper.getByTestId('helper-selected')).toHaveText('16.0 mm');
  await expect(helper.getByTestId('helper-calc-line')).toContainText('Preliminary (PRD §15)');

  // A pipe-made shell: 15.925 / (1 − 0.125) = 18.2 → 20 mm.
  await helper.getByLabel('Wall tolerance').selectOption('pipe');
  await expect(helper.getByTestId('helper-selected')).toHaveText('20.0 mm');
  await helper.getByLabel('Wall tolerance').selectOption('plate');
  await expect(helper.getByTestId('helper-selected')).toHaveText('16.0 mm');

  // Datasheet-only equipment is offered the move to Preliminary; it is not taken unasked.
  const maturity = helper.getByRole('checkbox', { name: /Preliminary/ });
  await expect(maturity).not.toBeChecked();
  await maturity.check();
  await helper.getByRole('button', { name: 'Apply thickness' }).click();
  await expect(helper).toBeHidden();

  await expect(cell).toContainText('16');
  await expect(cell.getByRole('button', { name: /from helper/ })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Maturity' })).toHaveValue('preliminary');

  // Reopened from the record: same conditions, S as typed.
  const again = await openHelper(page);
  await expect(again.getByRole('textbox', { name: /Design pressure/ })).toHaveValue('1.5');
  await expect(again.getByRole('textbox', { name: /^S ·/ })).toHaveValue('138');
  await expect(again.getByRole('checkbox', { name: /Preliminary/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(again).toBeHidden();

  // Typing another thickness removes the "from helper" mark and keeps the typed value.
  await cell.click();
  await page.keyboard.type('18');
  await page.keyboard.press('Enter');
  await expect(cell).toContainText('18');
  await expect(cell.getByRole('button', { name: /from helper/ })).toHaveCount(0);

  // One undo step each: undo the typed 18, then the helper apply.
  await page.keyboard.press('Control+z');
  await expect(cell).toContainText('16');
  await expect(cell.getByRole('button', { name: /from helper/ })).toBeVisible();
});

test('s-table-edit-changes-the-helper-and-resets', async ({ page }) => {
  await quickStartDrum(page);
  await page.getByRole('tab', { name: 'Settings' }).click();
  const section = page.getByTestId('stress-table');
  await section.getByLabel('Material').first().selectOption('SA-516 Gr.70');
  const grid = section.getByRole('grid', { name: 'S table SA-516 Gr.70' });
  await expect(grid).toBeVisible();
  const rows = grid.getByRole('row');
  const count = (await rows.count()) - 1;
  expect(count).toBeGreaterThan(2);
  // Row 0 is the lowest temperature row: S in column 2, layer in column 3.
  const s0 = grid.locator('[data-cell="0:2"]');
  const before = (await s0.textContent())!.trim();
  await expect(grid.locator('[data-cell="0:3"]')).toContainText('Table');
  await s0.click();
  await page.keyboard.type('100');
  await page.keyboard.press('Enter');
  await expect(s0).toHaveText('100');
  await expect(grid.locator('[data-cell="0:3"]')).toContainText('Project');

  // The helper reads the project's S: at the lowest bound S is that row's value.
  await page.getByRole('tab', { name: 'Elements' }).click();
  const helper = await openHelper(page);
  await helper.getByRole('textbox', { name: /Design pressure/ }).fill('1.5');
  await helper.getByRole('textbox', { name: /Design temperature/ }).fill('20');
  await helper.getByLabel('Material in the S table').selectOption('SA-516 Gr.70');
  await expect(helper.getByTestId('helper-stress')).toContainText('S 100 MPa');
  await expect(helper.getByTestId('helper-stress')).toContainText('project override');
  await page.keyboard.press('Escape');

  // Reset puts the table value back.
  await page.getByRole('tab', { name: 'Settings' }).click();
  await section.getByLabel('Material').first().selectOption('SA-516 Gr.70');
  await s0.click();
  await page.keyboard.press('Control+Delete');
  await expect(s0).toHaveText(before);
  await expect(grid.locator('[data-cell="0:3"]')).toContainText('Table');
});

test('s-table-row-can-be-added-for-a-new-material', async ({ page }) => {
  await quickStartDrum(page);
  await page.getByRole('tab', { name: 'Settings' }).click();
  const form = page.getByRole('form', { name: 'Add a row' });
  await form.getByRole('textbox', { name: 'Material' }).fill('Z-1');
  await form.getByRole('textbox', { name: /Up to/ }).fill('100');
  await form.getByRole('textbox', { name: /S \(MPa\)/ }).fill('90');
  await form.getByRole('textbox', { name: /S \(MPa\)/ }).press('Enter');
  const section = page.getByTestId('stress-table');
  await expect(section.getByLabel('Material').first()).toHaveValue('Z-1');
  await expect(section.getByRole('grid', { name: 'S table Z-1' }).locator('[data-cell="0:2"]')).toHaveText(
    '90',
  );
  await form.getByRole('textbox', { name: /Up to/ }).fill('abc');
  await form.getByRole('textbox', { name: /S \(MPa\)/ }).press('Enter');
  await expect(form).toContainText('Enter a temperature in °C');
});

for (const theme of ['light', 'dark'] as const) {
  test(`helper-dialog-and-s-table-no-axe-violations-${theme}`, async ({ page }) => {
    await quickStartDrum(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    const helper = await openHelper(page);
    await helper.getByRole('textbox', { name: /Design pressure/ }).fill('1.5');
    await helper.getByRole('textbox', { name: /Design temperature/ }).fill('200');
    await helper.getByLabel('Material in the S table').selectOption('SA-516 Gr.70');
    await expect(helper.getByTestId('helper-selected')).toBeVisible();
    const dialog = await new AxeBuilder({ page }).include('[data-testid="thickness-helper"]').analyze();
    expect(dialog.violations).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Settings' }).click();
    await expect(page.getByTestId('stress-table').getByRole('grid')).toBeVisible();
    const table = await new AxeBuilder({ page }).include('[data-testid="stress-table"]').analyze();
    expect(table.violations).toEqual([]);
  });
}
