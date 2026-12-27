// One list of checks (PRD Q31, ADR-0120): the status strip counts problems from every tab, says what is not
// entered, and each line opens the tab where it is put right.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator } from '@playwright/test';

async function pasteInto(cell: Locator, text: string) {
  await cell.click();
  await cell.evaluate((el, data) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', data);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}

test('one-list-of-checks', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  // A new vessel: nothing wrong, but no nozzles yet.
  const strip = page.getByRole('main').getByRole('button', { name: /errors? · / });
  await expect(strip).toHaveText('0 errors · 0 warnings · 1 not entered');
  await strip.click();
  const list = page.getByRole('region', { name: 'Checks' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: /No nozzles are entered/ }).click();
  await expect(list).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Nozzles' })).toHaveAttribute('aria-selected', 'true');

  // Two rows pasted, one size and one flange type that cannot be read.
  await page.getByRole('button', { name: 'Add row' }).click();
  const grid = page.getByRole('grid', { name: 'Nozzles' });
  await pasteInto(
    grid.locator('[data-cell="0:0"]'),
    'Mark\tNPS\tClass\tFlange\nN1\tabc\t150\tWN\nN2\t6\t150\tbolted\n',
  );
  const mapping = page.getByRole('dialog').getByRole('button', { name: /^Paste/ });
  if (await mapping.isVisible()) await mapping.click();
  await expect(strip).toHaveText('1 error · 1 warning');

  // Counted from another tab too, and the line leads back.
  await page.getByRole('tab', { name: 'Supports' }).click();
  await expect(strip).toHaveText('1 error · 1 warning');
  await strip.click();
  await expect(list.getByRole('button', { name: /Error\s*Nozzles, row 1/ })).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('main').analyze();
  expect(axe.violations).toEqual([]);
  // The user accepts the flange type the row kept.
  await list.getByRole('button', { name: 'Value is right' }).click();
  await expect(strip).toHaveText('1 error · 0 warnings');
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
});
