// `pnpm screenshots` for M7 item 6 (ADR-0089): the quick-thickness dialog with a result, the Elements tab after
// Apply (the "from helper" mark on the thickness cell) and the S table editor with a project override.
import { expect, test, type Page } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function quickStartDrum(page: Page) {
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`thickness helper ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Refinery debottleneck');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await quickStartDrum(page);
      // The service-worker notice would cover the bottom of every shot.
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 4000 })
        .catch(() => undefined);
      await page.getByRole('textbox', { name: 'Service' }).fill('HP separator');

      // Dialog: S from the table (SA-516 Gr.70 is the drum's plate), pressure in bar.
      const cell = page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:3"]');
      await cell.click();
      await page.keyboard.press('Alt+Enter');
      const helper = page.getByRole('dialog', { name: 'Quick thickness (preliminary)' });
      await helper.getByRole('textbox', { name: /Design pressure/ }).fill('15 bar');
      await helper.getByRole('textbox', { name: /Design temperature/ }).fill('200');
      await helper.getByLabel('Material in the S table').selectOption('SA-516 Gr.70');
      await expect(helper.getByTestId('helper-selected')).not.toHaveText('');
      await helper.getByRole('checkbox', { name: /Preliminary/ }).check();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-helper-dialog-${size.width}x${size.height}-${theme}.png`,
      });

      // Elements tab after Apply: the accent calculator button marks the helper thickness.
      await helper.getByRole('button', { name: 'Apply thickness' }).click();
      await expect(helper).toBeHidden();
      await expect(cell.getByRole('button', { name: /from helper/ })).toBeVisible();
      await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:2"]').hover();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-helper-elements-${size.width}x${size.height}-${theme}.png`,
      });

      // Settings tab: the S table of the drum's plate with a project override on the 100 °C row.
      await page.getByRole('tab', { name: 'Settings' }).click();
      const section = page.getByTestId('stress-table');
      await section.getByLabel('Material').first().selectOption('SA-516 Gr.70');
      const grid = section.getByRole('grid', { name: 'S table SA-516 Gr.70' });
      await grid.locator('[data-cell="1:2"]').click();
      await page.keyboard.type('130');
      await page.keyboard.press('Enter');
      await section.scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m7-s-table-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
