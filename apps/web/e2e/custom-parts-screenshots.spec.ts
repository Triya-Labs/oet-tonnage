// The custom part sheet (M9 step 4, ADR-0132) at both reference sizes, light and dark: the start, the chimney tray
// example, the outline with its corners, and the tab it is opened from.
import { expect, test } from '@playwright/test';

for (const size of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`custom-parts-${size.width}x${size.height}-${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2400');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('12000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('16');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
      const create = dialog.getByRole('button', { name: 'Create' });
      await expect(create).toBeEnabled();
      await create.click();
      await expect(dialog).toBeHidden();
      await page.getByRole('tab', { name: 'Internals' }).click();

      const shoot = async (name: string) => {
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `screenshots/custom-parts-${name}-${size.width}x${size.height}-${theme}.png`,
        });
      };
      await page.getByRole('button', { name: 'Build your own part' }).click();
      const sheet = page.getByTestId('custom-part');
      await expect(sheet).toBeVisible();
      await shoot('start');
      await sheet.getByRole('button', { name: 'Chimney tray' }).click();
      await expect(sheet.getByTestId('part-kg')).toHaveText(/[1-9]/);
      await sheet
        .getByRole('listitem', { name: 'Piece 1:' })
        .getByRole('textbox', { name: 'Diameter' })
        .focus();
      await shoot('chimney-tray');
      await page.getByRole('button', { name: 'Done' }).click();
      await expect(page.getByRole('grid', { name: 'Internals' })).toContainText('Chimney tray');
      await shoot('on-the-tab');
      await page.getByRole('button', { name: 'Build your own part' }).click();
      await sheet.getByRole('button', { name: 'Internal dome' }).click();
      await expect(sheet.getByTestId('part-kg')).toHaveText(/[1-9]/);
      await shoot('internal-dome');
      await sheet.getByRole('button', { name: 'Your own outline', exact: true }).click();
      await shoot('own-outline');
    });
  }
}
