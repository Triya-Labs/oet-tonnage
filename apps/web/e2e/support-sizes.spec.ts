// Support sizes follow the vessel (M9 steps 1d and 1e, ADR-0119): the saddle weight moves with the diameter, and a
// project saved with an older support part says so and takes the current sizes on request.
import { expect, test } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';
import { saveWithOlderSaddles } from './support-sizes-steps';

test('legs-follow-the-vessel-diameter', async ({ page }) => {
  await newProject(page);
  const weights: string[] = [];
  for (const [tag, id] of [
    ['V-1', '800'],
    ['V-2', '2600'],
  ] as const) {
    const dialog = await openQuickStart(page, null, tag);
    await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill(id);
    await dialog.getByRole('combobox', { name: 'Support' }).selectOption('legs');
    await create(page, dialog);
    await page.getByRole('tab', { name: 'Supports' }).click();
    const weight = page.getByRole('grid', { name: 'Supports' }).locator('[data-cell="0:4"] span').first();
    await expect(weight).toHaveText(/\d/);
    weights.push((await weight.textContent())!);
  }
  expect(Number(weights[1]!.replace(/[^\d.]/g, ''))).toBeGreaterThan(
    3 * Number(weights[0]!.replace(/[^\d.]/g, '')),
  );
});

test('older-support-sizes-are-announced', async ({ page }) => {
  await saveWithOlderSaddles(page);
  const notice = page.getByTestId('outdated-supports');
  await expect(notice).toContainText('older support sizes');
  await expect(notice).toContainText('Saddle set');
  const strip = page.getByRole('main').getByRole('button', { name: /errors? · / });
  await expect(strip).toContainText('1 warning');
  await notice.getByRole('button', { name: 'Use the current sizes' }).click();
  await expect(notice).toBeHidden();
  await expect(strip).toContainText('0 warnings');
  await page.keyboard.press('Control+z');
  await expect(notice).toBeVisible();
});
