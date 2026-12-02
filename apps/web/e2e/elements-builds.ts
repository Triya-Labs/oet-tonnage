// Shared e2e builders for the "add elements and combine them" stories (docs/UI-DESIGN.md Elements tab): each one
// quick-starts an equipment and then grows it only through the UI (Add row / Ctrl+Enter, type-ahead in the Type cell,
// typed dimensions), so the e2e spec asserts and the screenshots spec photographs exactly what a user can do.
import { expect, type Locator, type Page } from '@playwright/test';

export async function newProject(page: Page, name = 'Plant combinations') {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
}

/** Opens the quick-start (the Home "Equipment" button on the first one, the tree "+" afterwards). */
export async function openQuickStart(page: Page, template: string | null, tag: string) {
  const tree = page.getByRole('button', { name: /^Add an equipment to / });
  if ((await tree.count()) > 0) await tree.first().click();
  else await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await expect(dialog).toBeVisible();
  if (template) await dialog.getByRole('radio', { name: template, exact: true }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  return dialog;
}

export async function create(page: Page, dialog: Locator) {
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

/** Click a cell, type a value, commit with Enter. */
export async function setCell(grid: Locator, page: Page, row: number, col: number, value: string) {
  await grid.locator(`[data-cell="${row}:${col}"]`).click();
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
}

/** Ctrl+Enter on a row: a new row below it. */
export async function addRowBelow(grid: Locator, page: Page, row: number, col = 0) {
  await grid.locator(`[data-cell="${row}:${col}"]`).click();
  await page.keyboard.press('Control+Enter');
}

export const elementCell = (grid: Locator, row: number, col: number) =>
  grid.locator(`[data-cell="${row}:${col}"]`);
export const ELEMENT_COL = {
  type: 0,
  basis: 1,
  diameter: 2,
  thickness: 3,
  length: 4,
  flange: 5,
  small: 6,
  weight: 11,
};

/** The labelled "Add element" select above the Elements table (ADR-0098). */
export async function addElementFromPicker(page: Page, label: string) {
  await page.getByRole('combobox', { name: 'Add element' }).selectOption({ label });
}

/** Vertical column: skirt, torispherical bottom, cylinder Ø3000, cone to Ø2000, cylinder Ø2000, hemispherical top. */
export async function buildColumn(page: Page) {
  const d = await openQuickStart(page, null, 'C-101');
  await d.getByRole('textbox', { name: /Inside diameter/ }).fill('3000');
  await d.getByRole('textbox', { name: /Length TL–TL/ }).fill('12000');
  await create(page, d);
  const grid = page.getByRole('grid', { name: 'Elements' });
  await addElementFromPicker(page, 'Cone'); // lands before the top head, below the Ø3000 cylinder
  await setCell(grid, page, 3, ELEMENT_COL.small, '2000');
  await setCell(grid, page, 3, ELEMENT_COL.length, '1500');
  await addElementFromPicker(page, 'Shell');
  await setCell(grid, page, 4, ELEMENT_COL.diameter, '2000');
  await setCell(grid, page, 4, ELEMENT_COL.thickness, '10');
  await setCell(grid, page, 4, ELEMENT_COL.length, '4000');
  await setCell(grid, page, 5, ELEMENT_COL.diameter, '2000');
  await setCell(grid, page, 5, ELEMENT_COL.thickness, '10');
  await setCell(grid, page, 5, 0, 'hemi');
  await setCell(grid, page, 1, 0, 'tori');
  return grid;
}

/** Horizontal drum on saddles: torispherical left head, two shell courses of different thickness, hemispherical right. */
export async function buildDrum(page: Page) {
  const d = await openQuickStart(page, null, 'D-101');
  await d.getByRole('radio', { name: 'Horizontal' }).check();
  await d.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await d.getByRole('textbox', { name: /Length TL–TL/ }).fill('8000');
  await create(page, d);
  const grid = page.getByRole('grid', { name: 'Elements' });
  await addRowBelow(grid, page, 1); // a second shell course after the first
  await setCell(grid, page, 2, ELEMENT_COL.thickness, '16');
  await setCell(grid, page, 2, ELEMENT_COL.length, '2000');
  await setCell(grid, page, 0, 0, 'tori');
  await setCell(grid, page, 3, 0, 'hemi');
  return grid;
}

/** A vertical vessel with the chosen quick-start support: 'Legs', 'Support lugs', 'None' or the skirt default. */
export async function buildSupported(page: Page, tag: string, support: string) {
  const d = await openQuickStart(page, null, tag);
  await d.getByRole('textbox', { name: /Inside diameter/ }).fill('1800');
  await d.getByRole('textbox', { name: /Length TL–TL/ }).fill('5000');
  await d.getByRole('combobox', { name: 'Support' }).selectOption({ label: support });
  await create(page, d);
}

export async function buildExchanger(page: Page) {
  const d = await openQuickStart(page, 'Exchanger', 'E-101');
  await create(page, d);
  await page.getByRole('tab', { name: 'Elements' }).click();
  const grid = page.getByRole('grid', { name: 'Elements' });
  await addRowBelow(grid, page, 2); // a second shell course after the shell
  await setCell(grid, page, 3, ELEMENT_COL.thickness, '14');
  return grid;
}

export async function buildKettle(page: Page) {
  const d = await openQuickStart(page, 'Kettle reboiler', 'E-201');
  await create(page, d);
  await page.getByRole('tab', { name: 'Elements' }).click();
  return page.getByRole('grid', { name: 'Elements' });
}

export async function buildTank(page: Page) {
  const d = await openQuickStart(page, 'Tank', 'T-101');
  await create(page, d);
  const courses = page.getByRole('grid', { name: 'Courses' });
  await addRowBelow(courses, page, 4, 1); // a sixth course on top
  await setCell(courses, page, 5, 2, '6');
  const roof = page.getByRole('grid', { name: 'Roof', exact: true });
  await setCell(roof, page, 0, 0, 'dome');
  return { courses, roof };
}

export async function buildReactor(page: Page) {
  const d = await openQuickStart(page, 'Jacketed reactor', 'R-301');
  await create(page, d);
  const jackets = page.getByRole('grid', { name: 'Jackets' });
  await addRowBelow(jackets, page, 0);
  await setCell(jackets, page, 1, 0, 'limpet');
  // A limpet is weighed by area × a rate (no wall): clear the wall, enter 45 kg/m².
  await jackets.locator('[data-cell="1:6"]').click();
  await page.keyboard.press('Delete');
  await setCell(jackets, page, 1, 8, '45');
  return jackets;
}
