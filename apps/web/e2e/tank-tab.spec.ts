// M6 item 10 (ADR-0077): tank quick-start → the Tank tab with the course table (plate counts from the kernel), the
// bottom, roof, curb angle (IS 803 prefill, never added by itself), wind girders and access; hover ties a row to
// the sketch.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

export async function quickStartTank(
  page: Page,
  tag = 'T-101',
  fill: (dialog: ReturnType<Page['getByRole']>) => Promise<void> = async () => {},
) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Tank' }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await fill(dialog);
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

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
