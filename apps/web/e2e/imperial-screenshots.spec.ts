// `pnpm screenshots` for M7 item 14 (ADR-0096): the same screens in an imperial project: the top-bar unit toggle, the
// vessel quick start, the Elements tab with its sketch and live panel, the Tank tab, and the Exchanger tab.
import { expect, test, type Page } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function shot(page: Page, name: string, size: { width: number; height: number }, theme: string) {
  await page.mouse.move(0, size.height - 1);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `screenshots/imperial-${name}-${size.width}x${size.height}-${theme}.png` });
}

/** The tree is a collapsed rail at laptop width: open it when the add button is hidden. */
async function addEquipment(page: Page) {
  const add = page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: /^Add an equipment/ })
    .first();
  if (!(await add.isVisible())) await page.getByRole('button', { name: 'Show project tree' }).click();
  await add.click();
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`imperial screens ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Gulf debottleneck');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('group', { name: 'Units' }).getByRole('button', { name: 'Imperial' }).click();

      // Vessel quick start (horizontal drum, 2000 × 6000 mm entered; shown in inches).
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
      await dialog.getByRole('radio', { name: 'Horizontal' }).check();
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('78.75');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('236.25');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('1/2');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('1/2');
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await shot(page, 'vessel-quick-start', size, theme);
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(dialog).toBeHidden();
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 800 })
        .catch(() => undefined);
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');

      await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:4"]').hover();
      await shot(page, 'elements', size, theme);
      // Below 1500 px the live panel is a drawer behind its button.
      const toggle = page.getByRole('button', { name: 'Show live panel' });
      if (await toggle.isVisible()) {
        await toggle.click();
        await page.waitForTimeout(400);
        await shot(page, 'live-panel', size, theme);
        await page.getByRole('button', { name: 'Hide live panel' }).click();
      }

      // Tank.
      await addEquipment(page);
      const tank = page.getByRole('dialog', { name: 'New equipment' });
      await tank.getByRole('radio', { name: 'Tank' }).check({ force: true });
      await tank.getByRole('textbox', { name: 'Tag' }).fill('T-201');
      await tank.getByRole('button', { name: 'Create' }).click();
      await expect(tank).toBeHidden();
      await page.getByRole('tab', { name: 'Tank', exact: true }).click();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await shot(page, 'tank', size, theme);

      // Exchanger.
      await addEquipment(page);
      const ex = page.getByRole('dialog', { name: 'New equipment' });
      await ex.getByRole('radio', { name: 'Exchanger', exact: true }).check({ force: true });
      await ex.getByRole('textbox', { name: 'Tag' }).fill('E-101');
      await ex.getByRole('button', { name: 'Create' }).click();
      await expect(ex).toBeHidden();
      await page.getByRole('tab', { name: 'Exchanger', exact: true }).click();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await shot(page, 'exchanger', size, theme);
    });
  }
}
