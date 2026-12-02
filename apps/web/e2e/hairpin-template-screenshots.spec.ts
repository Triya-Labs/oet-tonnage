// `pnpm screenshots` for M7 item 4 (ADR-0087): the Hairpin / double pipe form, its runs on the Piping/coils tab and
// both sides in the Liquids panel.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`hairpin template ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Lube oil coolers');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('radio', { name: 'Hairpin / double pipe', exact: true }).check({ force: true });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('E-401');
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-hairpin-quick-start-${size.width}x${size.height}-${theme}.png`,
      });

      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await expect(page.getByTestId('liquids-full-volume-tube')).toContainText('0.028');
      await page.getByTestId('liquids-panel').scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-hairpin-liquids-${size.width}x${size.height}-${theme}.png`,
      });

      await page.getByRole('tab', { name: 'Piping/coils' }).click();
      const grid = page.getByRole('grid', { name: 'Piping and coils' });
      await expect(grid).toContainText('Outer pipe (annulus)');
      // Bring the fittings, flange, closure, side and weight columns into view.
      await grid.evaluate((el) => {
        for (let n: Element | null = el; n; n = n.parentElement)
          if (n.scrollWidth > n.clientWidth + 1) {
            n.scrollLeft = n.scrollWidth;
            break;
          }
      });
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/m7-hairpin-piping-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
