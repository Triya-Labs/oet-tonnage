// `pnpm screenshots` for M8 R7 (ADR-0100): dialogs, Home (drawing register), tour card, menus and popovers in the
// Drafting sheet style. Writes to screenshots/m8/r7/ (the M8 gallery path is owned by item Q).
import { expect, test, type Page } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-r7 dialogs and home ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      test.setTimeout(120_000);
      const tag = `${size.width}x${size.height}-${theme}`;
      const shot = async (name: string) => {
        await settle(page);
        await page.screenshot({ path: `screenshots/m8/r7/${name}-${tag}.png` });
      };
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await shot('home-first-run');

      // Tour card over the sample project.
      await page.getByRole('button', { name: 'Open sample project', exact: true }).click();
      await expect(page.getByTestId('tour-card')).toBeVisible();
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      await shot('tour-card');
      await page.getByRole('button', { name: 'Skip tour' }).click();
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 2000 })
        .catch(() => undefined);

      // Menus.
      await page.getByRole('button', { name: 'Package', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Export package…' }).hover();
      await shot('menu-package');
      await page.getByRole('menuitem', { name: 'Export package…' }).click();
      const exportDialog = page.getByRole('dialog', { name: 'Export package' });
      await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
      await shot('dialog-export');
      await page.keyboard.press('Escape');
      await expect(exportDialog).toBeHidden();

      await page.getByRole('button', { name: 'Reports', exact: true }).click();
      await page.getByRole('menuitem').first().hover();
      await shot('menu-reports');
      await page.keyboard.press('Escape');

      // Compare.
      await page.getByRole('button', { name: 'Package', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Compare packages…' }).click();
      await expect(page.getByRole('dialog', { name: 'Compare packages' })).toBeVisible();
      await shot('dialog-compare');
      await page.keyboard.press('Escape');

      // Revisions.
      await page.getByRole('button', { name: /^Revisions/ }).click();
      const revisions = page.getByRole('dialog', { name: /^Revisions/ });
      await revisions.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
      await revisions.getByRole('textbox', { name: 'Initials' }).fill('AE');
      await revisions.getByRole('textbox', { name: 'Reason' }).fill('For enquiry');
      await revisions.getByRole('button', { name: /^Issue rev/ }).click();
      await expect(revisions.getByRole('status').first()).toContainText('issued');
      await shot('dialog-revisions');
      await page.keyboard.press('Escape');

      // Quick thickness helper.
      const cell = page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:3"]');
      await cell.click();
      await page.keyboard.press('Alt+Enter');
      const helper = page.getByRole('dialog', { name: 'Quick thickness (preliminary)' });
      await helper.getByRole('textbox', { name: /Design pressure/ }).fill('15 bar');
      await helper.getByRole('textbox', { name: /Design temperature/ }).fill('200');
      await shot('dialog-helper');
      await page.keyboard.press('Escape');

      // Settings, Library, Packs, Help.
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await expect(settings).toBeVisible();
      await shot('dialog-settings');
      await settings.getByRole('button', { name: 'Manage packs…' }).click();
      await expect(page.getByRole('dialog', { name: 'Standard packs' })).toBeVisible();
      await shot('dialog-packs');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /^Library:/ }).click();
      await expect(page.getByRole('dialog', { name: 'Library' })).toBeVisible();
      await shot('dialog-library');
      await page.keyboard.press('Escape');
      await page.getByTestId('help-open').click();
      await expect(page.getByRole('dialog', { name: 'Help' })).toBeVisible();
      await shot('dialog-help');
      await page.keyboard.press('Escape');

      // Quick start (new equipment).
      if (size.width <= 1366) await page.getByRole('button', { name: 'Show project tree' }).click();
      await page
        .getByRole('button', { name: /^Add an equipment to/ })
        .first()
        .click();
      await expect(page.getByRole('dialog', { name: 'New equipment' })).toBeVisible();
      await shot('dialog-quick-start');
      await page.keyboard.press('Escape');

      // Home with the register of projects.
      await page.getByTestId('home-toggle').click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
      await page.getByTestId('home-toggle').click();
      await expect(page.getByRole('main', { name: 'Home' })).toBeVisible();
      await shot('home-register');
    });
  }
}
