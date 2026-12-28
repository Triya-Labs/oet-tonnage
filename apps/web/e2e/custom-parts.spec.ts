// M9 step 4 (ADR-0132): the custom part sheet. The first test is the roadmap's acceptance check: a chimney tray with
// beams built from nothing matches its hand calculation. Weights are the kernel's; the hand values are in the comments.
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

/** kg/m of a section, from the vendored table. */
function perM(designation: string): number {
  const file = JSON.parse(
    readFileSync(new URL('../../../datasets/section.is.json', import.meta.url), 'utf8'),
  ) as { columns: string[]; rows: (string | number)[][] };
  const row = file.rows.find((r) => r[file.columns.indexOf('designation')] === designation)!;
  return Number(row[file.columns.indexOf('kgPerM')]);
}

async function column(page: Page, o: { tab?: string; units?: 'Imperial'; tag?: string } = {}) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await addColumn(page, o.tag ?? 'C-101');
  if (o.units) await page.getByRole('button', { name: o.units }).click();
  await page.getByRole('tab', { name: o.tab ?? 'Internals' }).click();
}

async function addColumn(page: Page, tag: string) {
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2400');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('12000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('16');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
  const create = dialog.getByRole('button', { name: 'Create' });
  await expect(create).toBeEnabled();
  await create.click();
  await expect(dialog).toBeHidden();
}

const sheetOf = (page: Page) => page.getByTestId('custom-part');
const build = (page: Page) => page.getByRole('button', { name: 'Build your own part' }).click();
const shape = (page: Page, name: string) =>
  sheetOf(page)
    .getByRole('navigation', { name: 'Add a piece' })
    .getByRole('button', { name, exact: true })
    .click();
const piece = (page: Page, n: number) => sheetOf(page).getByRole('listitem', { name: `Piece ${n}:` });
async function kg(loc: Locator): Promise<number> {
  await expect(loc).toHaveText(/\d/);
  return parseFloat((await loc.textContent())!.replace(/[^\d.-]/g, ''));
}
const total = (page: Page) => kg(sheetOf(page).getByTestId('part-kg'));

test('chimney-tray-from-nothing-matches-hand-calculation', async ({ page }) => {
  await column(page);
  await build(page);
  const sheet = sheetOf(page);
  await sheet.getByRole('textbox', { name: 'Name of the part' }).fill('Chimney tray');
  const type = (text: string) => page.keyboard.type(text);
  const next = () => page.keyboard.press('Enter');

  // The cursor is in the first box of a new piece; Enter goes on to the next one.
  await shape(page, 'Disc');
  await type('=Shell ID - 60');
  await next();
  await type('6');
  // Deck ø2340 × 6: π/4 · 2.34² · 0.006 · 7850 = 202.6 kg.
  await expect.poll(() => total(page)).toBe(203);

  // Holes for the risers: 12 discs ø200 taken out, −17.8 kg.
  await shape(page, 'Disc');
  await type('200');
  await next();
  await type('6');
  await next();
  await type('-12');
  expect(await kg(piece(page, 2).getByTestId('piece-kg'))).toBe(-17.8);
  await expect(piece(page, 2)).toContainText('Taken out');

  // Risers 212 OD × 6 × 350, 12 off: π · 0.206 · 0.006 · 0.35 · 7850 · 12 = 128.0 kg.
  await shape(page, 'Cylinder');
  await type('212');
  await next();
  await type('6');
  await next();
  await type('350');
  await next();
  await type('12');
  expect(await kg(piece(page, 3).getByTestId('piece-kg'))).toBe(128);

  // Support ring to the shell, 75 wide × 12: 51.6 kg. The vessel's size is tapped, then the formula goes on.
  await shape(page, 'Ring');
  await sheet.getByRole('button', { name: /^Shell ID/ }).click();
  await next();
  await sheet.getByRole('button', { name: /^Shell ID/ }).click();
  await type(' - 150');
  await next();
  await type('12');
  expect(await kg(piece(page, 4).getByTestId('piece-kg'))).toBe(51.6);

  // Two channels across.
  await shape(page, 'Standard section');
  await type('ismc200');
  await next();
  await type('=Shell ID - 200');
  await next();
  await type('2');

  const hand = 202.555 - 17.756 + 128.023 + 51.604 + 2 * 2.2 * perM('ISMC 200');
  await expect.poll(() => total(page)).toBe(Math.round(hand));
  await expect(sheet.getByTestId('piece-picture')).toContainText('ISMC 200');

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
  const row = page.getByRole('grid', { name: 'Internals' });
  await expect(row).toContainText('Chimney tray');
  await expect(row).toContainText(String(Math.round(hand)));

  // Opened again from the list of own parts.
  await page.getByRole('combobox', { name: 'Open my parts…' }).selectOption({ label: 'Chimney tray' });
  await expect.poll(() => total(page)).toBe(Math.round(hand));
});

test('sizes-with-names-errors-and-undo', async ({ page }) => {
  await column(page);
  await build(page);
  const sheet = sheetOf(page);
  await sheet.getByRole('button', { name: 'Chimney tray' }).click();
  const before = await total(page);
  // Twice the risers through one size: holes and risers both follow. −17.756 + 128.023 = 110.3 kg more.
  const sizes = sheet.getByRole('textbox', { name: 'Number of risers', exact: true });
  await sizes.fill('24');
  await expect.poll(() => total(page)).toBeCloseTo(before + 110, -0.4);
  await sheet.getByRole('button', { name: 'Remove Number of risers' }).click();
  await expect(sheet.getByRole('alert')).toContainText('used by Holes for the risers, Risers');

  // A name that is not a size: the last good value stays in the weight.
  const deck = piece(page, 1).getByRole('textbox', { name: 'Diameter' });
  const good = await total(page);
  await deck.fill('=Shel ID - 60');
  await deck.press('Tab');
  await expect(piece(page, 1).getByRole('alert')).toContainText('There is no size called “Shel ID”');
  await expect(piece(page, 1).getByRole('alert')).toContainText('Still using =Shell ID - 60');
  expect(await total(page)).toBe(good);
  await deck.fill('=Shell ID - 100');
  await deck.press('Tab');
  await expect(piece(page, 1).getByRole('alert')).toBeHidden();
  await expect(piece(page, 1)).toContainText('= 2300 mm');
  await sheet.getByRole('button', { name: 'Undo' }).click();
  await expect(deck).toHaveValue('=Shell ID - 60');

  // A block copied from a spreadsheet fills the boxes from the one it is pasted in.
  await piece(page, 1).getByRole('textbox', { name: 'Diameter' }).focus();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '2000\t8\t1\n150\t8\t-24\n');
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(piece(page, 1).getByRole('textbox', { name: 'Thickness' })).toHaveValue('8');
  await expect(piece(page, 2).getByRole('textbox', { name: 'Diameter' })).toHaveValue('150');
  await expect(piece(page, 2).getByRole('textbox', { name: 'Quantity' })).toHaveValue('-24');
});

test('saved-for-all-projects-and-inside-another-part', async ({ page }) => {
  await column(page, { tab: 'Attachments' });
  await build(page);
  const sheet = sheetOf(page);
  await sheet.getByRole('textbox', { name: 'Name of the part' }).fill('Lug');
  await shape(page, 'Plate');
  // 1000 × 500 × 10 = 39.25 kg, shown to a tenth.
  expect(Math.abs((await total(page)) - 39.25)).toBeLessThan(0.06);
  await expect(sheet.getByTestId('part-saved')).toHaveText('Saved in this project.');
  await sheet.getByRole('button', { name: 'Save for all my projects' }).click();
  await expect(sheet.getByTestId('part-saved')).toContainText('for all your projects');
  await page.getByRole('button', { name: 'Done' }).click();

  // Another part with two of it inside.
  await build(page);
  await sheet.getByRole('combobox', { name: 'Add one of my parts…' }).selectOption({ label: 'Lug' });
  await piece(page, 1).getByRole('textbox', { name: 'Quantity' }).fill('2');
  await expect.poll(() => total(page)).toBe(78.5);
  await page.getByRole('button', { name: 'Done' }).click();

  // The lug changes: the part around it keeps its weight until told otherwise, and so do other projects.
  await page.getByRole('combobox', { name: 'Open my parts…' }).selectOption({ label: 'Lug' });
  await piece(page, 1).getByRole('textbox', { name: 'Thickness' }).fill('20');
  await expect.poll(() => total(page)).toBe(78.5);
  await expect(sheet.getByTestId('part-saved')).toContainText('other projects still have the earlier one');
  await sheet.getByRole('button', { name: 'Save for all my projects' }).click();
  await expect(sheet.getByTestId('part-saved')).toContainText('for all your projects');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('combobox', { name: 'Open my parts…' }).selectOption({ label: 'New part' });
  expect(await total(page)).toBe(78.5);
  await piece(page, 1).getByRole('button', { name: 'Use the latest sizes' }).click();
  await expect.poll(() => total(page)).toBe(157);
  await page.getByRole('button', { name: 'Done' }).click();

  // A new project offers it.
  await page.getByRole('button', { name: 'Projects' }).first().click();
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await addColumn(page, 'C-201');
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await page.getByRole('combobox', { name: 'Open my parts…' }).selectOption({ label: 'Lug' });
  expect(await total(page)).toBe(78.5);
});

test('own-support-and-stainless-sections', async ({ page }) => {
  await column(page, { tab: 'Supports' });
  await build(page);
  const sheet = sheetOf(page);
  await sheet.getByRole('textbox', { name: 'Name of the part' }).fill('Our bracket');
  await sheet.getByRole('button', { name: 'Packing support ring' }).click();
  await sheet.getByRole('textbox', { name: 'Name of the part' }).fill('Our bracket');
  await sheet
    .getByRole('combobox', { name: 'Material of the part' })
    .selectOption({ label: 'SA-240 316/316L' });
  // The section lists have no stainless grade, so the sheet says so and offers the plate grade.
  const odd = sheet.getByTestId('odd-sections');
  await expect(odd).toContainText('Beams: IS 2062');
  await odd.getByRole('button').click();
  await expect(odd).toBeHidden();
  await expect(piece(page, 2).getByRole('combobox', { name: 'Material' })).toHaveValue('sa-240-316-316l');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('grid', { name: 'Supports' })).toContainText('Our bracket');

  // Opened and closed again with nothing in it: no trace.
  const rows = page.getByRole('grid', { name: 'Supports' }).getByRole('row');
  const count = await rows.count();
  await build(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(rows).toHaveCount(count);
});

test('inches-and-own-outline', async ({ page }) => {
  await column(page, { units: 'Imperial' });
  await build(page);
  const sheet = sheetOf(page);
  await shape(page, 'Your own outline');
  // A 10 × 10 × 1/2 in plate from its corners: 50 in³ × 0.2836 lb/in³ = 14.2 lb.
  const corners: [string, string][] = [
    ['0', '0'],
    ['10', '0'],
    ['10', '10'],
    ['0', '10'],
  ];
  await piece(page, 1).getByRole('button', { name: 'Remove corner 5' }).click();
  for (const [i, [x, y]] of corners.entries()) {
    await piece(page, 1).getByRole('textbox', { name: 'Across' }).nth(i).fill(x);
    await piece(page, 1).getByRole('textbox', { name: 'Up' }).nth(i).fill(y);
  }
  await piece(page, 1).getByRole('textbox', { name: 'Thickness' }).fill('0.5');
  await expect(sheet.getByTestId('part-kg')).toHaveText('14.2 lb');
  // Corners out of order cross each other.
  await piece(page, 1).getByRole('textbox', { name: 'Across' }).nth(2).fill('0');
  await piece(page, 1).getByRole('textbox', { name: 'Across' }).nth(3).fill('10');
  await expect(sheet.getByRole('alert')).toContainText('crosses itself');
});

test('on-a-tank-and-on-a-sphere', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sample project', exact: true }).click();
  const tree = page.getByRole('navigation', { name: 'Project tree' });
  const sheet = sheetOf(page);
  await tree.getByRole('button', { name: /\bT-301\b/ }).click();
  // A tank has no internals table; the tab says where to add them.
  await page.getByRole('tab', { name: 'Internals' }).click();
  await expect(page.getByText('press Build your own part', { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await build(page);
  await shape(page, 'Plate');
  await sheet.getByRole('button', { name: /^Shell height/ }).click();
  // 12000 × 500 × 10 = 471 kg.
  await expect.poll(() => total(page)).toBe(471);
  await expect(sheet.getByRole('textbox', { name: 'Level above the bottom' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();

  // A sphere has no shell to read: the sizes an example uses are typed.
  await tree.getByRole('button', { name: /\bTK-501\b/ }).click();
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await build(page);
  await sheet.getByRole('button', { name: 'Internal dome' }).click();
  await expect(sheet).toContainText('Not on this equipment, type it');
  await sheet.getByRole('textbox', { name: 'Shell ID', exact: true }).fill('4000');
  // The 906 kg dome of the plan: radius 8000, hole 2000, 12 thick (907 on the mid-surface).
  await expect.poll(async () => Math.abs((await total(page)) - 907)).toBeLessThan(2);
});

test('no-axe-findings-light-and-dark', async ({ page }) => {
  await column(page);
  for (const scheme of ['light', 'dark'] as const) {
    if (scheme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await build(page);
    await sheetOf(page).getByRole('button', { name: 'Chimney tray' }).click();
    await shape(page, 'Your own outline');
    const found = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .include('[data-testid="custom-part"]')
      .analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    await page.getByRole('button', { name: 'Done' }).click();
  }
});
