// M8 R4: the live panel as a weight schedule on one shared scale. Bars sit in fixed tracks (an edit repaints
// what is inside, never the layout), the BOM subtotals show from 1920 px, numbers are the kernel's.
import { expect, test, type Page } from '@playwright/test';

const IDS = ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro'] as const;

async function newDrum(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-401');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('16');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  for (const id of IDS)
    await expect(page.getByTestId(`weight-${id}`).locator('dd')).toHaveAttribute('data-live', 'true');
}

async function trackBoxes(page: Page) {
  const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
  for (const id of IDS) {
    const box = await page.locator(`[data-bar="${id}"]`).boundingBox();
    expect(box).not.toBeNull();
    out[id] = box!;
  }
  return out;
}

test('live-panel-bars-have-fixed-tracks-and-bom-shows-at-1920', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await newDrum(page);
  const bom = page.getByTestId('live-bom');
  await expect(bom).toBeVisible();
  await expect(bom.getByRole('row', { name: /Pressure parts/ })).toBeVisible();
  await expect(bom.getByRole('row', { name: /Allowance/ })).toBeInViewport({ ratio: 1 });

  const before = await trackBoxes(page);
  // All five tracks have the same width (one scale), and the maturity tag is on the panel.
  for (const id of IDS) expect(before[id]!.width).toBeCloseTo(before.fabrication!.width, 1);
  await expect(page.getByTestId('live-maturity')).toBeVisible();

  // Thicker shell: the totals change, the tracks do not move or resize.
  const fab = page.getByTestId('weight-fabrication').locator('dd span').first();
  const fabBefore = await fab.textContent();
  const grid = page.getByRole('grid', { name: 'Elements' });
  await grid.locator('[data-cell="1:2"]').click();
  await page.keyboard.type('40');
  await page.keyboard.press('Enter');
  await expect(fab).not.toHaveText(fabBefore!);
  const after = await trackBoxes(page);
  for (const id of IDS) expect(after[id]).toEqual(before[id]);
});

test('live-panel-bom-hidden-in-drawer-width', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await newDrum(page);
  await page.locator('button[aria-controls="live-panel"]').click();
  await expect(page.getByTestId('weight-fabrication')).toBeVisible();
  await expect(page.getByTestId('live-bom')).toBeHidden();
});
