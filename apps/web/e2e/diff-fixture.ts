// The EPC / vendor scenario of PRD §18 as a reusable setup (M7 item 12): the EPC creates a project of two equipment
// and exports it as rev 0; the vendor, in another browser profile, imports it, adds 2300 kg of internals to V-101 and
// returns V-101 as an equipment package. Used by the acceptance e2e and its screenshots.
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

export interface PackageFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

async function createEquipment(page: Page, tag: string, open: Locator) {
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue(tag);
}

async function download(page: Page, trigger: () => Promise<void>): Promise<PackageFile> {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  return {
    name: dl.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: await readFile((await dl.path())!),
  };
}

async function openExport(page: Page, sender: string) {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as a file…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save as a file' });
  await dialog.getByRole('textbox', { name: 'Prepared by' }).fill(sender);
  return dialog;
}

// Attachments grid columns: kind 0, part 1, description 2, qty 3, kg 7, bucket 8.
const C = { kind: 0, description: 2, kg: 6, bucket: 7 };

/** The vendor's 2300 kg, the only seeded number of the scenario. */
export const VENDOR_KG = 2300;

/**
 * Runs the scenario on `page` (the EPC) and a fresh context from `browser` (the vendor). Leaves `page` on the EPC's
 * project with nothing open; returns the EPC's rev 0 package and the vendor's return.
 */
export async function epcAndVendor(
  page: Page,
  browser: Browser,
  watch: (p: Page) => void = () => {},
): Promise<{ epc: PackageFile; returned: PackageFile }> {
  // The project tree is a drawer below 1366 px wide; the setup uses it, so it runs at full size.
  await page.setViewportSize({ width: 1920, height: 1080 });
  // EPC: a project of two equipment, sent as rev 0 without rates.
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
  await createEquipment(page, 'V-101', page.getByRole('main').getByRole('button', { name: 'Equipment' }));
  await createEquipment(page, 'V-102', page.getByRole('button', { name: /^Add an equipment to/ }).first());
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  const exportDialog = await openExport(page, 'A. Estimator');
  const epc = await download(page, () =>
    exportDialog.getByRole('button', { name: 'Save', exact: true }).click(),
  );
  await expect(exportDialog).toBeHidden();
  expect(epc.name).toBe('Hydrocracker revamp.tonnage.zip');

  // Vendor, on another machine: imports the project, adds 2300 kg of internals to V-101, returns V-101 only.
  const other = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const vendor = await other.newPage();
  watch(vendor);
  await vendor.goto('/');
  await vendor.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const importDialog = vendor.getByRole('dialog', { name: 'Open a project file' });
  await importDialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(epc);
  await importDialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(importDialog).toBeHidden();
  await vendor.getByRole('navigation', { name: 'Project tree' }).getByText('V-101').click();
  await expect(vendor.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-101');
  await vendor.getByRole('tab', { name: 'Attachments' }).click();
  const grid = vendor.getByRole('grid', { name: 'Attachments and loose weights' });
  const cell = (r: number, c: number) => grid.locator(`[data-cell="${r}:${c}"]`);
  await vendor.getByRole('button', { name: 'Add row' }).first().click();
  await cell(0, C.kind).click();
  await vendor.keyboard.type('loose');
  await vendor.keyboard.press('Enter');
  await expect(cell(0, C.kind)).toHaveText('Loose weight');
  await cell(0, C.description).click();
  await vendor.keyboard.press('Enter');
  await vendor.keyboard.press('ControlOrMeta+A');
  await vendor.keyboard.type('Vendor internals');
  await vendor.keyboard.press('Enter');
  await cell(0, C.kg).click();
  await vendor.keyboard.type(String(VENDOR_KG));
  await vendor.keyboard.press('Enter');
  await cell(0, C.bucket).click();
  await vendor.keyboard.type('empty');
  await vendor.keyboard.press('Enter');
  await expect(cell(0, C.bucket)).toHaveText('Empty + operating');
  await expect(vendor.getByTestId('weight-empty').locator('dd')).toHaveAttribute('data-live', 'true');

  await vendor.getByRole('button', { name: 'File', exact: true }).click();
  await vendor.getByRole('menuitem', { name: 'Save as a file…' }).click();
  const returnDialog = vendor.getByRole('dialog', { name: 'Save as a file' });
  await returnDialog.getByRole('radio', { name: 'Selected equipment' }).check();
  await returnDialog.getByRole('checkbox', { name: /V-102/ }).uncheck();
  await expect(returnDialog.getByRole('checkbox', { name: /V-101/ })).toBeChecked();
  await returnDialog.getByRole('textbox', { name: 'Prepared by' }).fill('B. Vendor');
  const returned = await download(vendor, () =>
    returnDialog.getByRole('button', { name: 'Save', exact: true }).click(),
  );
  returned.name = 'Vendor B return.tonnage.zip';
  await other.close();
  return { epc, returned };
}
