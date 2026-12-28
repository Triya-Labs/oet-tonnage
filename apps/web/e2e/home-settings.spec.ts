// M3 item 10: Home screen, settings (profile, datasets, danger zone). Story: "home-to-settings-wipe".
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('home-lists-projects-and-opens-one', async ({ page }) => {
  await page.goto('/');
  const home = page.getByRole('main', { name: 'Home' });
  await expect(home.getByText('No projects in this browser yet')).toBeVisible();
  await home.getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();

  await page.getByTestId('home-toggle').click();
  await expect(home.getByRole('button', { name: 'Open Hydrocracker revamp' })).toBeVisible();
  await home.getByRole('searchbox', { name: 'Search projects' }).fill('zzz');
  await expect(home.getByText('No project matches "zzz".')).toBeVisible();
  await home.getByRole('searchbox', { name: 'Search projects' }).fill('hydro');
  await home.getByRole('button', { name: 'Open Hydrocracker revamp' }).click();
  await expect(page.getByRole('heading', { name: 'Equipment list' })).toBeVisible();
});

test('settings-profile-datasets-and-wipe', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByLabel('Name', { exact: true }).fill('A. Estimator');
  await dialog.getByLabel('Company').fill('EPC Ltd');
  await dialog.getByRole('button', { name: 'Save profile' }).click();
  await expect(dialog.getByText('Profile saved.')).toBeVisible();
  await expect(dialog.getByTestId('settings-datasets').getByRole('row', { name: /pipe\.b36/ })).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('dialog').analyze();
  expect(axe.violations).toEqual([]);

  await dialog.getByRole('button', { name: 'Wipe all data…' }).click();
  const wipe = dialog.getByRole('button', { name: 'Wipe all data', exact: true });
  await expect(wipe).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await dialog.getByLabel(/Type "delete all data"/).fill('delete all data');
  await wipe.click();
  await expect(
    page.getByRole('main', { name: 'Home' }).getByText('No projects in this browser yet'),
  ).toBeVisible();
});
