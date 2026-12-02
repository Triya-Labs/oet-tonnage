// M3 item 10: first run. Story: "first-run-sample-and-tour".
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('first-run-sample-and-tour', async ({ page }) => {
  await page.goto('/');
  const home = page.getByRole('main', { name: 'Home' });
  await expect(home.getByText(/New here\? Open the sample project/)).toBeVisible();
  await home.getByRole('button', { name: 'Open sample project', exact: true }).click();

  // The sample is modelled: one equipment of each of the ten types in the tree and five live weights.
  const tree = page.getByRole('navigation', { name: 'Project tree' });
  for (const tag of [
    'V-101',
    'C-101',
    'R-301',
    'E-201',
    'E-301',
    'E-401',
    'T-301',
    'TK-501',
    'S-401',
    'AC-101',
  ]) {
    await expect(tree.getByRole('button', { name: new RegExp(`\\b${tag}\\b`) })).toBeVisible();
  }
  await expect(tree.getByRole('button', { name: /V-101/ })).toBeVisible();
  await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);

  // Each tab carries a short note on the sample; it can be hidden.
  const editor = page.getByRole('main', { name: 'Equipment editor' });
  await expect(editor.getByTestId('sample-note')).toContainText('Horizontal drum');
  await tree.getByRole('button', { name: /E-301/ }).click();
  await expect(editor.getByTestId('sample-note')).toContainText('Kettle reboiler');
  await tree.getByRole('button', { name: /V-101/ }).click();

  // The tour starts at once, can go back, and is dismissible.
  const card = page.getByTestId('tour-card');
  await expect(card.getByText('Step 1 of 6')).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(axe.violations).toEqual([]);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card.getByText('Step 2 of 6')).toBeVisible();
  await card.getByRole('button', { name: 'Back' }).click();
  for (let i = 0; i < 5; i++) await card.getByRole('button', { name: 'Next' }).click();
  await expect(card.getByText('Step 6 of 6')).toBeVisible();
  await card.getByRole('button', { name: 'Done' }).click();
  await expect(card).toBeHidden();

  // Seen once: opening the sample again does not start the tour, even after a reload.
  await page.reload();
  await page.getByTestId('home-toggle').click();
  await page
    .getByRole('main', { name: 'Home' })
    .getByRole('button', { name: 'Open sample project', exact: true })
    .click();
  await expect(page.getByRole('main', { name: 'Equipment editor' })).toBeVisible();
  await expect(card).toBeHidden();

  // The tour is still there on request.
  await page.getByTestId('home-toggle').click();
  await page.getByRole('main', { name: 'Home' }).getByRole('button', { name: 'Take the tour' }).click();
  await expect(card.getByText('Step 1 of 6')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
});
