// `pnpm screenshots` for M7 item 8 (ADR-0091): the rate card editor with a synthetic card in a made-up currency.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

const MATERIAL =
  'family,form,spec,rate\nCarbon steel,plate,,1.5\nCarbon steel,pipe,,2.25\nStainless 316 type,plate,,6';
const FAB =
  'class,family,rate\nvessel-vertical,Carbon steel,2.5\nexchanger,Carbon steel,3\nexchanger-bundle,Stainless 316 type,5';
const EXTRAS =
  'label,kind,value,scope\nNDT,lump,1200,equipment\nPainting,percent,4 %,equipment\nTransport,lump,8000,project\nOverhead and profit,percent,10 %,project';

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`rate card ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Refinery debottleneck');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-101');
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(dialog).toBeHidden();
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 4000 })
        .catch(() => undefined);
      await page.getByRole('tab', { name: 'Settings' }).click();
      const section = page.getByTestId('rate-card');

      // Empty template.
      await section.scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m7-rates-empty-${size.width}x${size.height}-${theme}.png` });

      // A synthetic card filled through CSV paste.
      await section.getByRole('textbox', { name: 'Currency label' }).fill('XC');
      await section.getByRole('button', { name: 'Create empty rate card' }).click();
      const csv = section.getByRole('form', { name: 'Paste CSV' });
      for (const [block, text] of [
        ['material', MATERIAL],
        ['fabrication', FAB],
        ['extras', EXTRAS],
      ] as const) {
        await csv.getByLabel('Block').selectOption(block);
        await csv.getByRole('textbox', { name: 'CSV rows' }).fill(text);
        await csv.getByRole('button', { name: 'Add rows' }).click();
        await expect(csv).toContainText('Imported');
      }
      await csv.getByLabel('Block').selectOption('material');
      await csv.getByRole('textbox', { name: 'CSV rows' }).fill('Carbon steel,plate,,1.5\nOops,plate,,1');
      await csv.getByRole('button', { name: 'Add rows' }).click();
      await section.getByRole('heading', { name: 'Rate card (estimate)' }).scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m7-rates-card-${size.width}x${size.height}-${theme}.png` });
      await csv.scrollIntoViewIfNeeded();
      await page.mouse.move(0, size.height - 1);
      await page.screenshot({ path: `screenshots/m7-rates-csv-${size.width}x${size.height}-${theme}.png` });
    });
  }
}
