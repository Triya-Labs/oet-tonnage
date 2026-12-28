// M6 item 10 (ADR-0077): tank quick-start → the Tank tab with the course table (plate counts from the kernel), the
// bottom, roof, curb angle (IS 803 prefill, never added by itself), wind girders and access; hover ties a row to
// the sketch.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { quickStartTank } from './tank-quickstart';

test('quick-start-tank-to-courses-and-plate-counts', async ({ page }) => {
  await quickStartTank(page);
  // The Tank tab exists for tanks only, comes first, and is the one shown.
  await expect(page.getByRole('tab', { name: 'Tank' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Exchanger' })).toHaveCount(0);

  const courses = page.getByRole('grid', { name: 'Courses' });
  // 12 000 ÷ 2400 = 5 courses stepping 14 → 6 mm; header row + 5.
  await expect(courses.getByRole('row')).toHaveCount(6);
  await expect(courses.locator('[data-cell="0:2"]')).toHaveText('14.0');
  await expect(courses.locator('[data-cell="4:2"]')).toHaveText('6.0');
  // Plates = ceil(π × (20 000 + t) ÷ 10 000) = 7 on every course (column 5).
  await expect(courses.locator('[data-cell="0:5"]')).toHaveText(/^7(Basis:.*)?$/);

  // Five weights are live: the courses and the bottom are weighed; the roof has its slope from the quick-start.
  const fab = page.getByTestId('weight-fabrication').locator('dd');
  await expect(fab).toHaveAttribute('data-live', 'true');
  await expect(fab.locator('span').first()).not.toHaveText(/^0\.00/);
  await expect(courses.locator('[data-cell="0:6"]')).not.toHaveText('—');

  // A 6000 mm plate: ceil(π × 20 014 ÷ 6000) = ceil(10.48) = 11 plates.
  const shell = page.getByRole('grid', { name: 'Tank shell' });
  await shell.locator('[data-cell="0:1"]').click();
  await page.keyboard.type('6000');
  await page.keyboard.press('Enter');
  await expect(courses.locator('[data-cell="0:5"]')).toHaveText(/^11(Basis:.*)?$/);
});

test('curb-angle-is-prefilled-only-when-ticked', async ({ page }) => {
  await quickStartTank(page);
  const curb = page.getByRole('grid', { name: 'Curb angle' });
  // Not added by itself: the sketch has no curb angle until Fitted is ticked.
  await expect(page.getByTestId('tank-sketch').locator('[data-tank-part="curb-angle"]')).toHaveCount(0);
  await curb.locator('[data-cell="0:0"]').click();
  await page.keyboard.press('Space');
  // 20 m → over 18 m and up to 36 m → IS 803 6.3.6.2 c).
  await expect(curb.locator('[data-cell="0:1"]')).toHaveText('ISA 75X75X10');
  await expect(curb.locator('[data-cell="0:2"]')).toHaveText(/^ISA 75X75X10/);
  await expect(
    page.getByTestId('tank-sketch').locator('[data-tank-part="curb-angle"]').first(),
  ).toBeVisible();
  await expect(curb.locator('[data-cell="0:3"]')).not.toHaveText('—');
});

test('a-steel-section-is-picked-from-a-list', async ({ page }) => {
  await quickStartTank(page);
  const curb = page.getByRole('grid', { name: 'Curb angle' });
  await curb.locator('[data-cell="0:0"]').click();
  await page.keyboard.press('Space');
  const section = curb.locator('[data-cell="0:1"]');
  await expect(section).toHaveText('ISA 75X75X10');
  await section.dblclick();
  // The other angles, with their weight per metre; typing narrows the list.
  await expect(curb.getByRole('option').first()).toHaveText(/^ISA .* kg\/m$/);
  await page.keyboard.type('ISA 65X65X6');
  await curb.getByRole('option', { name: /^ISA 65X65X6 ?\d/ }).click();
  await expect(section).toHaveText('ISA 65X65X6');
  await expect(section).not.toHaveAttribute('aria-invalid', 'true');
  const axe = await new AxeBuilder({ page }).include('[aria-label="Curb angle"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});

test('rows-carry-kernel-line-ids-and-light-the-sketch', async ({ page }) => {
  await quickStartTank(page);
  const courses = page.getByRole('grid', { name: 'Courses' });
  await courses.locator('[data-cell="2:1"]').hover();
  await expect(
    page.getByTestId('tank-sketch').locator('[data-tank-part="course"][data-hovered="true"]'),
  ).toHaveCount(1);
  // The other way round: hovering a course in the sketch highlights its row.
  await page.getByTestId('tank-sketch').locator('[data-tank-part="course"]').nth(0).hover();
  await expect(courses.locator('tr[data-highlighted]')).toHaveCount(1);
});

test('wind-girder-defaults-and-stairs-seed-from-the-body', async ({ page }) => {
  await quickStartTank(page);
  const girders = page.getByRole('grid', { name: 'Wind girders' });
  await page.getByRole('region', { name: 'Wind girders' }).getByRole('button', { name: 'Add row' }).click();
  // Halfway up the 12 m shell, with the IS 803 default named in the empty section cell.
  await expect(girders.locator('[data-cell="0:1"]')).toHaveText('6000');
  await expect(girders.locator('[data-cell="0:2"]')).toHaveText(/^IS 803/);
  await expect(
    page.getByTestId('tank-sketch').locator('[data-tank-part="wind-girder"]').first(),
  ).toBeVisible();

  // Ticking Fitted on the stairway seeds a spiral up the whole shell.
  const stairs = page.getByRole('grid', { name: 'Stairway or ladder' });
  await stairs.locator('[data-cell="0:1"]').click();
  await page.keyboard.press('Space');
  await expect(stairs.locator('[data-cell="0:2"]')).toHaveText('Spiral stairway');
  await expect(stairs.locator('[data-cell="0:3"]')).toHaveText('12000');
  await expect(page.getByTestId('tank-sketch').locator('[data-tank-part="stairs"]').first()).toBeVisible();
});

test('roof-structure-appears-for-a-supported-cone-and-has-no-axe-violations', async ({ page }) => {
  await quickStartTank(page, 'T-102', async (dialog) => {
    await dialog.getByRole('combobox', { name: 'Roof' }).selectOption('cone-supported');
  });
  await expect(page.getByRole('grid', { name: 'Roof structure' })).toBeVisible();
  // Switching to a dome removes the structure table and gives the dome its radius.
  const roof = page.getByRole('grid', { name: 'Roof', exact: true });
  await roof.locator('[data-cell="0:0"]').click();
  await page.keyboard.type('Dome');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('grid', { name: 'Roof structure' })).toHaveCount(0);
  await expect(roof.locator('[data-cell="0:3"]')).toHaveText('20000');
  const results = await new AxeBuilder({ page }).include('main').analyze();
  expect(results.violations).toEqual([]);
});

test('supported-cone-structure-takes-the-is-803-counts-when-ticked', async ({ page }) => {
  await quickStartTank(page, 'T-103', async (dialog) => {
    await dialog.getByRole('combobox', { name: 'Roof' }).selectOption('cone-supported');
  });
  // 20 000 ID: rafters ceil(π × 20 000 ÷ 2000) = 32; over 15 000 → one ring, girders 4 (side 7071 ≤ 8500), columns 5.
  await expect(
    page.getByText('IS 803 default for ID 20000 mm: 32 rafters, 4 girders, 5 columns'),
  ).toBeVisible();
  const parts = page.getByRole('grid', { name: 'Roof structure' });
  for (const [row, count] of [
    [0, '32'],
    [1, '4'],
    [2, '5'],
  ] as const) {
    await parts.locator(`[data-cell="${row}:1"]`).click();
    await page.keyboard.press('Space');
    await expect(parts.locator(`[data-cell="${row}:3"]`)).toHaveText(new RegExp(`^${count}(Basis:.*)?$`));
  }
  // Not added by themselves: the count is typed over to change it, and the structure stays until unticked.
  await parts.locator('[data-cell="0:3"]').click();
  await page.keyboard.type('36');
  await page.keyboard.press('Enter');
  await expect(parts.locator('[data-cell="0:3"]')).toHaveText(/^36/);
});
