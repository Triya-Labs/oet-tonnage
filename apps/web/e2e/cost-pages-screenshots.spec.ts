// `pnpm screenshots` for M7 item 9 (ADR-0092): the Reports menu with the "Strip cost data" option (rate card present)
// and the cost pages of the equipment and project PDFs, rendered to PNG. Synthetic card in a made-up currency.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addRates } from './cost-steps';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

async function projectWithRateCard(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Refinery debottleneck');
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await page
    .getByRole('button', { name: 'Dismiss' })
    .click({ timeout: 4000 })
    .catch(() => undefined);
  await addRates(page);
  await page.getByRole('tab', { name: 'Elements' }).click();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`reports menu with strip cost ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await projectWithRateCard(page);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('button', { name: 'Reports' }).click();
      await page.getByRole('menuitemcheckbox', { name: 'Leave out the costs' }).hover();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/m7-cost-menu-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

test('cost pages of the PDFs rendered to PNG', async ({ page }) => {
  await projectWithRateCard(page);
  const dir = mkdtempSync(join(tmpdir(), 'cost-'));
  for (const [item, name] of [
    ['Weight report (PDF)', 'm7-cost-page-equipment'],
    ['Project summary (PDF)', 'm7-cost-page-project'],
  ] as const) {
    await page.getByRole('button', { name: 'Reports' }).click();
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: item, exact: true }).click(),
    ]);
    const pdf = join(dir, `${name}.pdf`);
    writeFileSync(pdf, readFileSync((await dl.path())!));
    const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [pdf]).toString())![1]);
    let costPage = 0;
    for (let p = 1; p <= pages && !costPage; p++) {
      const text = execFileSync('pdftotext', ['-f', String(p), '-l', String(p), pdf, '-']).toString();
      if (/cost \(estimate\)/i.test(text)) costPage = p;
    }
    expect(costPage).toBeGreaterThan(0);
    execFileSync('pdftoppm', [
      '-png',
      '-r',
      '110',
      '-f',
      String(costPage),
      '-l',
      String(costPage),
      pdf,
      join(dir, name),
    ]);
    const out = readdirSync(dir).find((f) => f.startsWith(name) && f.endsWith('.png'))!;
    renameSync(join(dir, out), `screenshots/${name}.png`);
  }
});
