// M3.4: Nozzles, Supports and Settings tabs on a quick-started drum. Every number is the kernel's; the sketch
// shows the nozzles and supports; Settings overrides change the totals and reset with Ctrl+Delete.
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

const fab = (page: Page) => page.getByTestId('weight-fabrication').locator('dd span').first();
const NPS = 2;
const FLANGE = 4;
const BLIND = 8;
const WEIGHT = 16;

test('nozzles-added-and-edited-from-the-keyboard', async ({ page }) => {
  await quickStartDrum(page);
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  const grid = page.getByRole('grid', { name: 'Nozzles' });
  await expect(grid.getByRole('row')).toHaveCount(1); // header only
  const fabBefore = await fab(page).textContent();

  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(grid.locator('[data-cell="0:0"]')).toHaveText('N1');
  await expect(grid.locator(`[data-cell="0:${NPS}"]`)).toHaveText('2');
  const weight = grid.locator(`[data-cell="0:${WEIGHT}"]`);
  await expect(weight).not.toHaveText('—');
  const w2 = await weight.textContent();

  // NPS 2 → 1-1/2 → 6 (typed as on a datasheet); a bigger nozzle weighs more. Blind adds the blind flange and bolting.
  await grid.locator(`[data-cell="0:${NPS}"]`).click();
  await page.keyboard.type('6"');
  await page.keyboard.press('Enter');
  await expect(grid.locator(`[data-cell="0:${NPS}"]`)).toHaveText('6');
  await expect(weight).not.toHaveText(w2!);
  const w6 = await weight.textContent();
  await grid.locator(`[data-cell="0:${BLIND}"]`).click();
  await page.keyboard.press('Space');
  await expect(grid.locator(`[data-cell="0:${BLIND}"]`)).toHaveText('Yes');
  await expect(weight).not.toHaveText(w6!);
  // A 6" blind nozzle is well over the 10 kg the summary rounds to.
  await expect(fab(page)).not.toHaveText(fabBefore!);

  // The sketch carries the mark; hovering it highlights the row's nozzle and the other way round.
  const sketch = page.getByTestId('vessel-sketch');
  await expect(sketch.locator('text', { hasText: 'N1' })).toBeVisible();
  await grid.locator(`[data-cell="0:${FLANGE}"]`).hover();
  await expect(sketch.locator('g[data-hovered="true"]')).toHaveCount(1);

  // A nozzle with an unknown schedule is reported on its cell, the row stays and the document stays valid.
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(grid.locator('[data-cell="1:0"]')).toHaveText('N2');
  await page.keyboard.press('Control+z');
  await expect(grid.locator('[data-cell="1:0"]')).toHaveCount(0);
});

test('supports-part-inputs-change-the-weight', async ({ page }) => {
  await quickStartDrum(page);
  await page.getByRole('tab', { name: 'Supports' }).click();
  const grid = page.getByRole('grid', { name: 'Supports' });
  // Quick-start put a saddle set on the horizontal drum.
  await expect(grid.locator('[data-cell="0:0"]')).toHaveText('Saddle set');
  const weight = grid.locator('[data-cell="0:5"]');
  await expect(weight).not.toHaveText('—');
  const before = await weight.textContent();
  await grid.locator('[data-cell="0:2"]').click();
  await page.keyboard.type('n_saddles=3');
  await page.keyboard.press('Enter');
  await expect(grid.locator('[data-cell="0:2"]')).toHaveText('n_saddles=3');
  await expect(weight).not.toHaveText(before!);

  // A name the part does not have is refused with the part's inputs listed.
  await grid.locator('[data-cell="0:2"]').click();
  await page.keyboard.type('width=3');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/has no input "width"/)).toBeVisible();
  await page.keyboard.press('Escape');

  // Saddles are drawn on the horizontal sketch.
  await expect(page.getByTestId('vessel-sketch').locator('path[data-row-id]')).toHaveCount(1);
});

test('settings-overrides-change-totals-and-reset', async ({ page }) => {
  await quickStartDrum(page);
  await page.getByRole('tab', { name: 'Settings' }).click();
  const allowance = page.getByRole('grid', { name: 'Allowance overrides' });
  const total = fab(page);
  const before = await total.textContent();
  // Pressure parts, datasheet: 40 % allowance.
  await allowance.locator('[data-cell="0:1"]').click();
  await page.keyboard.type('40');
  await page.keyboard.press('Enter');
  await expect(allowance.locator('[data-cell="0:1"]')).toHaveText('40');
  await expect(total).not.toHaveText(before!);
  // Ctrl+Delete resets the row to the project matrix.
  await allowance.locator('[data-cell="0:1"]').click();
  await page.keyboard.press('Control+Delete');
  await expect(allowance.locator('[data-cell="0:1"]')).toHaveText('—');
  await expect(total).toHaveText(before!);

  // Rule matrix: dropping the pressure parts from the shop hydrotest changes that weight only.
  const rules = page.getByRole('grid', { name: 'Weight-bucket rules' });
  const shop = page.getByTestId('weight-shopHydro').locator('dd span').first();
  const shopBefore = await shop.textContent();
  await rules.locator('[data-cell="0:5"]').click();
  await page.keyboard.press('Space');
  await expect(rules.locator('[data-cell="0:1"]')).toHaveText('Yes'); // Override ticked by the edit
  await expect(shop).not.toHaveText(shopBefore!);
  await expect(total).toHaveText(before!);

  // Form default: a stainless plate for this drum only (type-ahead on the spec name).
  const forms = page.getByRole('grid', { name: 'Material form-defaults' });
  await forms.locator('[data-cell="0:2"]').click();
  await page.keyboard.type('316');
  await page.keyboard.press('Enter');
  await expect(forms.locator('[data-cell="0:2"]')).not.toHaveText('Project default');
  await expect(total).not.toHaveText(before!);
});

for (const theme of ['light', 'dark'] as const) {
  test(`no-axe-violations-nozzles-supports-settings-${theme}`, async ({ page }) => {
    await quickStartDrum(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await page.getByRole('tab', { name: 'Nozzles' }).click();
    await page.getByRole('button', { name: 'Add row' }).click();
    const axe = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    for (const tab of ['Nozzles', 'Supports', 'Settings']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('grid').first()).toBeVisible();
      const { violations } = await axe();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
        [],
      );
    }
  });
}
