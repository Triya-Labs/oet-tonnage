// The support size sheet (M9 step 2, ADR-0122): automatic and typed sizes, arrangements, leg sections and the reason.
import { expect, test, type Page } from '@playwright/test';
import { buildSupported, create, newProject, openQuickStart } from './elements-builds';

async function drum(page: Page, tag: string, length: string) {
  const dialog = await openQuickStart(page, null, tag);
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('3200');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill(length);
  await create(page, dialog);
  await page.getByRole('tab', { name: 'Supports' }).click();
}

const kg = async (page: Page) =>
  Number((await page.getByTestId('support-sheet-weight').innerText()).replace(/,/g, '').match(/^[\d.]+/)![0]);

test('a-long-drum-gets-heavier-saddles-and-the-reason', async ({ page }) => {
  await newProject(page);
  await drum(page, 'D-1', '5000');
  const web = page.getByRole('textbox', { name: 'Web and end rib thickness' });
  // The maintainer's case: a 3200 mm ID x 5000 mm drum never gets a 5 mm web.
  await expect(web).toHaveValue('15.9');
  await expect(page.getByTestId('support-why')).toContainText('so it is used');
  const short = await kg(page);
  await drum(page, 'D-2', '20000');
  await expect(web).toHaveValue('20');
  await expect(page.getByTestId('support-why')).toContainText('a heavier size for');
  expect(await kg(page)).toBeGreaterThan(1.3 * short);
});

test('a-typed-size-stays-until-undo', async ({ page }) => {
  await newProject(page);
  await drum(page, 'D-1', '5000');
  const sheet = page.getByTestId('support-sheet');
  const web = sheet.getByRole('textbox', { name: 'Web and end rib thickness' });
  const automatic = await kg(page);
  await web.fill('1 in');
  await web.press('Enter');
  await expect(web).toHaveValue('25.4');
  await expect.poll(() => kg(page)).toBeGreaterThan(automatic);
  await expect(page.getByTestId('support-why')).toContainText('You typed some sizes yourself');
  await sheet.getByRole('button', { name: /^Undo Web and end rib thickness, back to 15\.9 mm/ }).click();
  await expect(web).toHaveValue('15.9');
  await expect.poll(() => kg(page)).toBe(automatic);
  // A cleared size is automatic again too; a wrong one says why and is not stored.
  await web.fill('0');
  await expect(sheet.getByRole('alert')).toHaveText('Enter a size above zero.');
  await web.fill('30');
  await web.press('Tab');
  await expect(web).toHaveValue('30');
  await web.fill('');
  await web.press('Enter');
  await expect(web).toHaveValue('15.9');
});

test('legs-from-a-picked-section', async ({ page }) => {
  await newProject(page);
  await buildSupported(page, 'V-1', 'Legs');
  await page.getByRole('tab', { name: 'Supports' }).click();
  const sheet = page.getByTestId('support-sheet');
  await expect(sheet.getByRole('button', { name: 'Angle', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const automatic = await kg(page);
  await sheet.getByRole('button', { name: 'I-beam' }).click();
  const list = sheet.getByRole('combobox', { name: 'Steel section' });
  await list.selectOption('ISMB 225');
  await expect(sheet.getByTestId('support-drawing')).toContainText('ISMB 225');
  await expect.poll(() => kg(page)).toBeGreaterThan(automatic);
  await expect(page.getByTestId('support-why')).toContainText('check that it carries this load');
  await sheet.getByRole('button', { name: 'Undo: Legs made from' }).click();
  await expect(sheet.getByRole('button', { name: 'Angle', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect.poll(() => kg(page)).toBe(automatic);
});

test('bracket-and-skirt-arrangements-change-the-weight-and-the-table', async ({ page }) => {
  await newProject(page);
  await buildSupported(page, 'V-2', 'Support lugs');
  await page.getByRole('tab', { name: 'Supports' }).click();
  const sheet = page.getByTestId('support-sheet');
  await expect(sheet.getByRole('textbox', { name: 'Bracket width' })).toBeVisible();
  const separate = await kg(page);
  await sheet.getByRole('button', { name: 'Continuous top and bottom rings' }).click();
  await expect(sheet.getByRole('textbox', { name: 'Bracket width' })).toHaveCount(0);
  await expect(sheet.getByRole('textbox', { name: 'Top ring thickness' })).toBeVisible();
  await expect.poll(() => kg(page)).toBeGreaterThan(separate);

  await create(page, await openQuickStart(page, null, 'C-1')); // a skirt is the default
  await page.getByRole('tab', { name: 'Supports' }).click();
  const weights: number[] = [];
  for (const name of ['Plain ring', 'Ring and gussets', 'Anchor chairs', 'Continuous top ring']) {
    await sheet.getByRole('button', { name }).click();
    await expect(sheet.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    if (weights.length > 0) await expect.poll(() => kg(page)).not.toBe(weights.at(-1));
    weights.push(await kg(page));
  }
  expect([...weights].sort((a, b) => a - b)).toEqual(weights);
});

test('the-sheet-shows-the-row-the-user-is-on', async ({ page }) => {
  await newProject(page);
  await drum(page, 'D-1', '5000');
  await page.getByRole('button', { name: 'Add row' }).click();
  const grid = page.getByRole('grid', { name: 'Supports' });
  await grid.locator('[data-cell="1:0"]').click();
  await page.keyboard.type('leg');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Leg set: sizes' })).toBeVisible();
  await expect(page.getByText('Support 2 of 2.')).toBeVisible();
  await grid.locator('[data-cell="0:0"]').click();
  await expect(page.getByRole('heading', { name: 'Saddle set: sizes' })).toBeVisible();
});
