// `pnpm screenshots` for M8 item R8 (ADR-0102): the weight-report PDF of a vessel, an exchanger and a tank in the
// Drafting sheet style. A PDF has no theme or screen size, and reports never follow the app's theme or style, so
// the vessel report is made with the app in its dark theme to show that: each downloaded PDF is rasterised page by
// page with `pdftoppm` (poppler) when it is installed, and checked to embed Plex and no Inter.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { tankPackage } from './tank-fixture';

const OUT = 'screenshots/m8/r8';

async function newProject(page: Page, name: string): Promise<void> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
}

async function newEquipment(page: Page, tag: string, kind?: 'Exchanger'): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  if (kind) await dialog.getByRole('radio', { name: kind }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue(tag);
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

async function reportPages(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Reports' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Weight report (PDF)', exact: true }).click(),
  ]);
  await mkdir(OUT, { recursive: true });
  const pdf = `${OUT}/${name}-report.pdf`;
  await copyFile((await dl.path())!, pdf);
  const s = (await readFile(pdf)).toString('latin1');
  expect(s).toMatch(/\/FontName \/PlexSans/);
  expect(s).toMatch(/\/FontName \/PlexMono/);
  expect(s).not.toMatch(/Inter/);
  try {
    execFileSync('pdftoppm', ['-r', '110', '-png', pdf, `${OUT}/${name}-report-page`]);
  } catch {
    // No poppler on this machine: the PDF is still saved.
  }
  expect((await dl.failure()) ?? null).toBeNull();
}

test('vessel report pages (app in dark theme)', async ({ page }) => {
  await newProject(page, 'Refinery debottleneck');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await newEquipment(page, 'V-101');
  await page.getByRole('textbox', { name: 'Service' }).fill('HP separator');
  await reportPages(page, 'vessel');
});

test('exchanger report pages', async ({ page }) => {
  await newProject(page, 'Hydrocracker revamp');
  await newEquipment(page, 'E-101', 'Exchanger');
  await page.getByRole('textbox', { name: 'Service' }).fill('Feed / effluent exchanger');
  await reportPages(page, 'exchanger');
});

test('tank report pages', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open a project file' });
  await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await tankPackage());
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await reportPages(page, 'tank');
});
