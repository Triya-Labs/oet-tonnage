// M8 item H: in-app help works offline, opens from Home and from the workbench (at the page of the active tab),
// and is keyboard-complete.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('help-opens-from-home-and-the-workbench-offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();

  // Home: the first-steps page.
  const home = page.getByRole('main', { name: 'Home' });
  await home.getByRole('button', { name: 'Help' }).click();
  const dialog = page.getByRole('dialog', { name: 'Help' });
  await expect(dialog.getByRole('heading', { name: 'First steps', level: 3 })).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('dialog').analyze();
  expect(axe.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Workbench: Help opens at the page of the tab in view, and the nav switches pages.
  await home.getByRole('button', { name: 'New project' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  await page.getByRole('dialog', { name: 'New equipment' }).getByRole('button', { name: 'Create' }).click();
  await page.getByRole('tab', { name: /Nozzles/ }).click();
  await page.getByTestId('help-open').click();
  await expect(dialog.getByRole('heading', { name: 'Nozzles', level: 3 })).toBeVisible();
  await dialog
    .getByRole('navigation', { name: 'Help topics' })
    .getByRole('button', { name: 'Reports and workbooks' })
    .click();
  await expect(dialog.getByRole('heading', { name: 'Reports and workbooks', level: 3 })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await context.setOffline(false);
});
