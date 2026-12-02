// M7 item 3 (ADR-0085, ADR-0086): the jacketed reactor template makes a reactor with a jacket round the bottom head,
// an agitator nozzle and the agitator and drive as loose weights; the Jackets panel on the Elements tab shows the
// kernel's jacket weights and takes edits; the sketch draws the jacket.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function createReactor(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Jacketed reactor', exact: true }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('R-301');
  await dialog.getByRole('textbox', { name: /^Agitator\b/ }).fill('800');
  await dialog.getByRole('textbox', { name: /^Drive\b/ }).fill('450');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

test('jacketed-reactor-template-to-jacket-weights', async ({ page }) => {
  await createReactor(page);
  const grid = page.getByRole('grid', { name: 'Jackets' });
  await expect(grid).toBeVisible();
  // Default jacket: Dj 2124 × 8, round the 2:1 bottom head to 2400 mm: 1022.54 + 309.98 + 20.46 = 1352.98 kg
  // (reactorQuickstart.test.ts derives it).
  await expect(grid.locator('[data-cell="0:11"]')).toHaveText(/^1,?353\D/);
  // No fluid yet; enter 980 kg/m³ in the Fluid ρ cell → the fluid weight appears.
  await expect(grid.locator('[data-cell="0:12"]')).toHaveText('—');
  await grid.locator('[data-cell="0:9"]').click();
  await page.keyboard.type('980');
  await page.keyboard.press('Enter');
  await expect(grid.locator('[data-cell="0:12"]')).not.toHaveText('—');
  await expect(page.getByTestId('jacket-mark')).toHaveCount(1);

  // Agitator and drive are loose weights in operating on the Attachments tab; A1 sits on the top head.
  await page.getByRole('tab', { name: 'Attachments' }).click();
  const att = page.getByRole('grid', { name: 'Attachments' });
  await expect(att.getByText('Agitator (shaft and impellers)')).toBeVisible();
  await expect(att.getByText('Agitator drive (motor and gearbox)')).toBeVisible();
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  await expect(page.getByRole('grid', { name: 'Nozzles' }).getByText('A1')).toBeVisible();
});

test('jackets-panel-has-no-axe-violations', async ({ page }) => {
  await createReactor(page);
  await expect(page.getByRole('grid', { name: 'Jackets' })).toBeVisible();
  const r = await new AxeBuilder({ page }).include('[data-testid="jackets-panel"]').analyze();
  expect(r.violations).toEqual([]);
});
