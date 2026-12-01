// `pnpm screenshots` for M4 item 3 (ADR-0051): the lookup-table editor on the built-in saddle set's chord
// table, and the CSV import step with a column mapping, the preview and the file's problems.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

const CSV = [
  '# Company std SUP-12 table 3: saddle chord factor by contact angle',
  'arc (deg),k_chord,Remarks',
  '120,0.866,standard',
  '150,0.966,',
  '135,0.924,',
  '165,0.991,wide',
  'n/a,1,check',
].join('\n');

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`lookup tables ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('button', { name: /^Library/ }).click();
      const library = page.getByRole('dialog', { name: 'Library' });
      const row = library
        .getByRole('grid', { name: /by scope/ })
        .getByRole('row')
        .filter({ hasText: 'builtin.saddle-set' });
      await row.getByRole('gridcell').first().click();
      await page.keyboard.press('Space');
      await library.getByRole('button', { name: 'Edit lookup tables…' }).click();
      const tables = page.getByRole('dialog', { name: /^Lookup tables/ });
      await tables.getByLabel('Try a key').fill('140');
      await expect(tables.getByTestId('tables-try-result')).toHaveText(/^Row /);
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/lookup-tables-${size.width}x${size.height}-${theme}.png` });

      await tables.getByTestId('tables-csv-input').setInputFiles({
        name: 'company-chord.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(CSV),
      });
      await expect(tables.getByTestId('csv-summary')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `screenshots/lookup-tables-csv-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}
