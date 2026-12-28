// `pnpm screenshots` for M8 item R5 (ADR-0104): the drafting layer on a horizontal drum with three nozzles, a
// vertical vessel, and a tank, at both sizes in both themes → screenshots/m8/r5/.
import { expect, test, type Page } from '@playwright/test';
import { tankPackage } from './tank-fixture';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function newVessel(page: Page, orientation: 'Horizontal' | 'Vertical', theme: 'light' | 'dark') {
  await page.goto('/');
  if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(orientation === 'Horizontal' ? 'D-101' : 'C-101');
  await dialog.getByRole('radio', { name: orientation }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog
    .getByRole('textbox', { name: /Length TL–TL/ })
    .fill(orientation === 'Horizontal' ? '6000' : '9000');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Add row' }).click();
}

async function shoot(page: Page, name: string, size: (typeof SIZES)[number], theme: string) {
  const toggle = page.getByRole('button', { name: 'Show live panel' });
  if (await toggle.isVisible()) await toggle.click();
  await page.waitForTimeout(500); // the drawer settles
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `screenshots/m8/r5/${name}-${size.width}x${size.height}-${theme}.png` });
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`drafting horizontal ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await newVessel(page, 'Horizontal', theme);
      await shoot(page, 'drafting-horizontal', size, theme);
    });
    test(`drafting vertical ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await newVessel(page, 'Vertical', theme);
      await shoot(page, 'drafting-vertical', size, theme);
    });
    test(`drafting tank ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
      const dialog = page.getByRole('dialog', { name: 'Open a project file' });
      await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await tankPackage());
      await dialog.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(dialog).toBeHidden();
      await shoot(page, 'drafting-tank', size, theme);
    });
  }
}
