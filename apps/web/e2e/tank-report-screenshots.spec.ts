// `pnpm screenshots` for M6 item 14 (ADR-0079): the pages of a tank's weight report. A PDF has no theme or screen
// size, so one set is made: the downloaded PDF is rasterised page by page with `pdftoppm` (poppler) when it is
// installed, and the PDF itself is kept next to the pictures.
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { tankPackage } from './tank-fixture';

test('tank report pages', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open a project file' });
  // The 20 m tank of the other tank screenshots, with the IS 803 supported-roof structure entered.
  const roof = {
    type: 'cone-supported',
    thickness: 5,
    slope: 0.0625,
    rafters: { sectionId: 'ISMC 150', count: 32 },
    girders: { sectionId: 'ISMB 300', count: 4 },
    columns: { sectionId: 'ISMB 200', count: 5 },
  } as const;
  await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await tankPackage({ roof }));
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await page.getByRole('button', { name: 'Reports' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Weight report (PDF)', exact: true }).click(),
  ]);
  await mkdir('screenshots', { recursive: true });
  const pdf = 'screenshots/tank-report.pdf';
  await copyFile((await dl.path())!, pdf);
  try {
    execFileSync('pdftoppm', ['-r', '110', '-png', pdf, 'screenshots/tank-report-page']);
  } catch {
    // No poppler on this machine: the PDF is still saved.
  }
  expect((await dl.failure()) ?? null).toBeNull();
});
