// M4.1b Profile editor (PRD §12.6, ADR-0052): a revolve's profile as a coordinate table beside its drawing,
// started from the dome template bound to the shell, weighed by the kernel; an extrude whose points cross is
// flagged next to the drawing.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

async function drum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-401');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2976');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  // Create is enabled once the datasets have loaded; Enter before that does nothing.
  const create = dialog.getByRole('button', { name: 'Create' });
  await expect(create).toBeEnabled();
  await create.click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Attachments' }).click();
}

async function kg(loc: Locator): Promise<number> {
  await expect(loc).toHaveText(/\d/);
  return parseFloat((await loc.textContent())!.replace(/[^\d.]/g, ''));
}

async function typeInCell(page: Page, cell: Locator, text: string) {
  await cell.click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

/** A new part whose one primitive is of `kind`, selected so the inspector shows its profile. */
async function partOfKind(page: Page, kind: string) {
  await page.getByRole('button', { name: 'New part' }).click();
  const editor = page.getByTestId('part-editor');
  const prims = editor.getByRole('grid', { name: 'Primitives' });
  await typeInCell(page, prims.locator('[data-cell="0:1"]'), kind);
  await expect(prims.locator('[data-cell="0:1"]')).toHaveText(kind);
  await prims.locator('[data-cell="0:0"]').click();
  await expect(editor.getByTestId('profile-editor')).toBeVisible();
  return editor;
}

test('profile-editor-dome-from-template', async ({ page }) => {
  await drum(page);
  await page.getByRole('button', { name: 'New part' }).click();
  const editor = page.getByTestId('part-editor');
  // Input D bound to the shell ID (2976 at this vessel).
  const inputs = editor.getByRole('grid', { name: 'Inputs' });
  await editor.getByRole('button', { name: 'Add row' }).first().click();
  await typeInCell(page, inputs.locator('[data-cell="0:0"]'), 'D');
  await typeInCell(page, inputs.locator('[data-cell="0:3"]'), 'shell.ID');
  await expect(inputs.locator('[data-cell="0:4"]')).toContainText('2976');

  const prims = editor.getByRole('grid', { name: 'Primitives' });
  await typeInCell(page, prims.locator('[data-cell="0:1"]'), 'Revolve');
  await prims.locator('[data-cell="0:0"]').click();
  const profile = editor.getByTestId('profile-editor');
  const points = profile.getByRole('grid', { name: 'Profile points' });
  // The starting revolve has 3 points, drawn with the axis and numbered vertices.
  await expect(points.locator('tbody tr')).toHaveCount(3);
  await expect(profile.getByTestId('profile-drawing').locator('g[class*="vertex"]')).toHaveCount(3);
  await expect(profile.getByTestId('profile-findings')).toContainText('mid-surface');

  // Dome with hole, crown radius = rim = D (the shell ID), 400 hole, 12 chords.
  await profile.getByRole('button', { name: 'Start from a template…' }).click();
  const tpl = profile.getByTestId('profile-template');
  await tpl.getByRole('textbox', { name: 'Rc' }).fill('D');
  await tpl.getByRole('textbox', { name: /^D/ }).fill('D');
  await tpl.getByRole('textbox', { name: /^d/ }).fill('400');
  // An impossible shape is refused at the field: a hole wider than the rim.
  await tpl.getByRole('textbox', { name: /^d/ }).fill('4000');
  await expect(tpl).toContainText('smaller than the rim');
  await expect(tpl.getByRole('button', { name: 'Replace the profile' })).toBeDisabled();
  await tpl.getByRole('textbox', { name: /^d/ }).fill('400');
  await tpl.getByRole('button', { name: 'Replace the profile' }).click();
  await expect(points.locator('tbody tr')).toHaveCount(13);
  await expect(profile.getByTestId('profile-drawing').locator('g[class*="vertex"]')).toHaveCount(13);
  // Point 1 is the rim: r = D / 2 → 1488 at the harness, z = 0.
  await expect(points.locator('[data-cell="0:1"]')).toHaveText('D / 2');
  await expect(points.locator('[data-cell="0:3"]')).toContainText('1488, 0');

  // Kernel weight. Rc = 2976, rim r 1488, hole r 200:
  //   h = √(2976² − 200²) − √(2976² − 1488²) = √8 816 576 − √6 642 432 = 2969.272 − 2577.292 = 391.980 mm
  //   sphere zone 2π·2976·391.980 = 7.3295 m² × 0.010 m × 7850 = 575.4 kg; 12 chords sit ≈0.1 % inside.
  const total = editor.getByTestId('part-total');
  await expect.poll(async () => Math.abs((await kg(total)) / 575.4 - 1)).toBeLessThan(0.003);

  // The points follow the harness: shell ID 3976 → rim r 1988.
  await editor
    .getByTestId('part-harness')
    .getByRole('textbox', { name: /shell\.ID/ })
    .fill('3976');
  await expect(points.locator('[data-cell="0:3"]')).toContainText('1988, 0');

  // Clicking a drawn point marks its row.
  await profile.getByTestId('profile-drawing').locator('g[class*="vertex"]').nth(4).click();
  await expect(points.locator('tbody tr').nth(4)).toHaveAttribute('data-highlighted', 'true');

  const axe = await new AxeBuilder({ page }).include('[data-testid="profile-editor"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});

test('profile-editor-flags-a-crossed-extrude', async ({ page }) => {
  await drum(page);
  const editor = await partOfKind(page, 'Extrude');
  const profile = editor.getByTestId('profile-editor');
  const points = profile.getByRole('grid', { name: 'Profile points' });
  // Start: (0,0) (100,0) (100,50) (0,50), a closed rectangle with no warnings.
  await expect(points.locator('tbody tr')).toHaveCount(4);
  await expect(profile.getByTestId('profile-findings').locator('li[data-severity="warning"]')).toHaveCount(0);
  // Swap x of points 3 and 4 → (0,0) (100,0) (0,50) (100,50): segment 2–3 crosses segment 4–1.
  await typeInCell(page, points.locator('[data-cell="2:1"]'), '0');
  await typeInCell(page, points.locator('[data-cell="3:1"]'), '100');
  await expect(profile.getByTestId('profile-findings')).toContainText('Segment 2–3 crosses segment 4–1');
  // Undo (the editor's, one step per edit) restores the rectangle.
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(profile.getByTestId('profile-findings').locator('li[data-severity="warning"]')).toHaveCount(0);
  // An unknown name in a coordinate is a cell error.
  await typeInCell(page, points.locator('[data-cell="1:2"]'), 'H + 5');
  await expect(points.locator('[data-cell="1:2"]')).toHaveAttribute('aria-invalid', 'true');
});
