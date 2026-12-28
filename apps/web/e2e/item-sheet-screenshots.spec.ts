// Screenshots of the size sheet of an attachment and an internal, their size tables, and the list to add from
// (M9 step 5, ADR-0135 to 0137).
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`items ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      const shot = async (name: string) => {
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `screenshots/${name}-${size.width}x${size.height}-${theme}.png`,
          animations: 'disabled',
        });
      };
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2400');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('24000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('16');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('18');
      await dialog.getByRole('button', { name: 'Create' }).click();
      const offline = page.getByRole('button', { name: 'Dismiss' });
      await offline.click({ timeout: 5000 }).catch(() => undefined);

      const list = page.getByTestId('catalogue');
      const add = async (item: RegExp, button: RegExp) => {
        await page.getByRole('button', { name: 'Add an item' }).click();
        await list.getByRole('button', { name: item }).click();
        await list.getByRole('button', { name: button }).click();
      };
      await page.getByRole('tab', { name: 'Internals' }).click();
      await add(/^Vortex breaker: crossed/, /^Add vortex/);
      await list.getByRole('button', { name: 'Open its sizes' }).click();
      await expect(page.getByRole('heading', { name: /: sizes$/ })).toBeVisible();
      await shot('item-sheet-internal');

      await page.getByRole('tab', { name: 'Attachments' }).click();
      await add(/^Lifting lugs/, /^Add lifting/);
      await shot('catalogue');
      await list.getByRole('button', { name: 'Open its sizes' }).click();
      await expect(page.getByRole('heading', { name: /: sizes$/ })).toBeVisible();
      await shot('item-sheet-attachment');

      await page.getByRole('button', { name: /not entered/ }).click();
      await page.getByRole('button', { name: /Usual items not settled/ }).click();
      await list.getByRole('button', { name: /^Tailing lug/ }).click();
      await shot('catalogue-open-items');
    });
  }
}
