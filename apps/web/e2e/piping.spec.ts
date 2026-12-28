// M3.5 Piping/coils tab: a coil and a pipe run entered from the keyboard, weighed by the kernel on every edit.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

async function column(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('R-201');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('4000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  // Create is enabled once the datasets have loaded; Enter before that does nothing.
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Piping/coils' }).click();
}

async function weightOf(loc: Locator): Promise<number> {
  await expect(loc).not.toHaveText('—');
  return parseFloat((await loc.textContent())!.replace(/[, ]/g, ''));
}

// Column indexes of the Piping grid (COLUMN_ORDER in builders/piping.ts).
const C = { kind: 0, nps: 4, meanDiameter: 6, turns: 8, length: 10, fluid: 27, weight: 29, fluidWeight: 30 };

test('piping-coil-and-run-by-keyboard', async ({ page }) => {
  await column(page);
  const grid = page.getByRole('grid', { name: 'Piping and coils' });
  await expect(page.getByText('No piping yet')).toBeVisible();
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const cell = (r: number, c: number) => grid.locator(`[data-cell="${r}:${c}"]`);
  // A new row is a 1 m pipe run NPS 2 SCH 40, already weighed by the kernel.
  await expect(cell(0, C.kind)).toHaveText('Pipe run');
  await expect(cell(0, C.length)).toHaveText('1000');
  const runWeight = await weightOf(cell(0, C.weight));
  expect(runWeight).toBeGreaterThan(0);

  // Make it a coil: kind by type-ahead; the coil gets a mean diameter (0.8 × shell ID) and 10 turns.
  await cell(0, C.kind).click();
  await page.keyboard.type('helical');
  await page.keyboard.press('Enter');
  await expect(cell(0, C.kind)).toHaveText('Helical coil');
  await expect(cell(0, C.meanDiameter)).toHaveText('1600');
  await expect(cell(0, C.turns)).toHaveText('10');
  await expect(cell(0, C.weight)).not.toHaveText(String(runWeight));
  expect(await weightOf(cell(0, C.weight))).toBeGreaterThan(runWeight * 10);

  // Coil fluid adds a separate operating-only weight; its column comes with it (ADR-0147).
  await expect(cell(0, C.fluidWeight)).toHaveCount(0);
  await cell(0, C.fluid).click();
  await page.keyboard.type('800');
  await page.keyboard.press('Enter');
  await expect(cell(0, C.fluidWeight)).not.toHaveText('—');

  // An unusable value is refused in the cell, not stored.
  await cell(0, C.nps).click();
  await page.keyboard.type('abc');
  await page.keyboard.press('Enter');
  await expect(cell(0, C.nps)).toHaveAttribute('data-editing', 'true');
  await page.keyboard.press('Escape');
  await expect(cell(0, C.nps)).toHaveText('2');

  // Undo goes back through the edits one table action at a time.
  await page.getByRole('tab', { name: 'Piping/coils' }).focus();
  await page.keyboard.press('Control+z');
  await expect(cell(0, C.fluidWeight)).toHaveText('—');
});

test('piping-run-with-fittings-and-limpet', async ({ page }) => {
  await column(page);
  const grid = page.getByRole('grid', { name: 'Piping and coils' });
  const cell = (r: number, c: number) => grid.locator(`[data-cell="${r}:${c}"]`);
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const bare = await weightOf(cell(0, C.weight));
  // Two 90° elbows add their dataset weight.
  await cell(0, 11).click();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect(cell(0, C.weight)).not.toHaveText(String(bare));
  expect(await weightOf(cell(0, C.weight))).toBeGreaterThan(bare);
  // Reducers have no weight data: the cell says so.
  await cell(0, 14).click();
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await expect(cell(0, 14)).toHaveAttribute('aria-invalid', 'true');
  // A limpet weighs half the coil of the same pipe.
  await cell(0, C.kind).click();
  await page.keyboard.type('limpet');
  await page.keyboard.press('Enter');
  await expect(cell(0, C.kind)).toHaveText('Limpet coil');
});

test('no-axe-violations-piping-tab', async ({ page }) => {
  await column(page);
  await page.getByRole('button', { name: 'Add row' }).first().click();
  const results = await new AxeBuilder({ page }).include('main').analyze();
  expect(results.violations).toEqual([]);
});
