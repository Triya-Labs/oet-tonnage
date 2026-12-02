// Audit story (UI-DESIGN Elements tab, PRD §8.2/§8.5): elements and supports can be added and combined freely by
// the user in the UI. Each test grows an equipment from its quick-start only through Add row / Ctrl+Enter, the Type
// cell and typed dimensions, then checks the stack, the kernel's weights and that nothing is reported as an error.
import { expect, test, type Page } from '@playwright/test';
import {
  addElementFromPicker,
  buildColumn,
  buildDrum,
  buildExchanger,
  buildKettle,
  buildReactor,
  buildSupported,
  buildTank,
  elementCell,
  newProject,
  create,
  openQuickStart,
} from './elements-builds';

const fab = (page: Page) => page.getByTestId('weight-fabrication').locator('dd span').first();

test('column-cylinder-cone-cylinder-with-different-heads-and-skirt', async ({ page }) => {
  await newProject(page);
  const grid = await buildColumn(page);
  const types = ['Skirt', 'Torispherical head', 'Shell', 'Cone', 'Shell', 'Hemispherical head'];
  for (const [i, type] of types.entries()) await expect(elementCell(grid, i, 0)).toHaveText(type);
  // Cone small end 2000, from the Ø3000 course to the Ø2000 course; every row weighed by the kernel.
  await expect(elementCell(grid, 3, 6)).toHaveText('2000');
  for (let i = 0; i < 6; i++) await expect(elementCell(grid, i, 11)).toHaveText(/^\d/);
  await expect(fab(page)).not.toHaveText(/^0\.00/);
  await expect(page.getByRole('main').getByText(/^0 errors · 0 warnings/)).toBeVisible();
  await page.getByRole('tab', { name: 'Supports' }).click();
  // Quick-start's skirt brought its base ring and anchor chairs.
  const supports = page.getByRole('grid', { name: 'Supports' });
  await expect(supports.getByText('Skirt base ring')).toBeVisible();
  await expect(supports.getByText('Anchor chairs')).toBeVisible();
});

test('drum-different-heads-each-end-two-courses-on-saddles', async ({ page }) => {
  await newProject(page);
  const grid = await buildDrum(page);
  const types = ['Torispherical head', 'Shell', 'Shell', 'Hemispherical head'];
  for (const [i, type] of types.entries()) await expect(elementCell(grid, i, 0)).toHaveText(type);
  await expect(elementCell(grid, 2, 3)).toHaveText('16.0');
  await expect(page.getByRole('main').getByText(/^0 errors/)).toBeVisible();
  await page.getByRole('tab', { name: 'Supports' }).click();
  await expect(page.getByRole('grid', { name: 'Supports' }).getByText('Saddle set')).toBeVisible();
  // Saddles can be changed to another support kind on the same row (type-ahead in the Part cell).
  const supports = page.getByRole('grid', { name: 'Supports' });
  await supports.locator('[data-cell="0:0"]').click();
  await page.keyboard.type('lugs');
  await page.keyboard.press('Enter');
  await expect(supports.locator('[data-cell="0:0"]')).toHaveText('Support lugs (brackets)');
});

test('vessel-supports-legs-lugs-and-none-from-the-quick-start', async ({ page }) => {
  await newProject(page);
  await buildSupported(page, 'V-201', 'Legs');
  await page.getByRole('tab', { name: 'Supports' }).click();
  await expect(page.getByRole('grid', { name: 'Supports' }).getByText('Leg set')).toBeVisible();
  await buildSupported(page, 'V-202', 'Support lugs');
  await page.getByRole('tab', { name: 'Supports' }).click();
  await expect(
    page.getByRole('grid', { name: 'Supports' }).getByText('Support lugs (brackets)'),
  ).toBeVisible();
  await buildSupported(page, 'V-203', 'None');
  await page.getByRole('tab', { name: 'Supports' }).click();
  await expect(page.getByRole('grid', { name: 'Supports' }).getByRole('row')).toHaveCount(1);
  // None, then the user adds one: Add row gives the leg set of a vertical vessel.
  await page.getByRole('button', { name: 'Add row' }).first().click();
  await expect(page.getByRole('grid', { name: 'Supports' }).getByText('Leg set')).toBeVisible();
});

test('column-on-a-ring-girder-from-the-quick-start', async ({ page }) => {
  // ADR-0106/0107: the quick-start's fifth vertical support is the built-in ring girder; the kernel weighs it with
  // no diagnostics and the sketch draws it beside the shell.
  await newProject(page);
  await buildSupported(page, 'C-701', 'Ring girder');
  await expect(page.getByRole('main').getByText(/^0 errors · 0 warnings/)).toBeVisible();
  await expect(page.locator('path', { has: page.locator('title', { hasText: 'ring-girder' }) })).toHaveCount(
    1,
  );
  await page.getByRole('tab', { name: 'Supports' }).click();
  const supports = page.getByRole('grid', { name: 'Supports' });
  await expect(supports.locator('[data-cell="0:0"]')).toHaveText('Ring girder support');
  await expect(supports.locator('[data-cell="0:5"]')).toHaveText(/^\d/);
});

test('exchanger-adds-a-shell-course-and-the-kettle-has-a-cone', async ({ page }) => {
  await newProject(page);
  const grid = await buildExchanger(page);
  await expect(elementCell(grid, 3, 0)).toHaveText('Shell');
  await expect(elementCell(grid, 3, 3)).toHaveText('14.0');
  await buildKettle(page);
  const kettle = page.getByRole('grid', { name: 'Elements' });
  const rows = await kettle.getByRole('row').count();
  const names: string[] = [];
  for (let i = 0; i < rows - 1; i++) names.push((await elementCell(kettle, i, 0).textContent()) ?? '');
  expect(names).toContain('Cone');
  expect(names.filter((n) => n === 'Shell').length).toBeGreaterThanOrEqual(2);
});

test('tank-adds-a-course-and-swaps-the-roof-type', async ({ page }) => {
  await newProject(page);
  const { courses, roof } = await buildTank(page);
  await expect(courses.getByRole('row')).toHaveCount(7); // header + 6
  await expect(elementCell(courses, 5, 2)).toHaveText('6.0');
  await expect(elementCell(roof, 0, 0)).toHaveText(/dome/i);
});

test('reactor-adds-a-second-jacket-of-another-kind', async ({ page }) => {
  await newProject(page);
  const jackets = await buildReactor(page);
  await expect(jackets.getByRole('row')).toHaveCount(3);
  await expect(elementCell(jackets, 1, 0)).toHaveText(/limpet/i);
  await expect(page.getByRole('main').getByText(/^0 errors/)).toBeVisible();
});

test('add-element-picker-places-skirt-first-and-heads-last', async ({ page }) => {
  await newProject(page);
  const d = await openQuickStart(page, null, 'V-301');
  await create(page, d);
  const grid = page.getByRole('grid', { name: 'Elements' });
  await expect(grid.getByRole('row')).toHaveCount(5); // skirt, head, shell, head + header
  await addElementFromPicker(page, 'Cone');
  await addElementFromPicker(page, 'Spool');
  await addElementFromPicker(page, 'Flat head');
  const types = [
    'Skirt',
    '2:1 ellipsoidal head',
    'Shell',
    'Cone',
    'Spool',
    '2:1 ellipsoidal head',
    'Flat head',
  ];
  // A head after the closing head is appended as asked; the old closing head is now mid-stack, where it divides the
  // vessel (ADR-0099): no stack error on its cell.
  for (const [i, type] of types.entries()) await expect(elementCell(grid, i, 0)).toContainText(type);
  await expect(elementCell(grid, 5, 0)).not.toContainText('vessel stack');
  // One undo step per addition.
  await page.getByRole('tab', { name: 'Elements' }).focus();
  await page.keyboard.press('Control+z');
  await expect(grid.getByRole('row')).toHaveCount(7);
});
