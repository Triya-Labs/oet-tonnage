// M6 item 11 (ADR-0078): tank nozzles host by elevation (the "On" column names the plate the kernel uses) and
// tank insulation covers shell and roof, the shell only or the roof only. Every number is the kernel's.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator } from '@playwright/test';
import { quickStartTank } from './tank-quickstart';

// Nozzle columns: host 13, elevation 14, weight 16. Insulation columns: covers 0, area 8, weight 9.
const HOST = 13;
const ELEVATION = 14;
const WEIGHT = 16;

const numberOf = async (loc: Locator): Promise<number> => {
  await expect(loc).not.toHaveText('—');
  return parseFloat((await loc.textContent())!.replace(/[, ]/g, ''));
};

test('tank-nozzle-host-follows-its-elevation', async ({ page }) => {
  await quickStartTank(page);
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  const grid = page.getByRole('grid', { name: 'Nozzles' });
  await page.getByRole('button', { name: 'Add row' }).click();
  // No elevation yet: the first course, flagged as a guess. Quick-start courses are 14 … 6 mm.
  const host = grid.locator(`[data-cell="0:${HOST}"]`);
  await expect(host).toHaveText(/^Course 1, t 14(\.0)? \(no elevation\)/);
  await expect(grid.locator(`[data-cell="0:${WEIGHT}"]`)).not.toHaveText('—');

  // 12 000 is the top edge of the shell → the top course (t 6); above it the roof (t 5); below 0 the bottom (t 6).
  const elevation = grid.locator(`[data-cell="0:${ELEVATION}"]`);
  await elevation.click();
  await page.keyboard.type('12000');
  await page.keyboard.press('Enter');
  await expect(host).toHaveText(/^Course 5, t 6(\.0)?(?!\d)/);
  await elevation.click();
  await page.keyboard.type('12500');
  await page.keyboard.press('Enter');
  await expect(host).toHaveText(/^Roof, t 5(\.0)?(?!\d)/);
  await elevation.click();
  await page.keyboard.type('-100');
  await page.keyboard.press('Enter');
  await expect(host).toHaveText(/^Bottom, t 6(\.0)?(?!\d)/);

  // The column is read-only: typing into it changes nothing.
  await host.click();
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  await expect(host).toHaveText(/^Bottom, t 6(\.0)?(?!\d)/);

  expect(
    (await new AxeBuilder({ page }).include('[role="grid"]').analyze()).violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    ),
  ).toEqual([]);
});

test('tank-insulation-covers-shell-and-roof-or-one-of-them', async ({ page }) => {
  await quickStartTank(page);
  await page.getByRole('tab', { name: 'Insulation/lining' }).click();
  const ins = page.getByRole('grid', { name: 'Insulation', exact: true });
  // A tank has no lining table.
  await expect(page.getByRole('grid', { name: 'Lining', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('lining-tank-note')).toBeVisible();
  await page.getByTestId('insulation-table').getByRole('button', { name: 'Add row' }).click();

  const covers = ins.locator('[data-cell="0:0"]');
  const area = ins.locator('[data-cell="0:8"]');
  await expect(covers).toHaveText('Shell and roof');
  const both = await numberOf(area);
  expect(both).toBeGreaterThan(0);

  // Shell only drops the roof area; roof only is the roof alone; the two add up to both.
  await covers.click();
  await page.keyboard.type('Shell only');
  await page.keyboard.press('Enter');
  await expect(covers).toHaveText('Shell only');
  await expect.poll(async () => numberOf(area)).toBeLessThan(both);
  const shell = await numberOf(area);
  await covers.click();
  await page.keyboard.type('Roof only');
  await page.keyboard.press('Enter');
  await expect(covers).toHaveText('Roof only');
  await expect.poll(async () => numberOf(area)).toBeLessThan(shell);
  const roof = await numberOf(area);
  expect(shell + roof).toBeCloseTo(both, 1);
});
