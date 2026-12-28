// Tank elevation sketch (M6 item 12, ADR-0072): a tank package opened from the home screen shows the elevation
// sketch in the live panel, drawn from the kernel's tank geometry, and the sketch degrades with missing inputs.
import { expect, test, type Page } from '@playwright/test';
import { TANK_ROOF_STRUCTURE, tankPackage } from './tank-fixture';

async function openTank(page: Page, over = {}) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open a project file' });
  await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await tankPackage(over));
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('tank-package-shows-elevation-sketch', async ({ page }) => {
  await openTank(page);
  const sketch = page.getByTestId('tank-sketch');
  await expect(sketch).toBeVisible();
  await expect(sketch).toHaveAttribute('aria-label', 'Elevation sketch of tank T-201');
  await expect(sketch.locator('[data-tank-part="course"]')).toHaveCount(5);
  await expect(sketch.locator('[data-tank-part="roof"]')).toHaveCount(1);
  await expect(sketch.locator('[data-tank-part="wind-girder"]')).toHaveCount(4); // two girders, both sides
  await expect(sketch.locator('[data-tank-part="stairs"]')).toHaveCount(1);
  await expect(page.locator('figcaption')).toContainText('ID 20000 mm');
});

test('tank-sketch-draws-a-stand-in-roof-without-a-slope', async ({ page }) => {
  await openTank(page, { roof: { type: 'cone-supported', thickness: 5 } });
  const roof = page.getByTestId('tank-sketch').locator('[data-tank-part="roof"]');
  await expect(roof).toHaveAttribute('data-schematic', 'true');
  await expect(page.locator('figcaption')).toContainText('enter the slope');
});

test('supported-cone-roof-plan-shows-rafters-girders-columns', async ({ page }) => {
  await openTank(page, TANK_ROOF_STRUCTURE);
  const plan = page.getByTestId('tank-roof-plan');
  await expect(plan).toBeVisible();
  await expect(plan).toHaveAttribute('aria-label', 'Roof plan of tank T-201');
  for (const part of ['plan-edge', 'rafters', 'girders', 'columns'])
    await expect(plan.locator(`[data-plan-part="${part}"]`)).toHaveCount(1);
  await expect(page.locator('figcaption')).toContainText('roof plan: 32 rafters, 4 girders, 5 columns');
  // Hover ties the plan to the roof-structure rows: the girders light up (a thin stroke, so the event is sent to it).
  await plan.locator('[data-plan-part="girders"]').dispatchEvent('mouseover');
  await expect(plan.locator('[data-plan-part="girders"]')).toHaveAttribute('data-hovered', 'true');
});

test('no-roof-plan-for-a-self-supported-cone', async ({ page }) => {
  await openTank(page, { roof: { type: 'cone-self', thickness: 6, slope: 0.2 } });
  await expect(page.getByTestId('tank-sketch')).toBeVisible();
  await expect(page.getByTestId('tank-roof-plan')).toHaveCount(0);
});
