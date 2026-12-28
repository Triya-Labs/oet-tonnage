// M3.8: packages end to end — export a project package, import it in another browser profile ("another
// machine") with identical weights and content hash, link a project to a local file, the export reminder,
// and the warning when the same project is open in two tabs (PRD §18, §21).
import AxeBuilder from '@axe-core/playwright';
import { readPackage } from '@oet/tonnage-core';
import { expect, test, type Download, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function newProject(page: Page, name: string, tag: string) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
  // A vessel from the quick-start dialog (M3.3) with its defaults: elements, saddles or skirt, real weights.
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const quickStart = page.getByRole('dialog', { name: 'New equipment' });
  await quickStart.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await quickStart.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue(tag);
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
}

async function exportProject(
  page: Page,
  sender?: string,
): Promise<{ download: Download; bytes: Uint8Array }> {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as a file…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save as a file' });
  await expect(dialog).toBeVisible();
  if (sender !== undefined) await dialog.getByRole('textbox', { name: 'Prepared by' }).fill(sender);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  await expect(dialog).toBeHidden();
  return { download, bytes: new Uint8Array(await readFile((await download.path())!)) };
}

const fabrication = (page: Page) => page.getByTestId('weight-fabrication').locator('dd');

test('package-round-trip', async ({ page, browser, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) external.push(r.url());
  });
  await newProject(page, 'Hydrocracker revamp', 'V-101');
  await page.getByRole('textbox', { name: 'Service' }).fill('HP separator');
  await expect(fabrication(page)).toHaveAttribute('data-live', 'true');
  const weight = await fabrication(page).textContent();
  const first = await exportProject(page, 'A. Estimator');
  expect(first.download.suggestedFilename()).toBe('Hydrocracker revamp.tonnage.zip');

  // Another machine: a fresh browser profile with nothing stored.
  const other = await browser.newContext();
  const vendor = await other.newPage();
  await vendor.goto('/');
  await vendor.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const dialog = vendor.getByRole('dialog', { name: 'Open a project file' });
  await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles({
    name: 'Hydrocracker revamp.tonnage.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(first.bytes),
  });
  await expect(dialog.getByText('A. Estimator')).toBeVisible();
  await expect(dialog.getByTestId('import-equipment')).toContainText('V-101');
  await expect(dialog.getByRole('radio', { name: 'Open as a new project' })).toBeChecked();
  const axe = await new AxeBuilder({ page: vendor }).include('dialog').analyze();
  expect(axe.violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(vendor.getByRole('textbox', { name: 'Project name' })).toHaveValue('Hydrocracker revamp');
  await expect(vendor.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-101');
  await expect(fabrication(vendor)).toHaveAttribute('data-live', 'true');
  expect(await fabrication(vendor).textContent()).toBe(weight);

  // Re-exported unchanged on the other machine: the same content hash (PRD §3 integrity).
  const second = await exportProject(vendor, 'B. Vendor');
  const a = readPackage(first.bytes);
  const b = readPackage(second.bytes);
  expect(a.ok && b.ok).toBe(true);
  if (a.ok && b.ok) {
    expect(b.package.manifest.contentHash).toBe(a.package.manifest.contentHash);
    expect(b.package.manifest.sender.name).toBe('B. Vendor');
  }
  await other.close();
  expect(external).toEqual([]);
});

test('import-equipment-into-open-project-as-copy', async ({ page }) => {
  await newProject(page, 'Alpha', 'V-101');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as a file…' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Save as a file' });
  await exportDialog.getByRole('radio', { name: 'Selected equipment' }).check();
  await expect(exportDialog.getByRole('checkbox', { name: /V-101/ })).toBeChecked();
  await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
  await expect(exportDialog.getByText('Saves Alpha V-101.tonnage.zip')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  const bytes = await readFile((await download.path())!);

  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open a file…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open a project file' });
  await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: bytes,
  });
  await expect(dialog.getByRole('radio', { name: 'Add to Alpha' })).toBeChecked();
  await expect(dialog.getByTestId('import-equipment')).toContainText('already in this project');
  await dialog.getByRole('radio', { name: 'Add them as separate copies' }).check();
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  // Copies skip the original's revisions (an info note), so the dialog closes.
  await expect(dialog).toBeHidden();
  const tree = page.getByRole('navigation', { name: 'Project tree' });
  await expect(tree.getByText('V-101')).toHaveCount(2);
  // One undo step removes the import.
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  await page.keyboard.press('Control+z');
  await expect(tree.getByText('V-101')).toHaveCount(1);
});

test('link-project-to-a-local-file', async ({ page }) => {
  // The save picker is replaced by a file in the origin-private file system: a real FileSystemFileHandle
  // that can be stored and written, without an OS dialog.
  await page.addInitScript(() => {
    const w = window as unknown as {
      showSaveFilePicker: (o?: { suggestedName?: string }) => Promise<FileSystemFileHandle>;
    };
    w.showSaveFilePicker = async (opts) =>
      (await navigator.storage.getDirectory()).getFileHandle(opts?.suggestedName ?? 'x.tonnage.zip', {
        create: true,
      });
  });
  await newProject(page, 'Linked drum', 'V-201');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Keep a file up to date…' }).click();
  const size = () =>
    page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      try {
        return (await (await dir.getFileHandle('Linked drum.tonnage.zip')).getFile()).size;
      } catch {
        return 0; // not created yet
      }
    });
  await expect.poll(size).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'File', exact: true })).toHaveAttribute(
    'data-linked',
    'true',
  );
  const firstSize = await size();
  // Every change is also written to the file (after a short pause).
  await page.getByRole('textbox', { name: 'Service' }).fill('Flash drum with a much longer service name');
  await expect.poll(size, { timeout: 10_000 }).not.toBe(firstSize);

  // After a reload the link is remembered.
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-201');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.getByRole('menu')).toContainText('Also written to Linked drum.tonnage.zip');
  await page.getByRole('menuitem', { name: 'Stop writing to the file' }).click();
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Keep a file up to date…' })).toBeEnabled();
});

test('export-reminder-after-seven-days', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-01T09:00:00Z') });
  await newProject(page, 'Forgotten', 'V-301');
  await expect(page.getByTestId('notice-reminder')).toHaveCount(0);
  await page.clock.setSystemTime(new Date('2026-12-08T09:00:01Z'));
  await page.reload();
  const notice = page.getByTestId('notice-reminder');
  await expect(notice).toContainText('has not been saved as a file for 7 days');
  await notice.getByRole('button', { name: 'Dismiss' }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-301');
  await expect(page.getByTestId('notice-reminder')).toHaveCount(0);
});

test('same-project-in-two-tabs-warns', async ({ page, context }) => {
  await newProject(page, 'Shared', 'V-401');
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-401');
  await expect(page.getByTestId('notice-other-tab')).toBeVisible();
  await expect(second.getByTestId('notice-other-tab')).toBeVisible();

  await second.getByRole('textbox', { name: 'Tag' }).fill('V-401A');
  await expect(second.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  const notice = page.getByTestId('notice-saved-elsewhere');
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Load the other one' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-401A');

  await second.close();
  await expect(page.getByTestId('notice-other-tab')).toHaveCount(0);
});
